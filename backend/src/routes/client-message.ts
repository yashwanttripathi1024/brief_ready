import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { clientMessage } from '../engine/brief.js';

export const ClientMessageBodySchema = z
  .object({
    state: StateSchema,
    max: z.number().int().min(1).max(5).default(3),
  })
  .strict();

export async function registerClientMessageRoutes(
  app: FastifyInstance,
  _config: AppConfig,
): Promise<void> {
  app.post('/api/client-message', async (req, reply) => {
    const requestId = req.id;
    const parsed = ClientMessageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(envelope('invalid_input', 'Invalid client message body', requestId));
    }
    const { state, max } = parsed.data;
    const topItems = state.items
      .filter((it) => it.status !== 'settled')
      .slice(0, max)
      .map((it) => ({ item: it.key, text: `Please confirm details for: ${it.label}` }));
    const msg = clientMessage(topItems);
    return reply.code(200).send({
      message: msg,
      meta: { requestId, latencyMs: 0, rejected: 0, reasons: [] },
    });
  });
}
