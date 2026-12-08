import { ThinkingLevel, GoogleGenAI } from '@google/genai';
import type { Finding } from '../types.js';
import type { AIAnalysis } from './schemas.js';
import { GeminiAIAnalysisJsonSchema, AIAnalysisSchema } from './schemas.js';
import { CircuitBreaker } from './breaker.js';
import { Semaphore } from './semaphore.js';
import { DailyQuota } from './quota.js';
import { LRUCache, makeCacheKey } from './cache.js';
import { GEMINI_SYSTEM, buildUserPrompt, type UserPromptContext } from './prompts.js';
import { recomputeQuote } from '../engine/validator.js';

export interface GeminiClient {
  generateJson(args: {
    system: string;
    prompt: string;
    model: string;
    maxOutputTokens: number;
    timeoutMs: number;
  }): Promise<string>;
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
  enabled: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
  concurrency: number;
  dailyCap: number;
  cacheEnabled: boolean;
  cacheTtlSec: number;
  cacheMax: number;
  now?: () => number;
  client?: GeminiClient;
  provider?: 'gemini' | 'groq';
}

export interface GeminiResult {
  findings: Finding[];
  raw: unknown;
  rejected: number;
  reasons: Record<string, number>;
  quotaRemaining: number;
}

const NOT_CONFIGURED = 'provider-not-configured';
const TIMEOUT_REASON = 'provider-timeout';
const INVALID_REASON = 'provider-invalid';
const BREAKER_REASON = 'provider-breaker-open';
const QUOTA_REASON = 'provider-quota-exhausted';

export class GeminiAdapter {
  private readonly breaker: CircuitBreaker;
  private readonly sem: Semaphore;
  private readonly quota: DailyQuota;
  private readonly cache: LRUCache<AIAnalysis>;
  private readonly cfg: GeminiConfig;
  private blockedUntil = 0;

  constructor(cfg: GeminiConfig) {
    this.cfg = cfg;
    this.breaker = new CircuitBreaker({ failureThreshold: 5, resetMs: 30_000 });
    this.sem = new Semaphore(Math.max(1, cfg.concurrency));
    this.quota = new DailyQuota({ cap: cfg.dailyCap, now: cfg.now });
    this.cache = new LRUCache<AIAnalysis>({
      ttlMs: cfg.cacheTtlSec * 1000,
      maxEntries: cfg.cacheMax,
      now: cfg.now,
    });
  }

  get isConfigured(): boolean {
    return Boolean(this.cfg.apiKey) && this.cfg.enabled;
  }

