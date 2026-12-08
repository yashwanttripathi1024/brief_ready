import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { ProviderStatus } from '../types.js';
import type { ClassifierClient } from '../ml/classifier-client.js';

export async function registerMetaRoutes(
  app: FastifyInstance,
  config: AppConfig,
  classifier: ClassifierClient,
): Promise<void> {
  app.get('/api/meta', async () => {
    const classifierHealth = config.ML_NLP_ENABLED
      ? await classifier.probe()
      : { status: 'unavailable' as const };
    const providers: ProviderStatus[] = [
      {
        provider: 'local_llm',
        state: !config.LOCAL_LLM_ENABLED
          ? 'disabled'
          : !config.LOCAL_LLM_MODEL
            ? 'not_configured'
            : 'degraded',
        reason: !config.LOCAL_LLM_ENABLED
          ? 'disabled'
          : !config.LOCAL_LLM_MODEL
            ? 'no model configured'
            : 'configured; reachability is verified during analysis',
      },
      {
        provider: 'gemini',
        state: !config.GEMINI_ENABLED
          ? 'disabled'
          : !config.GEMINI_API_KEY
            ? 'not_configured'
            : 'degraded',
        reason: !config.GEMINI_ENABLED
          ? 'disabled'
          : !config.GEMINI_API_KEY
            ? 'no api key'
            : 'credentials configured; connectivity is verified during analysis',
      },
      {
        provider: 'groq',
        state: !(config.GROQ_ENABLED ?? true)
          ? 'disabled'
          : !(config.GROQ_API_KEY ?? '')
            ? 'not_configured'
            : 'degraded',
        reason: !(config.GROQ_ENABLED ?? true)
          ? 'disabled'
          : !(config.GROQ_API_KEY ?? '')
            ? 'no api key'
            : 'credentials configured; connectivity is verified during analysis',
      },
      {
        provider: 'local_nlp',
        state: !config.ML_NLP_ENABLED
          ? 'disabled'
          : classifierHealth.status === 'available'
            ? 'available'
            : classifierHealth.status === 'not_configured'
              ? 'not_configured'
              : 'unavailable',
        reason: !config.ML_NLP_ENABLED ? 'disabled' : classifierHealth.status,
      },
      {
        provider: 'rule',
        state: 'available',
      },
    ];

    return {
      name: 'briefready',
      version: '1.0.0',
      strategy: config.AI_STRATEGY,
      limits: {
        maxInputChars: config.MAX_INPUT_CHARS,
        maxReplyChars: config.MAX_REPLY_CHARS,
      },
      providers,
    };
  });
}
