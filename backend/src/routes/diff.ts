import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { diffStates } from '../engine/diff.js';

export const DiffBodySchema = z
  .object({
    before: StateSchema,
    after: StateSchema,
  })
  .strict();

export async function registerDiffRoutes(app: FastifyInstance, _config: AppConfig): Promise<void> {
  app.post('/api/diff', async (req, reply) => {
    const requestId = req.id;
    const parsed = DiffBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send(envelope('invalid_input', 'Invalid diff body', requestId));
    }
    const { before, after } = parsed.data;
    const result = diffStates(before, after);
    return reply.code(200).send({
      diff: result,
      meta: { requestId, latencyMs: 0, rejected: 0, reasons: [] },
    });
  });
}
