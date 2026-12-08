import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { buildBrief, clientMessage } from '../engine/brief.js';
import { initialScope } from '../engine/scope.js';
import { recomputeFromState } from '../engine/merge.js';
import { computeChecklist } from '../engine/checklist.js';
import { packs } from '../domains/index.js';

export const BriefBodySchema = z
  .object({
    state: StateSchema,
    format: z.enum(['json', 'markdown', 'text']).default('markdown'),
    includeClientMessage: z.boolean().default(false),
  })
  .strict();

export async function registerBriefRoutes(app: FastifyInstance, _config: AppConfig): Promise<void> {
  app.post('/api/brief', async (req, reply) => {
    const requestId = req.id;
    const parsed = BriefBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send(envelope('invalid_input', 'Invalid brief body', requestId));
    }
    const { state, format, includeClientMessage } = parsed.data;
    const pack = packs[state.domain];
    const replyTexts = state.replies.map((entry) => ({ id: entry.id, text: entry.text }));
    const trustedFindings = recomputeFromState(state.findings, state.original, replyTexts);
    const scope = state.scope ?? initialScope(trustedFindings, state.original);
    const checklist = computeChecklist(pack, trustedFindings, state);
    const summary = `Auto-generated brief for ${state.domain} based on ${trustedFindings.length} validated finding(s).`;
    const out = buildBrief(trustedFindings, scope, checklist, summary, { format });
    const topQs = includeClientMessage
      ? checklist
          .filter((it) => it.status !== 'settled')
          .slice(0, 3)
          .map((it) => ({ item: it.key, text: `Please confirm details for: ${it.label}` }))
      : [];
    return reply.code(200).send({
      brief: out,
      clientMessage: includeClientMessage ? clientMessage(topQs) : undefined,
      meta: { requestId, latencyMs: 0, rejected: 0, reasons: [] },
    });
  });
}
