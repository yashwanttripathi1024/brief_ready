import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/pipeline.js';
import { LocalLLMAdapter } from '../src/ai/local-llm.js';
import { GeminiAdapter, type GeminiClient } from '../src/ai/gemini.js';
import { ClassifierClient, type ClassifierHttpClient } from '../src/ml/classifier-client.js';
import type { AppConfig } from '../src/config.js';
import type { State } from '../src/types.js';

const config: AppConfig = {
  NODE_ENV: 'test',
  PORT: 8080,
  HOST: '127.0.0.1',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: '',
  TRUST_PROXY: false,
  GEMINI_API_KEY: 'test-key',
  GEMINI_MODEL: 'gemini-test',
  GEMINI_ENABLED: true,
  AI_ENABLED: true,
  AI_STRATEGY: 'local_nlp_gemini',
  AI_TIMEOUT_MS: 1000,
  AI_MAX_OUTPUT_TOKENS: 256,
  AI_DAILY_CAP: 100,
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
};

const state: State = {
  v: 1,
  domain: 'website',
  original: 'Need a website with five pages and a contact form.',
  replies: [{ id: 'reply-1', questionId: 'q-budget', text: 'Budget is INR 50000.' }],
  findings: [],
  items: [],
  asked: [],
};

describe('local trained NLP + Gemini strategy', () => {
  it('runs local NLP classifier and Gemini without requiring Ollama', async () => {
    const callOrder: string[] = [];
    let capturedPrompt = '';
    const geminiClient: GeminiClient = {
      async generateJson(args) {
        callOrder.push('gemini');
        capturedPrompt = args.prompt;
        return JSON.stringify({ findings: [], notes: 'No additional supported claims.' });
      },
    };
    const classifierClient: ClassifierHttpClient = {
      async get() {
        return { status: 200, body: { status: 'available', model_version: 'test-model-v1' } };
      },
      async post() {
        callOrder.push('local_nlp');
        return {
          status: 200,
          body: {
            labels: [{ label: 'web_project', score: 0.93 }],
            abstained: false,
            model_version: 'test-model-v1',
            language: 'en',
            signals: { polarity: 'positive', modality: 'required' },
          },
        };
      },
    };
    const localLlm = new LocalLLMAdapter({
      enabled: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: '',
      timeoutMs: 1000,
      maxOutputTokens: 128,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const gemini = new GeminiAdapter({
      apiKey: 'test-key',
      model: 'gemini-test',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 256,
      concurrency: 1,
      dailyCap: 100,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: geminiClient,
    });
    const classifier = new ClassifierClient({
      serviceUrl: 'http://127.0.0.1:8090',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: classifierClient,
    });

    const result = await analyze({ config, localLlm, gemini, classifier }, state);

    expect(result.ai.strategy).toBe('local_nlp_gemini');
    expect(result.ai.mode).toBe('hybrid_local_nlp_gemini');
    expect(result.ai.providers.find((provider) => provider.provider === 'local_nlp')?.state).toBe(
      'available',
    );
    expect(result.ai.providers.find((provider) => provider.provider === 'gemini')?.state).toBe(
      'available',
    );
    expect(result.ai.providers.find((provider) => provider.provider === 'local_llm')?.state).toBe(
      'disabled',
    );
    expect(result.ai.localModel?.modelVersion).toBe('test-model-v1');
    expect(callOrder).toEqual(['local_nlp', 'gemini']);
    expect(capturedPrompt).toContain('Local NLP classifier output');
    expect(capturedPrompt).toContain('test-model-v1');
    expect(capturedPrompt).toContain('reply-1');
    expect(result.ai.fallback).toBeUndefined();
    expect(
      result.findings.some(
        (finding) => finding.label === 'ai_suggestion' && finding.source === 'local_nlp',
      ),
    ).toBe(true);
  });

  it('falls back to local NLP and rules when Gemini fails after local classification', async () => {
    const callOrder: string[] = [];
    const classifierClient: ClassifierHttpClient = {
      async get() {
        return { status: 200, body: { status: 'available', model_version: 'fallback-model-v1' } };
      },
      async post() {
        callOrder.push('local_nlp');
        return {
          status: 200,
          body: {
            labels: [{ label: 'web_project', score: 0.91 }],
            abstained: false,
            model_version: 'fallback-model-v1',
            language: 'en',
            signals: {},
          },
        };
      },
    };
    const failingGemini: GeminiClient = {
      async generateJson() {
        callOrder.push('gemini');
        throw Object.assign(new Error('bad request'), { status: 400 });
      },
    };
    const localLlm = new LocalLLMAdapter({
      enabled: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: '',
      timeoutMs: 1000,
      maxOutputTokens: 128,
      concurrency: 1,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
    });
    const gemini = new GeminiAdapter({
      apiKey: 'test-key',
      model: 'gemini-test',
      enabled: true,
      timeoutMs: 1000,
      maxOutputTokens: 256,
      concurrency: 1,
      dailyCap: 100,
      cacheEnabled: false,
      cacheTtlSec: 60,
      cacheMax: 10,
      client: failingGemini,
    });
    const classifier = new ClassifierClient({
      serviceUrl: 'http://127.0.0.1:8090',
      enabled: true,
      timeoutMs: 1000,
      concurrency: 1,
      required: false,
      client: classifierClient,
    });

    const result = await analyze({ config, localLlm, gemini, classifier }, state);

    expect(callOrder).toEqual(['local_nlp', 'gemini']);
    expect(result.ai.providers.find((provider) => provider.provider === 'gemini')).toMatchObject({
      state: 'degraded',
      reason: 'provider-error-400',
    });
    expect(result.ai.mode).toBe('local_nlp_and_rules');
    expect(result.ai.fallback).toEqual({
      used: true,
      provider: 'local_nlp_and_rules',
      reason: 'provider-error-400',
    });
    expect(result.ai.localModel?.modelVersion).toBe('fallback-model-v1');
  });
});
