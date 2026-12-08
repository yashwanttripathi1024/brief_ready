import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { ClassifierClient } from '../ml/classifier-client.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  classifier: ClassifierClient,
): Promise<void> {
  // Liveness must stay independent of optional AI providers.
  app.get('/health', async () => {
    return { status: 'ok', uptimeSec: Math.floor(process.uptime()) };
  });

  // Readiness verifies the required local model service. Gemini is optional
  // because the API has a deterministic/local fallback path.
  app.get('/ready', async (_req, reply) => {
    if (!config.ML_NLP_REQUIRED) return reply.code(200).send({ ready: true });
    if (!config.ML_NLP_ENABLED) {
      return reply.code(503).send({ ready: false, checks: { local_nlp: 'disabled' } });
    }
    const health = await classifier.probe(true);
    if (health.status !== 'available') {
      return reply.code(503).send({ ready: false, checks: { local_nlp: health.status } });
    }
    return reply.code(200).send({
      ready: true,
      checks: { local_nlp: 'available', model_version: health.model_version ?? null },
    });
  });
}
