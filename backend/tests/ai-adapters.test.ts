import { describe, expect, it } from 'vitest';
import { LocalLLMAdapter, type OllamaClient } from '../src/ai/local-llm.js';
import { GeminiAdapter, type GeminiClient } from '../src/ai/gemini.js';
import { ClassifierClient, type ClassifierHttpClient } from '../src/ml/classifier-client.js';

function fakeOllama(response: string): OllamaClient {
  return {
    async generate() {
      return { response };
    },
  };
}

function failingOllama(): OllamaClient {
  return {
    async generate() {
      throw Object.assign(new Error('timeout'), { name: 'AbortError' });
    },
  };
}

function fakeGemini(response: string): GeminiClient {
  return {
    async generateJson() {
      return response;
    },
  };
}

function failingGemini(): GeminiClient {
  return {
    async generateJson() {
      throw Object.assign(new Error('http-500'), { status: 500 });
    },
  };
}

function fakeClassifier(labels: Array<{ label: string; score: number }>): ClassifierHttpClient {
  return {
    async get() {
      return { status: 200, body: { status: 'available', model_version: 'v1' } };
    },
    async post() {
      return {
        status: 200,
        body: {
          labels,
          abstained: false,
          model_version: 'v1',
          language: 'en',
        },
      };
    },
  };
}

function missingClassifier(): ClassifierHttpClient {
  return {
    async get() {
      return { status: 200, body: { status: 'not_configured' } };
    },
    async post() {
      return { status: 503, body: { error: 'no model' } };
    },
  };
}

describe('LocalLLMAdapter', () => {
  it('honors LOCAL_LLM_ENABLED=false even when a model is configured', async () => {
    const a = new LocalLLMAdapter({
      enabled: false,
      baseUrl: 'http://x',
      model: 'configured-model',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.reasons['provider-not-configured']).toBe(1);
  });

  it('returns not_configured when no model', async () => {
    const a = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: '',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.findings.length).toBe(0);
    expect(r.reasons['provider-not-configured']).toBe(1);
  });

  it('parses valid output', async () => {
    const a = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: fakeOllama(
        JSON.stringify({
          findings: [
            {
              item: 'pages',
              label: 'confirmed',
              summary: 'Pages mentioned.',
              quotes: [{ text: 'pages', start: 0, end: 5, from: 'original' }],
            },
          ],
          notes: '',
        }),
      ),
    });
    const r = await a.analyze('pages here', 'Website', ['pages']);
    expect(r.findings.length).toBe(1);
    expect(r.findings[0]?.source).toBe('local_llm');
  });

  it('handles timeout via abort', async () => {
    const a = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: failingOllama(),
    });
    const r = await a.analyze('pages here', 'Website', ['pages']);
    expect(r.findings.length).toBe(0);
    expect(r.reasons['provider-timeout']).toBe(1);
  });

  it('opens breaker after 5 failures', async () => {
    const a = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: failingOllama(),
    });
    for (let i = 0; i < 5; i++) await a.analyze('x', 'Website', ['pages']);
    expect(a.breakerState()).toBe('open');
    const r = await a.analyze('x', 'Website', ['pages']);
    expect(r.reasons['provider-breaker-open']).toBe(1);
  });

  it('rejects malformed JSON', async () => {
    const a = new LocalLLMAdapter({
      baseUrl: 'http://x',
      model: 'llama',
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: fakeOllama('not-json'),
    });
    const r = await a.analyze('pages', 'Website', ['pages']);
    expect(r.reasons['provider-invalid']).toBe(1);
  });
});

describe('GeminiAdapter', () => {
  it('returns not_configured when no api key', async () => {
    const a = new GeminiAdapter({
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
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.reasons['provider-not-configured']).toBe(1);
  });

  it('parses valid output', async () => {
    const a = new GeminiAdapter({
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
      client: fakeGemini(JSON.stringify({ findings: [], notes: '' })),
    });
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.findings.length).toBe(0);
  });

  it('reports quota exhausted', async () => {
    const a = new GeminiAdapter({
      apiKey: 'k',
      model: 'gem',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: fakeGemini(JSON.stringify({ findings: [], notes: '' })),
    });
    await a.analyze('hello', 'Website', ['pages']);
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.reasons['provider-quota-exhausted']).toBe(1);
  });

  it('serves cache hits without consuming the daily Gemini quota', async () => {
    let calls = 0;
    const a = new GeminiAdapter({
      apiKey: 'k',
      model: 'gem',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 1,
      cacheEnabled: true,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        async generateJson() {
          calls++;
          return JSON.stringify({ findings: [], notes: '' });
        },
      },
    });
    const first = await a.analyze('same message', 'Website', ['pages']);
    const second = await a.analyze('same message', 'Website', ['pages']);

    expect(calls).toBe(1);
    expect(first.quotaRemaining).toBe(0);
    expect(second.reasons).toEqual({});
    expect(second.quotaRemaining).toBe(0);
  });

  it('counts a transient retry against the daily provider request cap', async () => {
    let calls = 0;
    const a = new GeminiAdapter({
      apiKey: 'k',
      model: 'gem',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 100,
      concurrency: 1,
      dailyCap: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: {
        async generateJson() {
          calls++;
          throw Object.assign(new Error('temporary server failure'), { status: 500 });
        },
      },
    });

    const first = await a.analyze('transient failure', 'Website', ['pages']);
    const second = await a.analyze('another request', 'Website', ['pages']);

    expect(calls).toBe(1);
    expect(first.reasons['provider-error-500']).toBe(1);
    expect(first.quotaRemaining).toBe(0);
    expect(second.reasons['provider-quota-exhausted']).toBe(1);
  });

  it('records failure from non-OK provider', async () => {
    const a = new GeminiAdapter({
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
      client: failingGemini(),
    });
    const r = await a.analyze('hello', 'Website', ['pages']);
    expect(r.reasons['provider-error-500']).toBe(1);
  });
});

describe('ClassifierClient', () => {
  it('returns not_configured when disabled', async () => {
    const c = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: false,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
    });
    const r = await c.classify('hello');
    expect(r.available).toBe(false);
    expect(r.reason).toBe('service-not-configured');
  });

  it('returns not_configured when service health reports not_configured', async () => {
    const c = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: missingClassifier(),
    });
    await c.probe();
    const r = await c.classify('hello');
    expect(r.available).toBe(false);
    expect(r.reason).toBe('service-not-configured');
  });

  it('probes service health lazily before first classification', async () => {
    const c = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: fakeClassifier([{ label: 'pages', score: 0.9 }]),
    });
    const r = await c.classify('hello');
    expect(r.available).toBe(true);
    expect(r.findings.length).toBe(1);
  });

  it('returns predictions when available', async () => {
    const c = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: fakeClassifier([{ label: 'pages', score: 0.9 }]),
    });
    await c.probe();
    const r = await c.classify('hello');
    expect(r.available).toBe(true);
    expect(r.findings.length).toBe(1);
  });

  it('returns no findings when abstained', async () => {
    const c = new ClassifierClient({
      serviceUrl: 'http://x',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: {
        async get() {
          return { status: 200, body: { status: 'available', model_version: 'v1' } };
        },
        async post() {
          return {
            status: 200,
            body: { labels: [], abstained: true, model_version: 'v1', language: 'en' },
          };
        },
      },
    });
    await c.probe();
    const r = await c.classify('hello');
    expect(r.available).toBe(true);
    expect(r.findings.length).toBe(0);
  });
});
