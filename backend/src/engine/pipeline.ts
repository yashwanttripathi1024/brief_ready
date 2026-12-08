import type { AppConfig } from '../config.js';
import type { AnalysisResponse, Finding, ProviderStatus, State } from '../types.js';
import {
  detectChecklistHits,
  detectExplicitTokens,
  detectModifiers,
  detectVagueTerms,
} from './detect.js';
import { mergeFindings, recomputeFromState } from './merge.js';
import { reconcileAIRule } from './reconcile.js';
import { validateFindings } from './validator.js';
import { computeChecklist, computeReadiness } from './checklist.js';
import { buildQuestions, topQuestions } from './questions.js';
import { initialScope } from './scope.js';
import { resolveDomain, packs } from '../domains/index.js';
import { LocalLLMAdapter } from '../ai/local-llm.js';
import { GeminiAdapter } from '../ai/gemini.js';
import { GroqAdapter } from '../ai/groq.js';
import { ClassifierClient } from '../ml/classifier-client.js';
import { newRequestId } from '../logger.js';

export interface PipelineOptions {
  text?: string;
  domain?: 'auto' | 'website' | 'video';
  /** Internal strategy override for tests; public API always uses server configuration. */
  strategy?: AppConfig['AI_STRATEGY'];
  /** If true, ignore incoming state and analyze fresh. */
  fresh?: boolean;
}

export interface PipelineDeps {
  config: AppConfig;
  localLlm: LocalLLMAdapter;
  gemini: GeminiAdapter;
  groq?: GroqAdapter;
  classifier: ClassifierClient;
}

const SAFE_REPLY_LIMIT = 20;

function firstReason(reasons: Record<string, number>): string | undefined {
  for (const k of Object.keys(reasons)) {
    if (typeof k === 'string') return k;
  }
  return undefined;
}

/**
 * Single orchestration entry point. Revalidates incoming state, runs
 * rules, ML, AI providers according to the configured strategy,
 * validates every candidate finding, merges and recomputes derived
 * state.
 */
