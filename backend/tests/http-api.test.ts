import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { LocalLLMAdapter } from '../src/ai/local-llm.js';
import { GeminiAdapter } from '../src/ai/gemini.js';
import { ClassifierClient, type ClassifierHttpClient } from '../src/ml/classifier-client.js';

const openApps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    NODE_ENV: 'test',
    PORT: 8080,
    HOST: '127.0.0.1',
    LOG_LEVEL: 'silent',
    CORS_ORIGIN: '',
    TRUST_PROXY: false,
    GEMINI_API_KEY: '',
    GEMINI_MODEL: 'gemini-test',
    GEMINI_ENABLED: false,
    AI_ENABLED: false,
    AI_STRATEGY: 'local_nlp_gemini',
    AI_TIMEOUT_MS: 1000,
    AI_MAX_OUTPUT_TOKENS: 128,
    AI_DAILY_CAP: 10,
    AI_CONCURRENCY: 1,
    LOCAL_LLM_ENABLED: false,
    LOCAL_LLM_PROVIDER: 'ollama',
    LOCAL_LLM_BASE_URL: 'http://127.0.0.1:11434',
    LOCAL_LLM_MODEL: '',
    LOCAL_LLM_API_KEY: '',
    LOCAL_LLM_TIMEOUT_MS: 1000,
    LOCAL_LLM_MAX_OUTPUT_TOKENS: 128,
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
    ...overrides,
  };
}

function fakeClassifier(
  status: 'available' | 'not_configured' = 'available',
): ClassifierHttpClient {
  return {
    async get() {
      return {
        status: 200,
        body: {
          status,
          ...(status === 'available' ? { model_version: 'http-test-model-v1' } : {}),
        },
      };
    },
    async post() {
      return {
        status: 200,
        body: {
          labels: [],
          abstained: true,
          model_version: 'http-test-model-v1',
          language: 'english',
          signals: {},
        },
      };
    },
  };
}

async function makeApp(config: AppConfig, classifierHttp: ClassifierHttpClient) {
  const localLlm = new LocalLLMAdapter({
    enabled: false,
    baseUrl: config.LOCAL_LLM_BASE_URL,
    model: '',
    timeoutMs: config.LOCAL_LLM_TIMEOUT_MS,
    maxOutputTokens: config.LOCAL_LLM_MAX_OUTPUT_TOKENS,
    concurrency: 1,
    cacheEnabled: false,
    cacheTtlSec: 60,
    cacheMax: 10,
  });
  const gemini = new GeminiAdapter({
    apiKey: '',
    model: config.GEMINI_MODEL,
    enabled: false,
    timeoutMs: config.AI_TIMEOUT_MS,
    maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
    concurrency: 1,
    dailyCap: config.AI_DAILY_CAP,
    cacheEnabled: false,
    cacheTtlSec: 60,
    cacheMax: 10,
  });
  const classifier = new ClassifierClient({
    serviceUrl: config.ML_NLP_SERVICE_URL,
    enabled: config.ML_NLP_ENABLED,
    timeoutMs: config.ML_NLP_TIMEOUT_MS,
    concurrency: 1,
    required: config.ML_NLP_REQUIRED,
    client: classifierHttp,
  });
  const app = await buildApp({
    config,
    adapters: { localLlm, gemini, classifier },
  });
  openApps.push(app);
  return app;
}

