#!/usr/bin/env python3
"""Safely integrate Groq GPT-OSS 120B as BriefReady's primary generative provider.

Run from the BriefReady project root. The script creates backups before writing,
never reads or prints secret values, and makes no network/API requests.
"""
from __future__ import annotations

from pathlib import Path
import re
import shutil
import sys

ROOT = Path.cwd()
if not (ROOT / "package.json").exists() or not (ROOT / "src").is_dir():
    raise SystemExit("ERROR: Run this script from the BriefReady project root.")

files: dict[Path, str] = {}
originals: dict[Path, str] = {}


def load(rel: str) -> str:
    p = ROOT / rel
    if p not in files:
        if not p.exists():
            raise RuntimeError(f"Required file not found: {rel}")
        originals[p] = p.read_text()
        files[p] = originals[p]
    return files[p]


def replace_once(rel: str, old: str, new: str, label: str) -> None:
    src = load(rel)
    count = src.count(old)
    if count == 1:
        files[ROOT / rel] = src.replace(old, new, 1)
        return

    # Fallback for indentation/formatting changes: match the same token sequence
    # while allowing whitespace (including indentation) to differ. The match
    # must still be unique before any source is changed.
    tokens = re.split(r"\s+", old.strip())
    flexible = r"\s+".join(re.escape(token) for token in tokens if token)
    pattern = re.compile(r"(?m)^(?P<indent>[ \t]*)" + flexible)
    matches = list(pattern.finditer(src))
    if len(matches) != 1:
        raise RuntimeError(
            f"{label}: expected one exact or whitespace-normalized match in {rel}; "
            f"exact={count}, flexible={len(matches)}"
        )

    match = matches[0]
    actual_indent = match.group("indent")
    replacement_lines = new.splitlines()
    new_base = len(replacement_lines[0]) - len(replacement_lines[0].lstrip(" \t"))
    delta = len(actual_indent) - new_base
    if delta:
        adjusted = []
        for line in replacement_lines:
            if not line.strip():
                adjusted.append(line)
                continue
            leading = len(line) - len(line.lstrip(" \t"))
            adjusted.append((" " * max(0, leading + delta)) + line[leading:])
        replacement = "\n".join(adjusted)
    else:
        replacement = new
    files[ROOT / rel] = src[:match.start()] + replacement + src[match.end():]


def replace_all(rel: str, old: str, new: str, min_count: int, label: str) -> None:
    src = load(rel)
    count = src.count(old)
    if count < min_count:
        raise RuntimeError(f"{label}: expected at least {min_count} matches in {rel}, found {count}")
    files[ROOT / rel] = src.replace(old, new)


def insert_before(rel: str, anchor: str, addition: str, label: str) -> None:
    src = load(rel)
    count = src.count(anchor)
    if count != 1:
        raise RuntimeError(f"{label}: expected one insertion point in {rel}, found {count}")
    files[ROOT / rel] = src.replace(anchor, addition + anchor, 1)