export async function analyze(
  deps: PipelineDeps,
  incoming: State,
  options: PipelineOptions = {},
): Promise<AnalysisResponse> {
  const start = Date.now();
  const requestId = newRequestId();
  const { config, localLlm, gemini, groq, classifier } = deps;
  const groqFindings: Finding[] = [];

  // Step 1: validate request.
  if (!incoming.original || incoming.original.length === 0) {
    throw new Error('original-empty');
  }
  if (incoming.original.length > config.MAX_INPUT_CHARS) {
    throw new Error('original-too-large');
  }
  for (const r of incoming.replies) {
    if (r.text.length > config.MAX_REPLY_CHARS) throw new Error('reply-too-large');
  }

  // Step 2: normalize domain.
  const wantedDomain = options.domain ?? 'auto';
  const domain = resolveDomain(incoming.original, wantedDomain);
  const pack = packs[domain];

  // Step 3: revalidate incoming state findings against the original and replies.
  const replyMap: Record<string, string> = {};
  for (const r of incoming.replies) replyMap[r.id] = r.text;
  const replyTexts: Array<{ id: string; text: string }> = incoming.replies.map((r) => ({
    id: r.id,
    text: r.text,
  }));

  // Step 4: run deterministic rules on the original and on each reply.
  const ruleFindings: Finding[] = [];
  ruleFindings.push(...detectVagueTerms(incoming.original));
  ruleFindings.push(...detectChecklistHits(incoming.original, pack));
  ruleFindings.push(...detectModifiers(incoming.original));
  ruleFindings.push(...detectExplicitTokens(incoming.original));
  for (const r of incoming.replies) {
    ruleFindings.push(...detectVagueTerms(incoming.original, r.text, r.id));
    ruleFindings.push(...detectChecklistHits(incoming.original, pack, r.text, r.id));
    ruleFindings.push(...detectModifiers(incoming.original, r.text, r.id));
    ruleFindings.push(...detectExplicitTokens(incoming.original, r.text, r.id));
  }

  // Step 6: run contextual AI providers according to the server strategy.
  // The default local_nlp_gemini strategy executes Gemini after local NLP.
  const strategy = options.strategy ?? config.AI_STRATEGY;
  const aiEnabled = config.AI_ENABLED;
  const localFindings: Finding[] = [];
  const geminiFindings: Finding[] = [];
  const mlFindings: Finding[] = [];
  const providerStatuses: ProviderStatus[] = [];
  let localModel:
    | {
        modelVersion: string | null;
        abstained: boolean;
        language: string | null;
        labels: Array<{ label: string; score: number }>;
        signals: Record<string, unknown>;
      }
    | undefined;

  type ContextProviderRun = {
    status: ProviderStatus;
    findings: Finding[];
    succeeded: boolean;
  };

  // Step 5: run the supervised local NLP classifier first. Its output is
  // non-evidence context only: it may guide Gemini, but can never establish
  // a requirement or bypass quote validation.
  if (config.ML_NLP_ENABLED) {
    try {
      const cls = await classifier.classify(incoming.original);
      if (cls.findings.length > 0) mlFindings.push(...cls.findings);
      if (cls.raw) {
        localModel = {
          modelVersion: cls.raw.model_version ?? null,
          abstained: cls.raw.abstained,
          language: cls.raw.language ?? null,
          labels: cls.raw.labels,
          signals: cls.raw.signals ?? {},
        };
      }
      providerStatuses.push({
        provider: 'local_nlp',
        state: cls.available ? (cls.raw?.abstained ? 'degraded' : 'available') : 'unavailable',
        reason: cls.reason,
      });
      if (config.ML_NLP_REQUIRED && !cls.available) {
        throw new Error('local-nlp-required-unavailable');
      }
    } catch (err) {
      if (config.ML_NLP_REQUIRED) throw err;
      providerStatuses.push({
        provider: 'local_nlp',
        state: 'unavailable',
        reason: 'classify-failed',
      });
    }
  } else {
    if (config.ML_NLP_REQUIRED) throw new Error('local-nlp-required-unavailable');
    providerStatuses.push({ provider: 'local_nlp', state: 'disabled' });
  }

  const runLocal = async (): Promise<ContextProviderRun> => {
    if (!aiEnabled || !['dual', 'local_primary_gemini_fallback', 'local_only'].includes(strategy)) {
      return {
        status: { provider: 'local_llm', state: 'disabled', reason: 'strategy disables local llm' },
        findings: [],
        succeeded: false,
      };
    }
    if (!localLlm.isEnabled) {
      return {
        status: {
          provider: 'local_llm',
          state: 'disabled',
          reason: 'provider disabled by configuration',
        },
        findings: [],
        succeeded: false,
      };
    }
    if (!localLlm.isConfigured) {
      return {
        status: { provider: 'local_llm', state: 'not_configured', reason: 'no model configured' },
        findings: [],
        succeeded: false,
      };
    }
    try {
      const res = await localLlm.analyze(
        incoming.original,
        pack.label,
        pack.checklist.map((c) => c.key),
      );
      const reason = firstReason(res.reasons);
      const succeeded = res.rejected === 0 && Object.keys(res.reasons).length === 0;
      return {
        status: {
          provider: 'local_llm',
          state: succeeded ? 'available' : 'degraded',
          ...(reason ? { reason } : {}),
        },
        findings: res.findings,
        succeeded,
      };
    } catch {
      return {
        status: { provider: 'local_llm', state: 'unavailable', reason: 'provider-call-failed' },
        findings: [],
        succeeded: false,
      };
    }
  };

  const runGemini = async (): Promise<ContextProviderRun> => {
    if (
      !aiEnabled ||
      ![
        'dual',
        'gemini_only',
        'local_primary_gemini_fallback',
        'local_nlp_gemini',
        'local_nlp_groq_gemini',
      ].includes(strategy)
    ) {
      return {
        status: { provider: 'gemini', state: 'disabled', reason: 'strategy disables gemini' },
        findings: [],
        succeeded: false,
      };
    }
    if (!gemini.isConfigured) {
      return {
        status: {
          provider: 'gemini',
          state: 'not_configured',
          reason: 'no api key or provider disabled',
        },
        findings: [],
        succeeded: false,
      };
    }
    try {
      const res = await gemini.analyze(
        incoming.original,
        pack.label,
        pack.checklist.map((c) => c.key),
        {
          ...(localModel ? { localNlp: localModel } : {}),
          replies: incoming.replies,
        },
      );
      const reason = firstReason(res.reasons);
      const succeeded = res.rejected === 0 && Object.keys(res.reasons).length === 0;
      return {
        status: {
          provider: 'gemini',
          state: succeeded ? 'available' : 'degraded',
          ...(reason ? { reason } : {}),
        },
        findings: res.findings,
        succeeded,
      };
    } catch {
      return {
        status: { provider: 'gemini', state: 'unavailable', reason: 'provider-call-failed' },
        findings: [],
        succeeded: false,
      };
    }
  };

  const runGroq = async (): Promise<ContextProviderRun> => {
    if (!aiEnabled || strategy !== 'local_nlp_groq_gemini') {
      return {
        status: { provider: 'groq', state: 'disabled', reason: 'strategy-disables-groq' },
        findings: [],
        succeeded: false,
      };
    }
    if (!groq?.isConfigured) {
      return {
        status: {
          provider: 'groq',
          state: 'not_configured',
          reason: 'no api key or provider disabled',
        },
        findings: [],
        succeeded: false,
      };
    }
    try {
      const res = await groq.analyze(
        incoming.original,
        pack.label,
        pack.checklist.map((c) => c.key),
        {
          ...(localModel ? { localNlp: localModel } : {}),
          replies: incoming.replies,
        },
      );
      const reason = firstReason(res.reasons);
      const succeeded = res.rejected === 0 && Object.keys(res.reasons).length === 0;
      return {
        status: {
          provider: 'groq',
          state: succeeded ? 'available' : 'degraded',
          ...(reason ? { reason } : {}),
        },
        findings: res.findings,
        succeeded,
      };
    } catch {
      return {
        status: { provider: 'groq', state: 'unavailable', reason: 'provider-call-failed' },
        findings: [],
        succeeded: false,
      };
    }
  };

  const applyLocal = (run: ContextProviderRun): void => {
    localFindings.push(...run.findings);
    providerStatuses.push(run.status);
  };
  const applyGroq = (run: ContextProviderRun): void => {
    groqFindings.push(...run.findings);
    providerStatuses.push(run.status);
  };
  const applyGemini = (run: ContextProviderRun): void => {
    geminiFindings.push(...run.findings);
    providerStatuses.push(run.status);
  };

  if (strategy === 'dual') {
    const [localResult, geminiResult] = await Promise.allSettled([runLocal(), runGemini()]);
    applyLocal(
      localResult.status === 'fulfilled'
        ? localResult.value
        : {
            status: { provider: 'local_llm', state: 'unavailable', reason: 'provider-call-failed' },
            findings: [],
            succeeded: false,
          },
    );
    applyGemini(
      geminiResult.status === 'fulfilled'
        ? geminiResult.value
        : {
            status: { provider: 'gemini', state: 'unavailable', reason: 'provider-call-failed' },
            findings: [],
            succeeded: false,
          },
    );
  } else if (strategy === 'local_primary_gemini_fallback' && aiEnabled) {
    const localRun = await runLocal();
    applyLocal(localRun);
    if (!localRun.succeeded) {
      applyGemini(await runGemini());
    } else {
      providerStatuses.push({
        provider: 'gemini',
        state: 'disabled',
        reason: 'fallback-not-required',
      });
    }
  } else if (strategy === 'local_only') {
    applyLocal(await runLocal());
    providerStatuses.push({
      provider: 'gemini',
      state: 'disabled',
      reason: 'strategy-disables-gemini',
    });
  } else if (strategy === 'gemini_only') {
    providerStatuses.push({
      provider: 'local_llm',
      state: 'disabled',
      reason: 'strategy-disables-local-llm',
    });
    applyGemini(await runGemini());
  } else if (strategy === 'local_nlp_gemini') {
    // CPU-only local supervised NLP + Gemini. No Ollama/local generative model is required.
    providerStatuses.push({
      provider: 'local_llm',
      state: 'disabled',
      reason: 'local-nlp-model-used-instead-of-generative-llm',
    });
    applyGemini(await runGemini());
  } else if (strategy === 'local_nlp_groq_gemini') {
    providerStatuses.push({
      provider: 'local_llm',
      state: 'disabled',
      reason: 'local-nlp-model-used-instead-of-generative-llm',
    });
    const groqRun = await runGroq();
    applyGroq(groqRun);
    if (groqRun.succeeded) {
      providerStatuses.push({
        provider: 'gemini',
        state: 'disabled',
        reason: 'fallback-not-required',
      });
    } else {
      applyGemini(await runGemini());
    }
  } else if (strategy === 'local_nlp_only') {
    providerStatuses.push({
      provider: 'local_llm',
      state: 'disabled',
      reason: 'local-nlp-model-used-instead-of-generative-llm',
    });
    providerStatuses.push({
      provider: 'gemini',
      state: 'disabled',
      reason: 'strategy-disables-gemini',
    });
  } else {
    // Master AI disabled: report both contextual providers as disabled.
    providerStatuses.push(
      { provider: 'local_llm', state: 'disabled', reason: 'master-ai-disabled' },
      { provider: 'gemini', state: 'disabled', reason: 'master-ai-disabled' },
    );
  }

  providerStatuses.push({ provider: 'rule', state: 'available' });

  // Step 6: reconcile.
  const previousFindings = recomputeFromState(incoming.findings, incoming.original, replyTexts);
  const recon = reconcileAIRule(
    ruleFindings,
    [...previousFindings, ...localFindings, ...geminiFindings, ...groqFindings],
    mlFindings,
  );

  // Step 7: validate every candidate finding.
  const validated = validateFindings(recon.merged, {
    original: incoming.original,
    replies: replyMap,
  });

  // Step 8: merge and recompute against state.
  const merged = mergeFindings(validated.accepted);
  const trusted = recomputeFromState(merged, incoming.original, replyTexts);

  // Step 9: preserve frontend-reviewed scope edits; create an initial scope only once.
  const scope = incoming.scope ?? initialScope(trusted, incoming.original);

  // Step 10: checklist + readiness + questions.
  const items = computeChecklist(pack, trusted, incoming);
  const readiness = computeReadiness(items);
  const questions = buildQuestions(pack, items, trusted, { asked: incoming.asked });
  const topQs = topQuestions(questions, 3);

  // Step 11: emit state.
  const newReplies = incoming.replies.slice(-SAFE_REPLY_LIMIT);
  const newFindings = trusted.slice(0, 200);
  const newItems = items.slice(0, 60);
  const newState: State = {
    v: 1,
    domain,
    original: incoming.original,
    replies: newReplies,
    findings: newFindings,
    items: newItems,
    asked: incoming.asked,
    scope,
  };

  // Determine mode.
  const localOk = providerStatuses.find((p) => p.provider === 'local_llm')?.state === 'available';
  const geminiOk = providerStatuses.find((p) => p.provider === 'gemini')?.state === 'available';
  const groqOk = providerStatuses.find((p) => p.provider === 'groq')?.state === 'available';
  const mlState = providerStatuses.find((p) => p.provider === 'local_nlp')?.state;
  const mlOk = mlState === 'available' || mlState === 'degraded';

  let mode: AnalysisResponse['ai']['mode'];
  if (localOk && (geminiOk || groqOk)) mode = 'dual_ai';
  else if (localOk) mode = 'local_llm_only';
  else if (mlOk && groqOk) mode = 'hybrid_local_nlp_groq';
  else if (mlOk && geminiOk) mode = 'hybrid_local_nlp_gemini';
  else if (groqOk) mode = 'groq_only';
  else if (geminiOk) mode = 'gemini_only';
  else if (mlOk) mode = 'local_nlp_and_rules';
  else if (ruleFindings.length > 0) mode = 'rules_only';
  else mode = 'partial';

  const geminiStatus = providerStatuses.find((p) => p.provider === 'gemini');
  const groqStatus = providerStatuses.find((p) => p.provider === 'groq');
  const groqGeminiBothFailed =
    strategy === 'local_nlp_groq_gemini' &&
    groqStatus &&
    groqStatus.state !== 'available' &&
    geminiStatus &&
    geminiStatus.state !== 'available';
  const geminiFailed =
    strategy === 'local_nlp_gemini' && geminiStatus && geminiStatus.state !== 'available';
  const fallback =
    aiEnabled && (groqGeminiBothFailed || geminiFailed)
      ? {
          used: true,
          provider: mlOk ? ('local_nlp_and_rules' as const) : ('rules_only' as const),
          reason: groqGeminiBothFailed
            ? [groqStatus?.reason, geminiStatus?.reason].filter(Boolean).join(';') ||
              'generative-providers-unavailable'
            : (geminiStatus?.reason ?? `gemini-${geminiStatus?.state}`),
        }
      : undefined;

  return {
    state: newState,
    checklist: items,
    findings: trusted,
    topQuestions: topQs,
    questions,
    readiness,
    ai: {
      strategy,
      providers: providerStatuses,
      mode,
      ...(localModel ? { localModel } : {}),
      ...(fallback ? { fallback } : {}),
    },
    meta: {
      requestId,
      latencyMs: Date.now() - start,
      rejected: validated.rejected,
      reasons: Object.keys(validated.reasons),
    },
  };
}
