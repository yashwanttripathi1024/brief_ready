import { describe, expect, it } from 'vitest';
import { diffStates } from '../src/engine/diff.js';
import { reconcileAIRule } from '../src/engine/reconcile.js';
import { analyze } from '../src/engine/pipeline.js';
import { LocalLLMAdapter } from '../src/ai/local-llm.js';
import { GeminiAdapter } from '../src/ai/gemini.js';
import { ClassifierClient } from '../src/ml/classifier-client.js';
import type { AppConfig } from '../src/config.js';
import type { Finding, State } from '../src/types.js';

function f(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'f1',
    item: 'pages',
    label: 'confirmed',
    summary: 'Pages',
    quotes: [{ text: 'pages', start: 0, end: 5, from: 'original' }],
    source: 'rule',
    ...overrides,
  };
}

function baseConfig(): AppConfig {
  return {
    NODE_ENV: 'test',
    PORT: 0,
    HOST: '127.0.0.1',
    LOG_LEVEL: 'silent',
    CORS_ORIGIN: '',
    TRUST_PROXY: false,
    GEMINI_API_KEY: '',
    GEMINI_MODEL: 'gem',
    GEMINI_ENABLED: true,
    AI_ENABLED: true,
    AI_STRATEGY: 'local_only',
    AI_TIMEOUT_MS: 1000,
    AI_MAX_OUTPUT_TOKENS: 100,
    AI_DAILY_CAP: 100,
    AI_CONCURRENCY: 1,
    LOCAL_LLM_ENABLED: true,
    LOCAL_LLM_PROVIDER: 'ollama',
    LOCAL_LLM_BASE_URL: 'http://127.0.0.1:11434',
    LOCAL_LLM_MODEL: 'llama',
    LOCAL_LLM_API_KEY: '',
    LOCAL_LLM_TIMEOUT_MS: 1000,
    LOCAL_LLM_MAX_OUTPUT_TOKENS: 100,
    LOCAL_LLM_CONCURRENCY: 1,
    ML_NLP_ENABLED: false,
    ML_NLP_SERVICE_URL: 'http://127.0.0.1:8090',
    ML_NLP_TIMEOUT_MS: 1000,
    ML_NLP_REQUIRED: false,
    MAX_INPUT_CHARS: 4000,
    MAX_REPLY_CHARS: 1500,
    RATE_LIMIT_PER_MIN: 60,
    AI_RATE_LIMIT_PER_MIN: 12,
    CACHE_ENABLED: false,
    CACHE_TTL_SEC: 60,
    CACHE_MAX: 10,
  };
}

function emptyState(text: string): State {
  return {
    v: 1,
    domain: 'website',
    original: text,
    replies: [],
    findings: [],
    items: [],
    asked: [],
  };
}

describe('diff scope', () => {
  it('detects removed scope item', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const before = {
      ...a,
      scope: [{ id: 's1', title: 'x', level: 'required', phase: 1, origin: 'human' as const }],
    } as unknown as State;
    const after = { ...a, scope: [] } as unknown as State;
    const d = diffStates(before, after);
    expect(d.removedScope.length).toBe(1);
  });

  it('detects added scope item', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const before = { ...a, scope: [] } as unknown as State;
    const after = {
      ...a,
      scope: [{ id: 's1', title: 'x', level: 'required', phase: 1, origin: 'human' as const }],
    } as unknown as State;
    const d = diffStates(before, after);
    expect(d.addedScope.length).toBe(1);
  });

  it('detects changed scope item', () => {
    const a: State = {
      v: 1,
      domain: 'website',
      original: 'x',
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const before = {
      ...a,
      scope: [{ id: 's1', title: 'old', level: 'required', phase: 1, origin: 'human' as const }],
    } as unknown as State;
    const after = {
      ...a,
      scope: [{ id: 's1', title: 'new', level: 'required', phase: 1, origin: 'human' as const }],
    } as unknown as State;
    const d = diffStates(before, after);
    expect(d.changedScope.length).toBe(1);
  });
});

describe('reconcile additional', () => {
  it('handles ai only with matching rule key', () => {
    const rule = f({ id: 'r', item: 'pages', label: 'confirmed', source: 'rule' });
    const ai = f({ id: 'a', item: 'pages', label: 'confirmed', source: 'gemini' });
    const out = reconcileAIRule([rule], [ai]);
    expect(out.merged.length).toBeGreaterThan(0);
  });

  it('keeps rule finding when ai only has matching unclear key', () => {
    const rule = f({ id: 'r', item: 'pages', label: 'confirmed', source: 'rule' });
    const ai = f({ id: 'a', item: 'pages', label: 'unclear', source: 'gemini' });
    const out = reconcileAIRule([rule], [ai]);
    expect(out.disagreements.length).toBeGreaterThan(0);
  });
});

describe('pipeline branches', () => {
  it('falls back to gemini when local_primary_gemini_fallback', async () => {
    const cfg: AppConfig = { ...baseConfig(), AI_STRATEGY: 'local_primary_gemini_fallback' };
    const llm = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: '',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const gemini = new GeminiAdapter({
      apiKey: 'k',
      model: 'gem',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 100,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        generateJson: async () => JSON.stringify({ findings: [] }),
      },
    });
    const cls = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: false,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
    });
    const out = await analyze(
      { config: cfg, localLlm: llm, gemini, classifier: cls },
      emptyState('Need 5 pages'),
    );
    expect(out.ai.providers.find((p) => p.provider === 'gemini')?.state).toBeDefined();
  });

  it('reports gemini_only mode when local llm disabled', async () => {
    const cfg: AppConfig = {
      ...baseConfig(),
      LOCAL_LLM_ENABLED: false,
      AI_STRATEGY: 'gemini_only',
    };
    const llm = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const gemini = new GeminiAdapter({
      apiKey: '',
      model: 'gem',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 100,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        generateJson: async () => JSON.stringify({ findings: [] }),
      },
    });
    const cls = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: false,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
    });
    const out = await analyze(
      { config: cfg, localLlm: llm, gemini, classifier: cls },
      emptyState('hello'),
    );
    expect(out.ai.mode).toBeDefined();
  });

  it('reports local_llm_only when gemini disabled', async () => {
    const cfg: AppConfig = { ...baseConfig(), GEMINI_ENABLED: false, AI_STRATEGY: 'local_only' };
    const llm = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        async generate() {
          return { response: JSON.stringify({ findings: [], notes: '' }) };
        },
      },
    });
    const gemini = new GeminiAdapter({
      apiKey: '',
      model: 'gem',
      enabled: false,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 100,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        generateJson: async () => JSON.stringify({ findings: [] }),
      },
    });
    const cls = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: false,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
    });
    const out = await analyze(
      { config: cfg, localLlm: llm, gemini, classifier: cls },
      emptyState('Need pages'),
    );
    expect(out.ai.providers.find((p) => p.provider === 'local_llm')?.state).toBe('available');
  });
});