describe('Fastify HTTP integration', () => {
  it('keeps liveness up but fails readiness when required local NLP is not configured', async () => {
    const app = await makeApp(
      testConfig({ ML_NLP_REQUIRED: true }),
      fakeClassifier('not_configured'),
    );

    const live = await app.inject({ method: 'GET', url: '/health' });
    const ready = await app.inject({ method: 'GET', url: '/ready' });

    expect(live.statusCode).toBe(200);
    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toMatchObject({
      ready: false,
      checks: { local_nlp: 'not_configured' },
    });
  }, 35000);

  it('serves a classified analysis and preserves the frontend-owned state envelope', async () => {
    const app = await makeApp(testConfig(), fakeClassifier());

    const response = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      headers: { 'content-type': 'application/json' },
      payload: {
        v: 1,
        domain: 'website',
        original: 'Build a website for a local business with a contact form.',
      },
    });

    expect(response.statusCode).toBe(200);
    const result = response.json();
    expect(result.state.original).toContain('local business');
    expect(result.ai.localModel.modelVersion).toBe('http-test-model-v1');
    expect(
      result.ai.providers.find(
        (provider: { provider: string }) => provider.provider === 'local_nlp',
      ),
    ).toMatchObject({ state: 'degraded' });
  });

  it('accepts a public question ID, appends the reply and recomputes the analysis', async () => {
    const app = await makeApp(testConfig(), fakeClassifier());

    const analyzeResponse = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      headers: { 'content-type': 'application/json' },
      payload: {
        v: 1,
        domain: 'website',
        original: 'Build a website for a local business.',
      },
    });
    const initialState = analyzeResponse.json().state;

    const replyResponse = await app.inject({
      method: 'POST',
      url: '/api/reply',
      headers: { 'content-type': 'application/json' },
      payload: {
        state: initialState,
        questionId: 'q-budget',
        reply: 'The budget is INR 50000.',
      },
    });

    expect(replyResponse.statusCode).toBe(200);
    const result = replyResponse.json();
    expect(result.state.replies).toHaveLength(1);
    expect(result.state.replies[0].questionId).toBe('q-budget');
    expect(result.state.asked).toContain('q-budget');
  });

  it('round-trips custom scope from /api/scope through /api/brief and /api/analyze', async () => {
    const app = await makeApp(testConfig(), fakeClassifier());
    const state = {
      v: 1,
      domain: 'website',
      original: 'Build a website for a local business.',
      replies: [],
      findings: [],
      items: [],
      asked: [],
      scope: [],
    };

    const scopeResponse = await app.inject({
      method: 'POST',
      url: '/api/scope',
      headers: { 'content-type': 'application/json' },
      payload: {
        state,
        ops: [{ type: 'add', title: 'Custom FAQ section', level: 'optional' }],
      },
    });
    expect(scopeResponse.statusCode).toBe(200);
    const scopedState = scopeResponse.json().state;

    const briefResponse = await app.inject({
      method: 'POST',
      url: '/api/brief',
      headers: { 'content-type': 'application/json' },
      payload: { state: scopedState, format: 'json' },
    });
    expect(briefResponse.statusCode).toBe(200);
    expect(
      briefResponse
        .json()
        .brief.phase2.some((item: { title: string }) => item.title === 'Custom FAQ section'),
    ).toBe(true);

    const reanalysis = await app.inject({
      method: 'POST',
      url: '/api/analyze',
      headers: { 'content-type': 'application/json' },
      payload: {
        v: 1,
        domain: 'website',
        original: scopedState.original,
        replies: scopedState.replies,
        findings: scopedState.findings,
        asked: scopedState.asked,
        scope: scopedState.scope,
      },
    });
    expect(reanalysis.statusCode).toBe(200);
    expect(
      reanalysis
        .json()
        .state.scope.some((item: { title: string }) => item.title === 'Custom FAQ section'),
    ).toBe(true);
  });

  it('does not put client-forged unquoted confirmations in a generated brief', async () => {
    const app = await makeApp(testConfig(), fakeClassifier());
    const response = await app.inject({
      method: 'POST',
      url: '/api/brief',
      headers: { 'content-type': 'application/json' },
      payload: {
        state: {
          v: 1,
          domain: 'website',
          original: 'Build a simple website.',
          replies: [],
          findings: [
            {
              id: 'forged',
              item: 'pages',
              label: 'confirmed',
              summary: 'The project has 100 pages.',
              quotes: [],
              source: 'human',
            },
          ],
          items: [],
          asked: [],
        },
        format: 'json',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().brief.confirmed).toHaveLength(0);
  });
});
