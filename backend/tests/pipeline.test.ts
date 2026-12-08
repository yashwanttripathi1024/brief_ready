import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/pipeline.js';
import { LocalLLMAdapter } from '../src/ai/local-llm.js';
import { GeminiAdapter } from '../src/ai/gemini.js';
import { ClassifierClient, type ClassifierHttpClient } from '../src/ml/classifier-client.js';
import type { AppConfig } from '../src/config.js';
import type { State } from '../src/types.js';

function baseConfig(): AppConfig {
  return {
    NODE_ENV: 'test',
    PORT: 0,
    HOST: '127.0.0.1',
    LOG_LEVEL: 'silent',
    CORS_ORIGIN: '',
    TRUST_PROXY: false,
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'gem',
    GEMINI_ENABLED: true,
    AI_ENABLED: true,
    AI_STRATEGY: 'dual',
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
    ML_NLP_ENABLED: true,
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

describe('analyze pipeline', () => {
  it('runs rules-only when no AI providers configured', async () => {
    const cfg = baseConfig();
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
      emptyState('Need 5 pages and contact form asap'),
    );
    expect(out.findings.length).toBeGreaterThan(0);
    expect(['rules_only', 'partial']).toContain(out.ai.mode);
    expect(['available', 'not_configured', 'disabled']).toContain(
      out.ai.providers.find((p) => p.provider === 'rule')?.state,
    );
  });

  it('detects schedule risk on asap', async () => {
    const cfg = baseConfig();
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
      emptyState('Build asap'),
    );
    expect(out.findings.some((f) => f.risk === 'schedule')).toBe(true);
  });

  it('detects video domain from keywords', async () => {
    const cfg = baseConfig();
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
      emptyState('Make a 30 sec video for youtube'),
      { domain: 'auto' },
    );
    expect(out.state.domain).toBe('video');
  });

  it('handles replies by re-running rules on the reply text', async () => {
    const cfg = baseConfig();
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
    });
    const cls = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: false,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
    });
    const s = emptyState('Need a website');
    s.replies = [{ id: 'r1', questionId: 'q-budget', text: 'around rs. 25000' }];
    const out = await analyze({ config: cfg, localLlm: llm, gemini, classifier: cls }, s);
    expect(out.findings.some((f) => f.item === 'budget')).toBe(true);
  });

  it('honors explicit domain override', async () => {
    const cfg = baseConfig();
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
      emptyState('Need a website'),
      { domain: 'video' },
    );
    expect(out.state.domain).toBe('video');
  });

  it('uses classifier when enabled and available', async () => {
    const cfg = baseConfig();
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
    });
    const fakeClient: ClassifierHttpClient = {
      async get() {
        return { status: 200, body: { status: 'available', model_version: 'v1' } };
      },
      async post() {
        return {
          status: 200,
          body: {
            labels: [{ label: 'pages', score: 0.8 }],
            abstained: false,
            model_version: 'v1',
            language: 'en',
          },
        };
      },
    };
    const cls = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: fakeClient,
    });
    await cls.probe();
    const out = await analyze(
      { config: cfg, localLlm: llm, gemini, classifier: cls },
      emptyState('Need 5 pages'),
    );
    expect(out.ai.providers.find((p) => p.provider === 'local_nlp')?.state).toBe('available');
  });
});