  async analyze(
    text: string,
    packLabel: string,
    checklistKeys: ReadonlyArray<string>,
    context: UserPromptContext = {},
  ): Promise<GeminiResult> {
    if (!this.isConfigured) {
      return {
        findings: [],
        raw: null,
        rejected: 0,
        reasons: { [NOT_CONFIGURED]: 1 },
        quotaRemaining: this.quota.remaining,
      };
    }
    const contextKey = JSON.stringify(context);
    const key = makeCacheKey([
      this.cfg.provider ?? 'gemini',
      this.cfg.model,
      packLabel,
      checklistKeys.join(','),
      text,
      contextKey,
    ]);

    // Cache hits must not consume external-provider quota or be blocked by
    // an open circuit breaker: no provider request is made for a hit.
    if (this.cfg.cacheEnabled) {
      const cached = this.cache.get(key);
      if (cached) {
        return {
          findings: aiToFindings(
            cached,
            text,
            context.replies ?? [],
            this.cfg.provider ?? 'gemini',
          ),
          raw: cached,
          rejected: 0,
          reasons: {},
          quotaRemaining: this.quota.remaining,
        };
      }
    }

    const now = this.cfg.now?.() ?? Date.now();
    if (this.blockedUntil > now) {
      return {
        findings: [],
        raw: null,
        rejected: 0,
        reasons: { [QUOTA_REASON]: 1 },
        quotaRemaining: this.quota.remaining,
      };
    }
    if (!this.breaker.allow()) {
      return {
        findings: [],
        raw: null,
        rejected: 0,
        reasons: { [BREAKER_REASON]: 1 },
        quotaRemaining: this.quota.remaining,
      };
    }
    if (!this.quota.tryConsume()) {
      return {
        findings: [],
        raw: null,
        rejected: 0,
        reasons: { [QUOTA_REASON]: 1 },
        quotaRemaining: this.quota.remaining,
      };
    }

    const prompt = buildUserPrompt(text, packLabel, checklistKeys, context);

    let attempt = 0;
    while (attempt < 2) {
      try {
        const raw = await this.sem.run(async () => {
          if (this.cfg.client) {
            return await this.cfg.client.generateJson({
              system: GEMINI_SYSTEM,
              prompt,
              model: this.cfg.model,
              maxOutputTokens: this.cfg.maxOutputTokens,
              timeoutMs: this.cfg.timeoutMs,
            });
          }
          return await defaultGeminiGenerate(
            this.cfg.apiKey,
            this.cfg.model,
            GEMINI_SYSTEM,
            prompt,
            this.cfg.timeoutMs,
            this.cfg.maxOutputTokens,
          );
        });
        this.breaker.recordSuccess();
        const parsed = parseAnalysis(raw);
        if (!parsed) {
          return {
            findings: [],
            raw,
            rejected: 1,
            reasons: { [INVALID_REASON]: 1 },
            quotaRemaining: this.quota.remaining,
          };
        }
        if (this.cfg.cacheEnabled) this.cache.set(key, parsed);
        return {
          findings: aiToFindings(
            parsed,
            text,
            context.replies ?? [],
            this.cfg.provider ?? 'gemini',
          ),
          raw: parsed,
          rejected: 0,
          reasons: {},
          quotaRemaining: this.quota.remaining,
        };
      } catch (err) {
        this.breaker.recordFailure();

        const diagnostic = geminiErrorDiagnostic(err, this.cfg.apiKey);
        const providerName = this.cfg.provider ?? 'gemini';
        console.error(`[${providerName}] generation failed:`, diagnostic);

        const { status, code, name, message } = diagnostic;
        if (status === 429) {
          const retryMs = diagnostic.retryAfterMs ?? 60_000;
          this.blockedUntil =
            (this.cfg.now?.() ?? Date.now()) +
            Math.min(Math.max(retryMs, 1000), 24 * 60 * 60 * 1000);
        }
        const deadlineExceeded =
          status === 504 ||
          code?.toUpperCase() === 'DEADLINE_EXCEEDED' ||
          /DEADLINE_EXCEEDED|deadline expired/i.test(message);

        const timedOut =
          name === 'AbortError' ||
          name === 'RequestTimeoutError' ||
          name === 'TimeoutError' ||
          deadlineExceeded;

        const retryableServerFailure = status === 500 || status === 502 || status === 503;

        if (attempt === 0 && retryableServerFailure && !timedOut) {
          attempt++;
          if (this.quota.tryConsume()) continue;
        }

        const reason = timedOut
          ? TIMEOUT_REASON
          : status === 429
            ? QUOTA_REASON
            : `provider-error-${typeof status === 'number' ? status : 'unknown'}`;

        return {
          findings: [],
          raw: null,
          rejected: 1,
          reasons: { [reason]: 1 },
          quotaRemaining: this.quota.remaining,
        };
      }
    }
    return {
      findings: [],
      raw: null,
      rejected: 1,
      reasons: { [TIMEOUT_REASON]: 1 },
      quotaRemaining: this.quota.remaining,
    };
  }

  /** Visible for tests. */
  breakerState(): 'closed' | 'open' | 'half-open' {
    return this.breaker.state;
  }

  cacheSize(): number {
    return this.cache.size();
  }

  quotaRemaining(): number {
    return this.quota.remaining;
  }
}