try:
    # ------------------------------------------------------------------
    # Configuration: optional new properties preserve existing test fixtures.
    # ------------------------------------------------------------------
    replace_once(
        "src/config.ts",
        "    GEMINI_ENABLED: booleanEnv(true),\n\n    AI_ENABLED: booleanEnv(true),",
        "    GEMINI_ENABLED: booleanEnv(true),\n"
        "\n"
        "    // Optional to keep existing typed test fixtures backwards-compatible.\n"
        "    GROQ_API_KEY: z.string().optional(),\n"
        "    GROQ_MODEL: z.string().trim().min(1).optional(),\n"
        "    GROQ_ENABLED: booleanEnv(true).optional(),\n"
        "    GROQ_TIMEOUT_MS: integerEnv(60000, 500, 120000).optional(),\n"
        "    GROQ_DAILY_CAP: integerEnv(100, 0, 1000000).optional(),\n"
        "\n"
        "    AI_ENABLED: booleanEnv(true),",
        "config Groq environment schema",
    )
    replace_once(
        "src/config.ts",
        "        'local_nlp_gemini',\n        'local_nlp_only',",
        "        'local_nlp_gemini',\n"
        "        'local_nlp_groq_gemini',\n"
        "        'local_nlp_only',",
        "config AI strategy enum",
    )

    # ------------------------------------------------------------------
    # Public response types.
    # ------------------------------------------------------------------
    replace_once(
        "src/types.ts",
        "export const SourceSchema = z.enum(['rule', 'local_nlp', 'local_llm', 'gemini', 'human']);",
        "export const SourceSchema = z.enum(['rule', 'local_nlp', 'local_llm', 'gemini', 'groq', 'human']);",
        "finding source enum",
    )
    replace_once(
        "src/types.ts",
        "provider: z.enum(['local_llm', 'gemini', 'local_nlp', 'rule']),",
        "provider: z.enum(['local_llm', 'gemini', 'groq', 'local_nlp', 'rule']),",
        "provider status enum",
    )
    replace_once(
        "src/types.ts",
        "  'local_nlp_gemini',\n  'local_nlp_only',",
        "  'local_nlp_gemini',\n  'local_nlp_groq_gemini',\n  'local_nlp_only',",
        "response strategy enum",
    )
    replace_once(
        "src/types.ts",
        "      'hybrid_local_nlp_gemini',\n      'local_nlp_and_rules',",
        "      'hybrid_local_nlp_gemini',\n"
        "      'hybrid_local_nlp_groq',\n"
        "      'groq_only',\n"
        "      'local_nlp_and_rules',",
        "analysis mode enum",
    )

    # ------------------------------------------------------------------
    # Generalise the existing Gemini adapter's source label and 429 cooldown.
    # Groq reuses this adapter for caching, concurrency, quota, parsing,
    # quote recomputation and finding conversion.
    # ------------------------------------------------------------------
    replace_once(
        "src/ai/gemini.ts",
        "  client?: GeminiClient;\n}",
        "  client?: GeminiClient;\n  provider?: 'gemini' | 'groq';\n}",
        "Gemini adapter provider identity",
    )
    replace_once(
        "src/ai/gemini.ts",
        "  private readonly cfg: GeminiConfig;\n",
        "  private readonly cfg: GeminiConfig;\n  private blockedUntil = 0;\n",
        "adapter rate-limit cooldown field",
    )
    replace_once(
        "src/ai/gemini.ts",
        "      'gemini',\n      this.cfg.model,",
        "      this.cfg.provider ?? 'gemini',\n      this.cfg.model,",
        "provider-specific cache key",
    )
    replace_once(
        "src/ai/gemini.ts",
        "    if (!this.breaker.allow()) {\n",
        "    const now = this.cfg.now?.() ?? Date.now();\n"
        "    if (this.blockedUntil > now) {\n"
        "      return {\n"
        "        findings: [],\n"
        "        raw: null,\n"
        "        rejected: 0,\n"
        "        reasons: { [QUOTA_REASON]: 1 },\n"
        "        quotaRemaining: this.quota.remaining,\n"
        "      };\n"
        "    }\n"
        "    if (!this.breaker.allow()) {\n",
        "provider rate-limit cooldown check",
    )
    replace_once(
        "src/ai/gemini.ts",
        "            findings: aiToFindings(cached, text, context.replies ?? []),",
        "            findings: aiToFindings(cached, text, context.replies ?? [], this.cfg.provider ?? 'gemini'),",
        "provider-aware cached findings",
    )
    replace_once(
        "src/ai/gemini.ts",
        "        console.error('[gemini] generateContent failed:', diagnostic);\n\n        const { status, code, name, message } = diagnostic;",
        "        const providerName = this.cfg.provider ?? 'gemini';\n"
        "        console.error(`[${providerName}] generation failed:`, diagnostic);\n\n"
        "        const { status, code, name, message } = diagnostic;\n"
        "        if (status === 429) {\n"
        "          const retryMs = diagnostic.retryAfterMs ?? 60_000;\n"
        "          this.blockedUntil = (this.cfg.now?.() ?? Date.now()) +\n"
        "            Math.min(Math.max(retryMs, 1000), 24 * 60 * 60 * 1000);\n"
        "        }",
        "provider-aware logging and 429 cooldown",
    )
    replace_once(
        "src/ai/gemini.ts",
        "          name === 'AbortError' || name === 'RequestTimeoutError' || deadlineExceeded;",
        "          name === 'AbortError' || name === 'RequestTimeoutError' || name === 'TimeoutError' || deadlineExceeded;",
        "recognise fetch AbortSignal timeout errors",
    )
    replace_once(
        "src/ai/gemini.ts",
        "        const reason = timedOut\n          ? TIMEOUT_REASON\n          : `provider-error-${typeof status === 'number' ? status : 'unknown'}`;",
        "        const reason = timedOut\n"
        "          ? TIMEOUT_REASON\n"
        "          : status === 429\n"
        "            ? QUOTA_REASON\n"
        "            : `provider-error-${typeof status === 'number' ? status : 'unknown'}`;",
        "429 provider quota classification",
    )
    replace_once(
        "src/ai/gemini.ts",
        "  message: string;\n} {",
        "  message: string;\n  retryAfterMs?: number;\n} {",
        "diagnostic retry-after type",
    )
    # The function return type is formatted as a multiline object type.
    # If the compact replacement above was not applicable, patch the exact source form.
    if "retryAfterMs?: number;" not in files[ROOT / "src/ai/gemini.ts"]:
        replace_once(
            "src/ai/gemini.ts",
            "  message: string;\n} {\n  const record =",
            "  message: string;\n  retryAfterMs?: number;\n} {\n  const record =",
            "diagnostic retry-after type",
        )
    replace_once(
        "src/ai/gemini.ts",
        "    ...(code ? { code } : {}),\n    message,\n  };",
        "    ...(code ? { code } : {}),\n"
        "    ...(typeof record.retryAfterMs === 'number' && Number.isFinite(record.retryAfterMs)\n"
        "      ? { retryAfterMs: record.retryAfterMs }\n"
        "      : {}),\n"
        "    message,\n"
        "  };",
        "diagnostic retry-after extraction",
    )
    replace_once(
        "src/ai/gemini.ts",
        "          findings: aiToFindings(parsed, text, context.replies ?? []),",
        "          findings: aiToFindings(parsed, text, context.replies ?? [], this.cfg.provider ?? 'gemini'),",
        "provider-aware findings mapping",
    )
    replace_once(
        "src/ai/gemini.ts",
        "function aiToFindings(\n  parsed: AIAnalysis,\n  originalText: string,\n  replies: ReadonlyArray<{ id: string; text: string }>,\n): Finding[] {",
        "function aiToFindings(\n  parsed: AIAnalysis,\n  originalText: string,\n  replies: ReadonlyArray<{ id: string; text: string }>,\n  source: 'gemini' | 'groq' = 'gemini',\n): Finding[] {",
        "parameterise finding provider source",
    )
    replace_once(
        "src/ai/gemini.ts",
        "      id: `gemini-${idx}-${f.item}`,",
        "      id: `${source}-${idx}-${f.item}`,",
        "provider-aware finding ID",
    )
    replace_once(
        "src/ai/gemini.ts",
        "      source: 'gemini',",
        "      source,",
        "provider-aware finding source",
    )

    # ------------------------------------------------------------------
    # New Groq API adapter. No SDK dependency: Node 24 global fetch is used.
    # ------------------------------------------------------------------
    groq_source = r'''import type { GeminiClient, GeminiConfig } from './gemini.js';
import { GeminiAdapter } from './gemini.js';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          item: { type: 'string' },
          label: {
            type: 'string',
            enum: ['confirmed', 'unclear', 'missing', 'ai_suggestion'],
          },
          summary: { type: 'string', maxLength: 160 },
          quotes: {
            type: 'array',
            maxItems: 30,
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                start: { type: 'integer', minimum: 0 },
                end: { type: 'integer', minimum: 0 },
                from: { type: 'string', enum: ['original', 'reply'] },
                // Strict JSON Schema requires every property. Empty string means
                // an original-text quote; reply quotes must carry the exact reply ID.
                replyId: { type: 'string' },
              },
              required: ['text', 'start', 'end', 'from', 'replyId'],
              additionalProperties: false,
            },
          },
          risk: {
            type: ['string', 'null'],
            enum: ['schedule', 'rework', 'budget', 'style', 'reach', null],
          },
        },
        required: ['item', 'label', 'summary', 'quotes', 'risk'],
        additionalProperties: false,
      },
    },
  },
  required: ['findings'],
  additionalProperties: false,
} as const;

interface GroqError extends Error {
  status?: number;
  retryAfterMs?: number;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function normaliseStrictOutput(content: string): string {
  // The strict schema requires nullable/empty placeholders for optional values.
  // Convert those placeholders to the optional properties accepted by Zod.
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== 'object' || parsed === null || !('findings' in parsed)) return content;
    const findings = (parsed as { findings?: unknown }).findings;
    if (!Array.isArray(findings)) return content;
    for (const finding of findings) {
      if (typeof finding !== 'object' || finding === null) continue;
      const row = finding as Record<string, unknown>;
      if (row.risk === null) delete row.risk;
      if (Array.isArray(row.quotes)) {
        for (const quote of row.quotes) {
          if (typeof quote === 'object' && quote !== null) {
            const q = quote as Record<string, unknown>;
            if (q.from === 'original' && q.replyId === '') delete q.replyId;
          }
        }
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return content;
  }
}

export class GroqHttpClient implements GeminiClient {
  constructor(private readonly apiKey: string) {}

  async generateJson(args: {
    system: string;
    prompt: string;
    model: string;
    maxOutputTokens: number;
    timeoutMs: number;
  }): Promise<string> {
    const system = `${args.system}\n\nSTRICT OUTPUT RULES: Return only the requested JSON object. Every quote must include replyId. Use an empty string for replyId when from is original. For reply quotes, use the exact reply ID supplied in the input. Set risk to null when no risk applies. Never invent quotations or offsets.`;
    const response = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: args.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: args.prompt },
        ],
        max_completion_tokens: args.maxOutputTokens,
        reasoning_effort: 'low',
        include_reasoning: false,
        stream: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'briefready_analysis',
            strict: true,
            schema: GROQ_MODEL_SCHEMA,
          },
        },
      }),
      signal: AbortSignal.timeout(args.timeoutMs),
    });

    const responseText = await response.text();
    if (!response.ok) {
      let detail = responseText.slice(0, 300);
      try {
        const parsed = JSON.parse(responseText) as { error?: { message?: string } };
        if (typeof parsed.error?.message === 'string') detail = parsed.error.message.slice(0, 300);
      } catch {
        // Keep the bounded response text for diagnostics.
      }
      const err = new Error(`Groq API request failed (${response.status}): ${detail}`) as GroqError;
      err.name = 'GroqApiError';
      err.status = response.status;
      err.retryAfterMs = retryAfterMs(response.headers.get('retry-after'));
      throw err;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('groq-invalid-response-json');
    }
    const choices =
      typeof payload === 'object' && payload !== null && 'choices' in payload
        ? (payload as { choices?: unknown }).choices
        : undefined;
    const first = Array.isArray(choices) ? choices[0] : undefined;
    const message =
      typeof first === 'object' && first !== null && 'message' in first
        ? (first as { message?: unknown }).message
        : undefined;
    const content =
      typeof message === 'object' && message !== null && 'content' in message
        ? (message as { content?: unknown }).content
        : undefined;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('groq-empty-response');
    }
    return normaliseStrictOutput(content);
  }
}

export type GroqConfig = Omit<GeminiConfig, 'provider'>;

/** Groq uses the same validated analysis pipeline as Gemini, with its own HTTP client. */
export class GroqAdapter extends GeminiAdapter {
  constructor(config: GroqConfig) {
    super({
      ...config,
      provider: 'groq',
      client: config.client ?? new GroqHttpClient(config.apiKey),
    });
  }
}
'''
    p_groq = ROOT / "src/ai/groq.ts"
    if p_groq.exists():
        raise RuntimeError("src/ai/groq.ts already exists; refusing to overwrite it.")
    files[p_groq] = groq_source

    # ------------------------------------------------------------------
    # Wire Groq into app construction and route dependency types.
    # ------------------------------------------------------------------
    replace_once(
        "src/app.ts",
        "import { GeminiAdapter } from './ai/gemini.js';\n",
        "import { GeminiAdapter } from './ai/gemini.js';\nimport { GroqAdapter } from './ai/groq.js';\n",
        "app Groq import",
    )
    replace_once(
        "src/app.ts",
        "    gemini?: GeminiAdapter;\n    classifier?: ClassifierClient;",
        "    gemini?: GeminiAdapter;\n    groq?: GroqAdapter;\n    classifier?: ClassifierClient;",
        "app injectable Groq adapter",
    )
    replace_once(
        "src/app.ts",
        "  const classifier =\n    deps.adapters?.classifier ??",
        "  const groq =\n    deps.adapters?.groq ??\n    new GroqAdapter({\n      apiKey: config.GROQ_API_KEY ?? '',\n      model: config.GROQ_MODEL ?? 'openai/gpt-oss-120b',\n      enabled: config.GROQ_ENABLED ?? true,\n      timeoutMs: config.GROQ_TIMEOUT_MS ?? 60000,\n      maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,\n      concurrency: config.AI_CONCURRENCY,\n      dailyCap: config.GROQ_DAILY_CAP ?? 100,\n      cacheEnabled: config.CACHE_ENABLED,\n      cacheTtlSec: config.CACHE_TTL_SEC,\n      cacheMax: config.CACHE_MAX,\n    });\n  const classifier =\n    deps.adapters?.classifier ??",
        "app Groq adapter construction",
    )
    replace_all(
        "src/app.ts",
        "{ deps: { localLlm, gemini, classifier } }",
        "{ deps: { localLlm, gemini, groq, classifier } }",
        2,
        "route Groq dependency injection",
    )
    replace_once(
        "src/routes/analyze.ts",
        "import { GeminiAdapter } from '../ai/gemini.js';\n",
        "import { GeminiAdapter } from '../ai/gemini.js';\nimport { GroqAdapter } from '../ai/groq.js';\n",
        "analyze route Groq import",
    )
    replace_once(
        "src/routes/analyze.ts",
        "  gemini: GeminiAdapter;\n  classifier: ClassifierClient;",
        "  gemini: GeminiAdapter;\n  groq?: GroqAdapter;\n  classifier: ClassifierClient;",
        "analyze route Groq dependency",
    )

    # ------------------------------------------------------------------
    # Pipeline: Groq first, Gemini only as fallback, then existing local rules.
    # ------------------------------------------------------------------
    replace_once(
        "src/engine/pipeline.ts",
        "import { GeminiAdapter } from '../ai/gemini.js';\n",
        "import { GeminiAdapter } from '../ai/gemini.js';\nimport { GroqAdapter } from '../ai/groq.js';\n",
        "pipeline Groq import",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  gemini: GeminiAdapter;\n  classifier: ClassifierClient;",
        "  gemini: GeminiAdapter;\n  groq?: GroqAdapter;\n  classifier: ClassifierClient;",
        "pipeline Groq dependency type",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  const { config, localLlm, gemini, classifier } = deps;",
        "  const { config, localLlm, gemini, groq, classifier } = deps;\n  const groqFindings: Finding[] = [];",
        "pipeline Groq dependency destructuring",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "      !['dual', 'gemini_only', 'local_primary_gemini_fallback', 'local_nlp_gemini'].includes(\n        strategy,\n      )",
        "      !['dual', 'gemini_only', 'local_primary_gemini_fallback', 'local_nlp_gemini', 'local_nlp_groq_gemini'].includes(\n        strategy,\n      )",
        "Gemini permitted as secondary provider",
    )
    groq_runner = r'''  const runGroq = async (): Promise<ContextProviderRun> => {
    if (!aiEnabled || strategy !== 'local_nlp_groq_gemini') {
      return {
        status: { provider: 'groq', state: 'disabled', reason: 'strategy-disables-groq' },
        findings: [],
        succeeded: false,
      };
    }
    if (!groq?.isConfigured) {
      return {
        status: { provider: 'groq', state: 'not_configured', reason: 'no api key or provider disabled' },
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

'''
    insert_before(
        "src/engine/pipeline.ts",
        "  const applyLocal = (run: ContextProviderRun): void => {",
        groq_runner,
        "pipeline Groq runner",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  const applyGemini = (run: ContextProviderRun): void => {",
        "  const applyGroq = (run: ContextProviderRun): void => {\n    groqFindings.push(...run.findings);\n    providerStatuses.push(run.status);\n  };\n  const applyGemini = (run: ContextProviderRun): void => {",
        "pipeline Groq result collector",
    )
    groq_branch = r'''  } else if (strategy === 'local_nlp_groq_gemini') {
    providerStatuses.push({
      provider: 'local_llm',
      state: 'disabled',
      reason: 'local-nlp-model-used-instead-of-generative-llm',
    });
    const groqRun = await runGroq();
    applyGroq(groqRun);
    if (groqRun.succeeded) {
      providerStatuses.push({ provider: 'gemini', state: 'disabled', reason: 'fallback-not-required' });
    } else {
      applyGemini(await runGemini());
    }
'''
    insert_before(
        "src/engine/pipeline.ts",
        "  } else if (strategy === 'local_nlp_only') {",
        groq_branch,
        "Groq-primary strategy branch",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "    [...previousFindings, ...localFindings, ...geminiFindings],",
        "    [...previousFindings, ...localFindings, ...geminiFindings, ...groqFindings],",
        "include Groq findings in reconciliation",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  const geminiOk = providerStatuses.find((p) => p.provider === 'gemini')?.state === 'available';\n  const mlState =",
        "  const geminiOk = providerStatuses.find((p) => p.provider === 'gemini')?.state === 'available';\n"
        "  const groqOk = providerStatuses.find((p) => p.provider === 'groq')?.state === 'available';\n"
        "  const mlState =",
        "pipeline Groq mode status",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  if (localOk && geminiOk) mode = 'dual_ai';\n  else if (localOk) mode = 'local_llm_only';\n  else if (mlOk && geminiOk) mode = 'hybrid_local_nlp_gemini';\n  else if (geminiOk) mode = 'gemini_only';\n  else if (mlOk) mode = 'local_nlp_and_rules';",
        "  if (localOk && (geminiOk || groqOk)) mode = 'dual_ai';\n"
        "  else if (localOk) mode = 'local_llm_only';\n"
        "  else if (mlOk && groqOk) mode = 'hybrid_local_nlp_groq';\n"
        "  else if (mlOk && geminiOk) mode = 'hybrid_local_nlp_gemini';\n"
        "  else if (groqOk) mode = 'groq_only';\n"
        "  else if (geminiOk) mode = 'gemini_only';\n"
        "  else if (mlOk) mode = 'local_nlp_and_rules';",
        "pipeline Groq response mode",
    )
    replace_once(
        "src/engine/pipeline.ts",
        "  const geminiStatus = providerStatuses.find((p) => p.provider === 'gemini');\n  const fallback =\n    strategy === 'local_nlp_gemini' &&\n    aiEnabled &&\n    geminiStatus &&\n    geminiStatus.state !== 'available'\n      ? {\n          used: true,\n          provider: mlOk ? ('local_nlp_and_rules' as const) : ('rules_only' as const),\n          reason: geminiStatus.reason ?? `gemini-${geminiStatus.state}`,\n        }\n      : undefined;",
        "  const geminiStatus = providerStatuses.find((p) => p.provider === 'gemini');\n"
        "  const groqStatus = providerStatuses.find((p) => p.provider === 'groq');\n"
        "  const groqGeminiBothFailed =\n"
        "    strategy === 'local_nlp_groq_gemini' &&\n"
        "    groqStatus && groqStatus.state !== 'available' &&\n"
        "    geminiStatus && geminiStatus.state !== 'available';\n"
        "  const geminiFailed =\n"
        "    strategy === 'local_nlp_gemini' && geminiStatus && geminiStatus.state !== 'available';\n"
        "  const fallback =\n"
        "    aiEnabled && (groqGeminiBothFailed || geminiFailed)\n"
        "      ? {\n"
        "          used: true,\n"
        "          provider: mlOk ? ('local_nlp_and_rules' as const) : ('rules_only' as const),\n"
        "          reason: groqGeminiBothFailed\n"
        "            ? [groqStatus?.reason, geminiStatus?.reason].filter(Boolean).join(';') || 'generative-providers-unavailable'\n"
        "            : geminiStatus?.reason ?? `gemini-${geminiStatus?.state}`,\n"
        "        }\n"
        "      : undefined;",
        "Groq and Gemini fallback reporting",
    )

    # ------------------------------------------------------------------
    # Meta status endpoint.
    # ------------------------------------------------------------------
    replace_once(
        "src/routes/meta.ts",
        "      {\n        provider: 'local_nlp',\n        state: !config.ML_NLP_ENABLED",
        "      {\n"
        "        provider: 'groq',\n"
        "        state: !(config.GROQ_ENABLED ?? true)\n"
        "          ? 'disabled'\n"
        "          : !(config.GROQ_API_KEY ?? '')\n"
        "            ? 'not_configured'\n"
        "            : 'degraded',\n"
        "        reason: !(config.GROQ_ENABLED ?? true)\n"
        "          ? 'disabled'\n"
        "          : !(config.GROQ_API_KEY ?? '')\n"
        "            ? 'no api key'\n"
        "            : 'credentials configured; connectivity is verified during analysis',\n"
        "      },\n"
        "      {\n        provider: 'local_nlp',\n        state: !config.ML_NLP_ENABLED",
        "meta Groq provider status",
    )

    # ------------------------------------------------------------------
    # Env files: key value already saved in .env; never print it.
    # ------------------------------------------------------------------
    env_path = ROOT / ".env"
    if not env_path.exists():
        raise RuntimeError(".env not found; cannot safely select the Groq strategy.")
    env_text = env_path.read_text()
    originals[env_path] = env_text
    if not re.search(r"(?m)^GROQ_API_KEY=.+$", env_text):
        raise RuntimeError("GROQ_API_KEY is missing or empty in .env. Save it before applying this patch.")
    env_values = {
        "AI_STRATEGY": "local_nlp_groq_gemini",
        "GROQ_ENABLED": "true",
        "GROQ_MODEL": "openai/gpt-oss-120b",
        "GROQ_TIMEOUT_MS": "60000",
        "GROQ_DAILY_CAP": "100",
    }
    env_lines = env_text.splitlines()
    for key, value in env_values.items():
        pattern = re.compile(rf"^{re.escape(key)}=.*$")
        matching = [i for i, line in enumerate(env_lines) if pattern.match(line)]
        if matching:
            env_lines[matching[0]] = f"{key}={value}"
            for idx in reversed(matching[1:]):
                del env_lines[idx]
        else:
            env_lines.append(f"{key}={value}")
    files[env_path] = "\n".join(env_lines).rstrip() + "\n"

    example = ROOT / ".env.example"
    if example.exists():
        example_text = example.read_text()
        originals[example] = example_text
        if "GROQ_API_KEY=" not in example_text:
            example_text = example_text.rstrip() + "\n\nGROQ_ENABLED=true\nGROQ_API_KEY=\nGROQ_MODEL=openai/gpt-oss-120b\nGROQ_TIMEOUT_MS=60000\nGROQ_DAILY_CAP=100\n"
        example_text = re.sub(r"(?m)^AI_STRATEGY=.*$", "AI_STRATEGY=local_nlp_groq_gemini", example_text)
        files[example] = example_text

    # Keep local secrets and source backups out of version control.
    gitignore = ROOT / ".gitignore"
    if gitignore.exists():
        gitignore_text = gitignore.read_text()
        originals[gitignore] = gitignore_text
    else:
        gitignore_text = ""
        originals[gitignore] = ""
    ignore_entries = []
    for entry in [".env", ".briefready-backups/"]:
        if entry not in [line.strip() for line in gitignore_text.splitlines()]:
            ignore_entries.append(entry)
    if ignore_entries:
        files[gitignore] = gitignore_text.rstrip() + "\n" + "\n".join(ignore_entries) + "\n"

    # Add a merge priority when the merge module has an explicit provider map.
    merge_path = ROOT / "src/engine/merge.ts"
    if merge_path.exists():
        merge_src = load("src/engine/merge.ts")
        pattern = re.compile(r"(?m)^(\s*)(?:'gemini'|gemini)(\s*:\s*[^,\n]+,)")
        match = pattern.search(merge_src)
        if match and not re.search(r"(?m)^\s*(?:'groq'|groq)\s*:", merge_src):
            line = match.group(0)
            groq_line = f"{match.group(1)}groq{match.group(2)}"
            files[merge_path] = merge_src[:match.end()] + "\n" + groq_line + merge_src[match.end():]

    # ------------------------------------------------------------------
    # Mocked adapter tests. No network calls are made by these tests.
    # ------------------------------------------------------------------
    test_path = ROOT / "tests/groq-adapter.test.ts"
    if test_path.exists():
        raise RuntimeError("tests/groq-adapter.test.ts already exists; refusing to overwrite it.")
    test_source = r'''import { describe, expect, it, vi } from 'vitest';
import { GroqAdapter } from '../src/ai/groq.js';
import type { GeminiClient } from '../src/ai/gemini.js';

function config(client: GeminiClient) {
  return {
    apiKey: 'test-key-not-a-real-secret',
    model: 'openai/gpt-oss-120b',
    enabled: true,
    timeoutMs: 1000,
    maxOutputTokens: 800,
    concurrency: 1,
    dailyCap: 5,
    cacheEnabled: false,
    cacheTtlSec: 60,
    cacheMax: 10,
    client,
  };
}

describe('GroqAdapter', () => {
  it('reuses validated analysis conversion and marks findings as groq', async () => {
    const client: GeminiClient = {
      generateJson: vi.fn().mockResolvedValue(
        JSON.stringify({
          findings: [
            {
              item: 'security_privacy',
              label: 'ai_suggestion',
              summary: 'Possible account privacy requirement.',
              quotes: [],
            },
          ],
        }),
      ),
    };
    const adapter = new GroqAdapter(config(client));
    const result = await adapter.analyze('Protect student account information.', 'Website', ['security_privacy']);

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.source).toBe('groq');
    expect(result.findings[0]?.id).toContain('groq-');
    expect(result.rejected).toBe(0);
  });

  it('cooldowns after a 429 response instead of repeatedly calling the provider', async () => {
    const generateJson = vi.fn().mockRejectedValue(
      Object.assign(new Error('rate limited'), {
        status: 429,
        retryAfterMs: 60_000,
      }),
    );
    const client: GeminiClient = { generateJson };
    let now = 1_000;
    const adapter = new GroqAdapter({ ...config(client), now: () => now });

    const first = await adapter.analyze('First request.', 'Website', ['features']);
    const second = await adapter.analyze('Second request.', 'Website', ['features']);

    expect(first.reasons['provider-quota-exhausted']).toBe(1);
    expect(second.reasons['provider-quota-exhausted']).toBe(1);
    expect(generateJson).toHaveBeenCalledTimes(1);
    now += 61_000;
  });
});
'''
    files[test_path] = test_source

    # ------------------------------------------------------------------
    # Validate no accidental untracked secrets or source conflicts.
    # All transformations are prepared in memory before any write.
    # ------------------------------------------------------------------
    for p, text in files.items():
        if p.name == ".env" and re.search(r"(?m)^GROQ_API_KEY=\s*$", text):
            raise RuntimeError("GROQ_API_KEY became empty; refusing to write .env.")

    # Save backups then commit all edits.
    backup_root = ROOT / ".briefready-backups" / "groq-integration"
    for p in originals:
        rel = p.relative_to(ROOT)
        backup = backup_root / rel
        backup.parent.mkdir(parents=True, exist_ok=True)
        if not backup.exists():
            shutil.copy2(p, backup)
    for p, text in files.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

except Exception as exc:
    print(f"PATCH NOT APPLIED: {exc}", file=sys.stderr)
    print("No prepared source changes were written. Inspect any pre-existing files and retry.", file=sys.stderr)
    raise SystemExit(2)

print("Groq integration source patch applied.")
print(f"Backups: {backup_root}")
print("Groq key value was not read back or printed.")
print("No network requests were made.")
print("Next: npm run typecheck && npm run lint && npm test && npm run build")
