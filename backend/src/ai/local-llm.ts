import type { Finding } from '../types.js';
import type { AIFinding, AIAnalysis } from './schemas.js';
import { AIAnalysisJsonSchema, AIAnalysisSchema } from './schemas.js';
import { CircuitBreaker } from './breaker.js';
import { Semaphore } from './semaphore.js';
import { LRUCache, makeCacheKey } from './cache.js';
import { LOCAL_LLM_SYSTEM, buildUserPrompt } from './prompts.js';
import { normalize } from '../engine/normalize.js';
import { recomputeQuote } from '../engine/validator.js';

export interface OllamaGenerateResponse {
  response: string;
  done?: boolean;
  model?: string;
}

export interface OllamaClient {
  generate(prompt: string, options?: Record<string, unknown>): Promise<OllamaGenerateResponse>;
}

export interface LocalLLMConfig {
  enabled?: boolean;
  baseUrl: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
  maxOutputTokens: number;
  concurrency: number;
  cacheEnabled: boolean;
  cacheTtlSec: number;
  cacheMax: number;
  now?: () => number;
  client?: OllamaClient;
}

export interface LocalLLMResult {
  findings: Finding[];
  raw: unknown;
  rejected: number;
  reasons: Record<string, number>;
}

const PROVIDER_TIMEOUT_REASON = 'provider-timeout';
const PROVIDER_INVALID_REASON = 'provider-invalid';
const PROVIDER_BREAKER_REASON = 'provider-breaker-open';
const PROVIDER_NOT_CONFIGURED = 'provider-not-configured';

export class LocalLLMAdapter {
  private readonly breaker: CircuitBreaker;
  private readonly sem: Semaphore;
  private readonly cache: LRUCache<AIAnalysis>;
  private readonly cfg: LocalLLMConfig;

  constructor(cfg: LocalLLMConfig) {
    this.cfg = cfg;
    this.breaker = new CircuitBreaker({ failureThreshold: 5, resetMs: 30_000 });
    this.sem = new Semaphore(Math.max(1, cfg.concurrency));
    this.cache = new LRUCache<AIAnalysis>({
      ttlMs: cfg.cacheTtlSec * 1000,
      maxEntries: cfg.cacheMax,
      now: cfg.now,
    });
  }

  get isEnabled(): boolean {
    return this.cfg.enabled !== false;
  }

  get isConfigured(): boolean {
    return this.isEnabled && Boolean(this.cfg.model) && this.cfg.model.length > 0;
  }

  async analyze(
    text: string,
    packLabel: string,
    checklistKeys: ReadonlyArray<string>,
  ): Promise<LocalLLMResult> {
    if (!this.isConfigured) {
      return { findings: [], raw: null, rejected: 0, reasons: { [PROVIDER_NOT_CONFIGURED]: 1 } };
    }
    if (!this.breaker.allow()) {
      return { findings: [], raw: null, rejected: 0, reasons: { [PROVIDER_BREAKER_REASON]: 1 } };
    }

    const key = makeCacheKey([
      'local-llm',
      this.cfg.model,
      packLabel,
      checklistKeys.join(','),
      text,
    ]);
    if (this.cfg.cacheEnabled) {
      const cached = this.cache.get(key);
      if (cached) {
        return {
          findings: aiToFindings(cached, text),
          raw: cached,
          rejected: 0,
          reasons: {},
        };
      }
    }

    const prompt = buildUserPrompt(text, packLabel, checklistKeys);

    try {
      const out = await this.sem.run(async () => {
        if (this.cfg.client) {
          return await this.cfg.client.generate(prompt, {
            model: this.cfg.model,
            system: LOCAL_LLM_SYSTEM,
            stream: false,
            format: AIAnalysisJsonSchema,
            options: { temperature: 0.1, num_predict: this.cfg.maxOutputTokens },
          });
        }
        return await defaultOllamaGenerate(
          this.cfg.baseUrl,
          prompt,
          this.cfg.model,
          this.cfg.apiKey,
          this.cfg.timeoutMs,
          this.cfg.maxOutputTokens,
        );
      });
      this.breaker.recordSuccess();
      const parsed = parseAnalysis(out.response);
      if (!parsed) {
        return { findings: [], raw: out, rejected: 1, reasons: { [PROVIDER_INVALID_REASON]: 1 } };
      }
      if (this.cfg.cacheEnabled) this.cache.set(key, parsed);
      return {
        findings: aiToFindings(parsed, text),
        raw: parsed,
        rejected: 0,
        reasons: {},
      };
    } catch (err) {
      this.breaker.recordFailure();
      const reason =
        isAbort(err) || String((err as Error)?.name).includes('Abort')
          ? PROVIDER_TIMEOUT_REASON
          : 'provider-error';
      return { findings: [], raw: null, rejected: 1, reasons: { [reason]: 1 } };
    }
  }

  /** Visible for tests. */
  breakerState(): 'closed' | 'open' | 'half-open' {
    return this.breaker.state;
  }

  cacheSize(): number {
    return this.cache.size();
  }
}

function isAbort(err: unknown): boolean {
  return Boolean((err as { name?: string })?.name === 'AbortError');
}

function parseAnalysis(raw: string): AIAnalysis | null {
  // Strict JSON; trim anything outside the first { ... } block.
  const trimmed = raw.trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) return null;
  let jsonText = trimmed.slice(firstBrace, lastBrace + 1);
  try {
    const v = JSON.parse(jsonText);
    const parsed = AIAnalysisSchema.safeParse(v);
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    // Strip stray code fences and retry.
    jsonText = jsonText
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, '')
      .trim();
    try {
      const v = JSON.parse(jsonText);
      const parsed = AIAnalysisSchema.safeParse(v);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}

function aiToFindings(parsed: AIAnalysis, originalText: string): Finding[] {
  return parsed.findings.map((f: AIFinding, idx: number): Finding => {
    const quotes = (f.quotes ?? [])
      .map((q) => {
        const recomputed = recomputeQuote(originalText, q.text);
        return recomputed
          ? {
              text: recomputed.text,
              start: recomputed.start,
              end: recomputed.end,
              from: q.from,
              ...(q.replyId ? { replyId: q.replyId } : {}),
            }
          : null;
      })
      .filter((q): q is NonNullable<typeof q> => q !== null);
    return {
      id: `llm-${idx}-${f.item}`,
      item: f.item,
      label: f.label,
      summary: f.summary.slice(0, 160),
      quotes,
      source: 'local_llm',
      ...(f.risk ? { risk: f.risk } : {}),
      ...(f.metadata ? { metadata: f.metadata } : {}),
    };
  });
}

export async function defaultOllamaGenerate(
  baseUrl: string,
  prompt: string,
  model: string,
  apiKey: string | undefined,
  timeoutMs: number,
  maxOutputTokens: number,
): Promise<OllamaGenerateResponse> {
  const url = `${baseUrl.replace(/\/$/, '')}/api/generate`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        prompt,
        system: LOCAL_LLM_SYSTEM,
        stream: false,
        format: AIAnalysisJsonSchema,
        options: { temperature: 0.1, num_predict: maxOutputTokens },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`ollama-http-${res.status}`);
    }
    const json = (await res.json()) as OllamaGenerateResponse;
    return json;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Re-export normalize for callers using this module to normalize input.
 */
export const internalNormalize = normalize;
