import type { Finding } from '../types.js';
import type { ClassifierHealth, ClassifierPrediction } from './schemas.js';
import { ClassifierHealthSchema, ClassifierPredictionSchema } from './schemas.js';
import { Semaphore } from '../ai/semaphore.js';

export interface ClassifierHttpClient {
  get(path: string): Promise<{ status: number; body: unknown }>;
  post(path: string, body: unknown): Promise<{ status: number; body: unknown }>;
}

export interface ClassifierClientConfig {
  serviceUrl: string;
  enabled: boolean;
  timeoutMs: number;
  concurrency: number;
  required: boolean;
  client?: ClassifierHttpClient;
}

export interface ClassifierRunResult {
  findings: Finding[];
  available: boolean;
  raw: ClassifierPrediction | null;
  reason?: string;
}

const NOT_CONFIGURED = 'service-not-configured';
const TIMEOUT = 'service-timeout';
const INVALID = 'service-invalid-response';
const UNAVAILABLE = 'service-unavailable';

export class ClassifierClient {
  private readonly cfg: ClassifierClientConfig;
  private readonly sem: Semaphore;
  private health: ClassifierHealth = { status: 'unavailable' };
  private probed = false;
  private lastProbeAt = 0;
  private readonly probeIntervalMs = 5_000;

  constructor(cfg: ClassifierClientConfig) {
    this.cfg = cfg;
    this.sem = new Semaphore(Math.max(1, cfg.concurrency));
  }

  async probe(force = false): Promise<ClassifierHealth> {
    const now = Date.now();
    if (this.probed && !force && now - this.lastProbeAt < this.probeIntervalMs) {
      return this.health;
    }
    this.probed = true;
    this.lastProbeAt = now;
    if (!this.cfg.enabled) {
      this.health = { status: 'unavailable' };
      return this.health;
    }
    try {
      const res = await this.sem.run(async () => {
        if (this.cfg.client) {
          return await this.cfg.client.get('/health');
        }
        return await defaultGet(
          `${this.cfg.serviceUrl.replace(/\/$/, '')}/health`,
          this.cfg.timeoutMs,
        );
      });
      if (res.status !== 200) {
        console.warn('[classifier] health endpoint returned a non-200 status', {
          status: res.status,
        });
        this.health = { status: 'unavailable' };
        return this.health;
      }
      const parsed = ClassifierHealthSchema.safeParse(res.body);
      if (!parsed.success) {
        console.warn('[classifier] health endpoint returned an invalid response');
        this.health = { status: 'unavailable' };
        return this.health;
      }
      this.health = parsed.data;
      return this.health;
    } catch (err) {
      const record = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;
      const cause = (typeof record.cause === 'object' && record.cause !== null
        ? record.cause
        : {}) as Record<string, unknown>;
      console.warn('[classifier] health probe failed', {
        errorName: typeof record.name === 'string' ? record.name : 'unknown',
        errorCode: typeof cause.code === 'string' ? cause.code
          : typeof record.code === 'string' ? record.code : 'unknown',
      });
      this.health = { status: 'unavailable' };
      return this.health;
    }
  }

  async classify(text: string): Promise<ClassifierRunResult> {
    if (!this.cfg.enabled) {
      return { findings: [], available: false, raw: null, reason: NOT_CONFIGURED };
    }
    // Probe lazily so the production path never relies on an uncalled
    // startup hook to discover whether model artifacts are available.
    if (!this.probed || Date.now() - this.lastProbeAt >= this.probeIntervalMs) {
      await this.probe();
    }
    if (this.health.status !== 'available') {
      return {
        findings: [],
        available: false,
        raw: null,
        reason: this.health.status === 'not_configured' ? NOT_CONFIGURED : UNAVAILABLE,
      };
    }
    try {
      const res = await this.sem.run(async () => {
        if (this.cfg.client) {
          return await this.cfg.client.post('/classify', { text });
        }
        return await defaultPost(
          `${this.cfg.serviceUrl.replace(/\/$/, '')}/classify`,
          { text },
          this.cfg.timeoutMs,
        );
      });
      if (res.status !== 200) {
        this.health = { status: 'unavailable' };
        this.lastProbeAt = Date.now();
        return { findings: [], available: false, raw: null, reason: UNAVAILABLE };
      }
      const parsed = ClassifierPredictionSchema.safeParse(res.body);
      if (!parsed.success) {
        this.health = { status: 'unavailable' };
        this.lastProbeAt = Date.now();
        return { findings: [], available: false, raw: null, reason: INVALID };
      }
      const findings = predictionToFindings(parsed.data, text);
      return { findings, available: true, raw: parsed.data };
    } catch (err) {
      this.health = { status: 'unavailable' };
      this.lastProbeAt = Date.now();
      const reason = (err as { name?: string })?.name === 'AbortError' ? TIMEOUT : UNAVAILABLE;
      return { findings: [], available: false, raw: null, reason };
    }
  }
}

function predictionToFindings(p: ClassifierPrediction, _original: string): Finding[] {
  if (p.abstained || p.labels.length === 0) return [];
  return p.labels.slice(0, 5).map(
    (label, index): Finding => ({
      id: `ml-${index}-${label.label}`,
      item: label.label,
      // Classification is a candidate signal, never evidence that the client
      // actually requested this feature. It must remain outside readiness/scope.
      label: 'ai_suggestion',
      summary: `The local NLP model detected a possible ${label.label.replace(/[_-]+/g, ' ')} topic. Confirm with the client before treating it as a requirement.`,
      quotes: [],
      source: 'local_nlp',
      metadata: {
        model_score: label.score,
        model_version: p.model_version ?? null,
        language: p.language ?? null,
        signals: p.signals ?? {},
      },
    }),
  );
}

export async function defaultGet(
  url: string,
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

export async function defaultPost(
  url: string,
  body: unknown,
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json };
  } finally {
    clearTimeout(timer);
  }
}
