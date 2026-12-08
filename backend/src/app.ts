import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { AppConfig } from './config.js';
import { newRequestId, sanitizeText, createLogger } from './logger.js';
import { envelope } from './errors.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerAnalyzeRoutes } from './routes/analyze.js';
import { registerReplyRoutes } from './routes/reply.js';
import { registerFindingsRoutes } from './routes/findings.js';
import { registerScopeRoutes } from './routes/scope.js';
import { registerBriefRoutes } from './routes/brief.js';
import { registerSamplesRoutes } from './routes/samples.js';
import { registerDiffRoutes } from './routes/diff.js';
import { registerClientMessageRoutes } from './routes/client-message.js';
import { LocalLLMAdapter } from './ai/local-llm.js';
import { GeminiAdapter } from './ai/gemini.js';
import { GroqAdapter } from './ai/groq.js';
import { ClassifierClient } from './ml/classifier-client.js';
import { z } from 'zod';

export interface BuildAppDeps {
  config: AppConfig;
  logger?: ReturnType<typeof createLogger>;
  /** Optional injection for tests. */
  adapters?: {
    localLlm?: LocalLLMAdapter;
    gemini?: GeminiAdapter;
    groq?: GroqAdapter;
    classifier?: ClassifierClient;
  };
}

export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const logger: FastifyBaseLogger = deps.logger ?? createLogger(config.LOG_LEVEL);

  const appOptions: FastifyServerOptions = {
    loggerInstance: logger,
    bodyLimit: 160 * 1024,
    disableRequestLogging: false,
    trustProxy: config.TRUST_PROXY,
    genReqId: () => newRequestId(),
    requestIdHeader: 'x-request-id',
  };

  const app: FastifyInstance = Fastify(appOptions);

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });

  const origins = config.CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  await app.register(cors, {
    origin: origins.length === 0 ? false : origins,
    credentials: false,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  await app.register(rateLimit, {
    max: config.RATE_LIMIT_PER_MIN,
    timeWindow: '1 minute',
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: (req) => {
      const requestId = req.id ?? newRequestId();
      return envelope('rate_limited', 'Too many requests', requestId);
    },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'BriefReady API',
        description: 'Turns vague client messages into agreed project briefs.',
        version: '1.0.0',
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {},
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list' },
  });

  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      const ct = (req.headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase();
      if (ct !== 'application/json') {
        const requestId = req.id ?? newRequestId();
        return reply
          .code(415)
          .send(envelope('invalid_input', 'Content-Type must be application/json', requestId));
      }
    }
  });

  app.addHook('preValidation', async (req) => {
    if (req.body && typeof req.body === 'object') {
      const body = req.body as Record<string, unknown>;
      for (const key of ['original', 'text', 'reply']) {
        if (typeof body[key] === 'string') {
          body[key] = sanitizeText(body[key] as string, config.MAX_INPUT_CHARS + 256);
        }
      }
      if (Array.isArray(body.replies)) {
        for (const r of body.replies as Array<Record<string, unknown>>) {
          if (typeof r.text === 'string') {
            r.text = sanitizeText(r.text, config.MAX_REPLY_CHARS + 256);
          }
        }
      }
    }
  });

  app.setErrorHandler((err, req, reply) => {
    const requestId = req.id ?? newRequestId();

    if (err instanceof z.ZodError) {
      return reply.code(400).send(envelope('invalid_input', 'Invalid request payload', requestId));
    }

    // Fastify 5 types the handler error as unknown. Narrow optional
    // Fastify properties before reading them; never trust arbitrary values.
    const errorInfo =
      typeof err === 'object' && err !== null
        ? (err as { code?: unknown; statusCode?: unknown })
        : {};

    const errorCode = typeof errorInfo.code === 'string' ? errorInfo.code : undefined;
    const statusCode = typeof errorInfo.statusCode === 'number' ? errorInfo.statusCode : undefined;

    if (errorCode === 'FST_ERR_CTP_BODY_TOO_LARGE' || statusCode === 413) {
      return reply.code(413).send(envelope('too_large', 'Request body exceeds limit', requestId));
    }

    if (statusCode === 415) {
      return reply.code(415).send(envelope('invalid_input', 'Unsupported content type', requestId));
    }

    // Never serialize arbitrary exception messages: they can contain user data.
    logger.error(
      { requestId, route: req.routeOptions.url, statusCode: statusCode ?? 500 },
      'request failed',
    );

    return reply.code(500).send(envelope('internal', 'Internal server error', requestId));
  });

  app.setNotFoundHandler((req, reply) => {
    const requestId = req.id ?? newRequestId();
    return reply.code(404).send(envelope('invalid_input', 'Not found', requestId));
  });

  // Construct AI adapters (or use injected ones for tests).
  const localLlm =
    deps.adapters?.localLlm ??
    new LocalLLMAdapter({
      enabled: config.LOCAL_LLM_ENABLED,
      baseUrl: config.LOCAL_LLM_BASE_URL,
      model: config.LOCAL_LLM_MODEL,
      apiKey: config.LOCAL_LLM_API_KEY || undefined,
      timeoutMs: config.LOCAL_LLM_TIMEOUT_MS,
      maxOutputTokens: config.LOCAL_LLM_MAX_OUTPUT_TOKENS,
      concurrency: config.LOCAL_LLM_CONCURRENCY,
      cacheEnabled: config.CACHE_ENABLED,
      cacheTtlSec: config.CACHE_TTL_SEC,
      cacheMax: config.CACHE_MAX,
    });
  const gemini =
    deps.adapters?.gemini ??
    new GeminiAdapter({
      apiKey: config.GEMINI_API_KEY,
      model: config.GEMINI_MODEL,
      enabled: config.GEMINI_ENABLED,
      timeoutMs: config.AI_TIMEOUT_MS,
      maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
      concurrency: config.AI_CONCURRENCY,
      dailyCap: config.AI_DAILY_CAP,
      cacheEnabled: config.CACHE_ENABLED,
      cacheTtlSec: config.CACHE_TTL_SEC,
      cacheMax: config.CACHE_MAX,
    });
  const groq =
    deps.adapters?.groq ??
    new GroqAdapter({
      apiKey: config.GROQ_API_KEY ?? '',
      model: config.GROQ_MODEL ?? 'openai/gpt-oss-120b',
      enabled: config.GROQ_ENABLED ?? true,
      timeoutMs: config.GROQ_TIMEOUT_MS ?? 60000,
      maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
      concurrency: config.AI_CONCURRENCY,
      dailyCap: config.GROQ_DAILY_CAP ?? 100,
      cacheEnabled: config.CACHE_ENABLED,
      cacheTtlSec: config.CACHE_TTL_SEC,
      cacheMax: config.CACHE_MAX,
    });
  const classifier =
    deps.adapters?.classifier ??
    new ClassifierClient({
      serviceUrl: config.ML_NLP_SERVICE_URL,
      enabled: config.ML_NLP_ENABLED,
      timeoutMs: config.ML_NLP_TIMEOUT_MS,
      concurrency: 2,
      required: config.ML_NLP_REQUIRED,
    });

  await registerHealthRoutes(app, config, classifier);
  await registerMetaRoutes(app, config, classifier);
  await registerSamplesRoutes(app, config);
  await registerAnalyzeRoutes(app, config, { deps: { localLlm, gemini, groq, classifier } });
  await registerReplyRoutes(app, config, { deps: { localLlm, gemini, groq, classifier } });
  await registerFindingsRoutes(app, config);
  await registerScopeRoutes(app, config);
  await registerBriefRoutes(app, config);
  await registerDiffRoutes(app, config);
  await registerClientMessageRoutes(app, config);

  return app;
}
