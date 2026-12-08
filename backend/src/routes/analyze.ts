import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { LocalLLMAdapter } from '../ai/local-llm.js';
import { GeminiAdapter } from '../ai/gemini.js';
import { GroqAdapter } from '../ai/groq.js';
import { ClassifierClient } from '../ml/classifier-client.js';
import { analyze } from '../engine/pipeline.js';
import { envelope } from '../errors.js';
import { FindingSchema, ScopeItemSchema, ReplySchema } from '../types.js';

export const AnalyzeBodySchema = z
  .object({
    v: z.literal(1),
    domain: z.enum(['website', 'video']).optional(),
    original: z.string().min(1),
    replies: z.array(ReplySchema).max(20).default([]),
    findings: z.array(FindingSchema).max(200).default([]),
    // Accepted for round-trip compatibility; checklist items are recomputed server-side.
    items: z.array(z.unknown()).max(60).optional(),
    asked: z.array(z.string().min(1).max(128)).max(100).default([]),
    scope: z.array(ScopeItemSchema).max(100).optional(),
  })
  .strict();

export interface AnalyzeDeps {
  localLlm: LocalLLMAdapter;
  gemini: GeminiAdapter;
  groq?: GroqAdapter;
  classifier: ClassifierClient;
}

export interface RegisterAnalyzeOptions {
  deps: AnalyzeDeps;
}

export async function registerAnalyzeRoutes(
  app: FastifyInstance,
  config: AppConfig,
  options: RegisterAnalyzeOptions,
): Promise<void> {
  const { deps } = options;

  app.post(
    '/api/analyze',
    { config: { rateLimit: { max: config.AI_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const requestId = req.id;
      const parsed = AnalyzeBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send(envelope('invalid_input', 'Invalid analyze body', requestId));
      }
      const body = parsed.data;
      if (body.original.length > config.MAX_INPUT_CHARS) {
        return reply
          .code(413)
          .send(envelope('too_large', 'Original text exceeds limit', requestId));
      }
      for (const r of body.replies) {
        if (r.text.length > config.MAX_REPLY_CHARS) {
          return reply.code(413).send(envelope('too_large', 'Reply exceeds limit', requestId));
        }
      }
      try {
        const state = {
          v: 1 as const,
          domain: body.domain ?? 'website',
          original: body.original,
          replies: body.replies,
          findings: body.findings,
          items: [],
          asked: body.asked,
          ...(body.scope ? { scope: body.scope } : {}),
        };
        const result = await analyze({ config, ...deps }, state, {
          domain: body.domain ? body.domain : 'auto',
        });
        return reply.code(200).send(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
        if (message === 'original-empty') {
          return reply.code(400).send(envelope('invalid_input', 'Original is empty', requestId));
        }
        if (message === 'original-too-large') {
          return reply
            .code(413)
            .send(envelope('too_large', 'Original text exceeds limit', requestId));
        }
        if (message === 'local-nlp-required-unavailable') {
          return reply
            .code(503)
            .send(
              envelope(
                'provider_unavailable',
                'Required local NLP service is unavailable',
                requestId,
              ),
            );
        }
        req.log.error({ reason: 'analysis-failed' }, 'analyze failed');
        return reply.code(500).send(envelope('internal', 'Analysis failed', requestId));
      }
    },
  );
}
