import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { State } from '../types.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { resolveDomain, packs } from '../domains/index.js';
import { followUpFor } from '../engine/questions.js';
import { analyze } from '../engine/pipeline.js';
import type { AnalyzeDeps } from './analyze.js';

export const ReplyBodySchema = z
  .object({
    state: StateSchema,
    questionId: z.string().min(1).max(128),
    reply: z.string().min(1).max(1500),
  })
  .strict();

export interface RegisterReplyOptions {
  deps: AnalyzeDeps;
}

function resolveQuestionKey(domain: 'website' | 'video', questionId: string): string | null {
  const pack = packs[domain];
  for (const item of pack.checklist) {
    if (
      questionId === item.key ||
      questionId === `q-${item.key}` ||
      questionId === `q-${item.key}-fu`
    ) {
      return item.key;
    }
  }
  return null;
}

export async function registerReplyRoutes(
  app: FastifyInstance,
  config: AppConfig,
  options: RegisterReplyOptions,
): Promise<void> {
  app.post(
    '/api/reply',
    { config: { rateLimit: { max: config.AI_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const requestId = req.id;
      const parsed = ReplyBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send(envelope('invalid_input', 'Invalid reply body', requestId));
      }

      const body = parsed.data;
      if (body.state.original.length > config.MAX_INPUT_CHARS) {
        return reply
          .code(413)
          .send(envelope('too_large', 'Original text exceeds limit', requestId));
      }
      if (body.state.replies.some((entry) => entry.text.length > config.MAX_REPLY_CHARS)) {
        return reply.code(413).send(envelope('too_large', 'Stored reply exceeds limit', requestId));
      }
      if (body.reply.length > config.MAX_REPLY_CHARS) {
        return reply.code(413).send(envelope('too_large', 'Reply exceeds limit', requestId));
      }

      const domain = body.state.domain ?? resolveDomain(body.state.original, 'auto');
      const questionKey = resolveQuestionKey(domain, body.questionId);
      if (!questionKey) {
        return reply
          .code(400)
          .send(envelope('invalid_input', 'Question ID does not belong to this brief', requestId));
      }

      const replyId = `r-${randomUUID()}`;
      const state: State = {
        ...body.state,
        replies: [
          ...body.state.replies,
          { id: replyId, questionId: body.questionId, text: body.reply },
        ].slice(-20),
        // Keep the actual question ID so the first answer and the one allowed
        // follow-up can be distinguished. Checklist logic understands both
        // legacy key values and the public q-<key> identifiers.
        asked: body.state.asked.includes(body.questionId)
          ? body.state.asked
          : [...body.state.asked, body.questionId].slice(-100),
      };

      try {
        const result = await analyze({ config, ...options.deps }, state, { domain });

        const entry = result.checklist.find((item) => item.key === questionKey);
        const isFollowUp = body.questionId === `q-${questionKey}-fu`;
        const hasUnclearEvidence = result.findings.some(
          (finding) => finding.item === questionKey && finding.label === 'unclear',
        );
        const hasConfirmedEvidence = result.findings.some(
          (finding) => finding.item === questionKey && finding.label === 'confirmed',
        );
        const followUp =
          !isFollowUp && entry && hasUnclearEvidence && !hasConfirmedEvidence
            ? followUpFor(result.state.domain === 'video' ? packs.video : packs.website, {
                ...entry,
                status: 'unclear',
              })
            : null;

        return reply.code(200).send({ ...result, followUp });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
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
        req.log.error({ reason: 'reply-analysis-failed' }, 'reply analysis failed');
        return reply.code(500).send(envelope('internal', 'Reply analysis failed', requestId));
      }
    },
  );
}