function geminiErrorDiagnostic(
  err: unknown,
  apiKey: string,
): {
  name: string;
  status?: number;
  code?: string;
  message: string;
  retryAfterMs?: number;
} {
  const record = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;

  const response =
    typeof record.response === 'object' && record.response !== null
      ? (record.response as Record<string, unknown>)
      : {};
  const nestedError =
    typeof record.error === 'object' && record.error !== null
      ? (record.error as Record<string, unknown>)
      : {};

  let message = typeof record.message === 'string' ? record.message : String(err);
  if (apiKey) message = message.split(apiKey).join('[REDACTED]');
  message = message.replace(/([?&](?:key|api_key)=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  message = message.slice(0, 400);

  const rawStatus = record.status ?? record.statusCode ?? response.status ?? nestedError.code;
  let status: number | undefined;
  if (typeof rawStatus === 'number' && Number.isFinite(rawStatus)) {
    status = rawStatus;
  } else if (typeof rawStatus === 'string') {
    const match = rawStatus.match(/\b([1-5]\d{2})\b/);
    if (match) status = Number(match[1]);
  }
  if (status === undefined) {
    const messageMatch = message.match(/(?:got\s+status\s*:|status\s*:|HTTP\s+)([1-5]\d{2})/i);
    if (messageMatch?.[1]) status = Number(messageMatch[1]);
  }

  const name = typeof record.name === 'string' ? record.name : 'Error';
  const rawCode = record.code ?? nestedError.status;
  const code =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? String(rawCode).slice(0, 100)
      : undefined;

  return {
    name,
    ...(status !== undefined ? { status } : {}),
    ...(code ? { code } : {}),
    ...(typeof record.retryAfterMs === 'number' && Number.isFinite(record.retryAfterMs)
      ? { retryAfterMs: record.retryAfterMs }
      : {}),
    message,
  };
}

function parseAnalysis(raw: string): AIAnalysis | null {
  const trimmed = raw.trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) return null;
  try {
    const v = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    const parsed = AIAnalysisSchema.safeParse(v);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function aiToFindings(
  parsed: AIAnalysis,
  originalText: string,
  replies: ReadonlyArray<{ id: string; text: string }>,
  source: 'gemini' | 'groq' = 'gemini',
): Finding[] {
  const replyMap = new Map(replies.map((reply) => [reply.id, reply.text]));
  return parsed.findings.map((f, idx): Finding => {
    const quotes = (f.quotes ?? [])
      .map((q) => {
        const sourceText =
          q.from === 'original' ? originalText : q.replyId ? replyMap.get(q.replyId) : undefined;
        if (sourceText === undefined) return null;
        const recomputed = recomputeQuote(sourceText, q.text);
        return recomputed
          ? {
              text: recomputed.text,
              start: recomputed.start,
              end: recomputed.end,
              from: q.from,
              ...(q.from === 'reply' && q.replyId ? { replyId: q.replyId } : {}),
            }
          : null;
      })
      .filter((q): q is NonNullable<typeof q> => q !== null);
    return {
      id: `${source}-${idx}-${f.item}`,
      item: f.item,
      label: f.label,
      summary: f.summary.slice(0, 160),
      quotes,
      source,
      ...(f.risk ? { risk: f.risk } : {}),
      ...(f.metadata ? { metadata: f.metadata } : {}),
    };
  });
}

export async function defaultGeminiGenerate(
  apiKey: string,
  model: string,
  system: string,
  prompt: string,
  timeoutMs: number,
  maxOutputTokens: number,
): Promise<string> {
  // Pin the stable Developer API version so SDK defaults cannot silently
  // switch the endpoint used by this backend.
  const client = new GoogleGenAI({ apiKey, apiVersion: 'v1' });
  const response = await client.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: {
      systemInstruction: system,
      responseMimeType: 'application/json',
      // responseJsonSchema is the current SDK's JSON-Schema path. Unlike the
      // older responseSchema subset, it supports additionalProperties.
      responseJsonSchema: GeminiAIAnalysisJsonSchema,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      // The adapter owns retry policy and daily quota accounting. Disable
      // SDK-internal retries so a single adapter attempt is one HTTP attempt.
      httpOptions: {
        timeout: timeoutMs,
        retryOptions: { attempts: 1 },
      },
      // Do not let the SDK transparently make continuation requests: one
      // adapter attempt must remain one billable provider generation.
      automaticContinuation: false,
      temperature: 0.1,
      maxOutputTokens,
    },
  });

  const text = response.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    const reasons = (response.candidates ?? [])
      .map((candidate) => candidate.finishReason)
      .filter((reason): reason is NonNullable<typeof reason> => Boolean(reason));
    throw new Error(
      reasons.length > 0 ? `gemini-empty-response:${reasons.join(',')}` : 'gemini-empty-response',
    );
  }
  return text;
}
