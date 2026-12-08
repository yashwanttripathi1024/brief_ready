import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { recomputeFromState } from '../engine/merge.js';

export const FindingsEditBodySchema = z
  .object({
    state: StateSchema,
    edits: z
      .array(
        z
          .object({
            id: z.string().min(1),
            label: z.enum(['confirmed', 'unclear', 'missing', 'ai_suggestion']).optional(),
            summary: z.string().max(160).optional(),
            remove: z.boolean().optional(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export async function registerFindingsRoutes(
  app: FastifyInstance,
  _config: AppConfig,
): Promise<void> {
  app.post('/api/findings/edit', async (req, reply) => {
    const requestId = req.id;
    const parsed = FindingsEditBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(envelope('invalid_input', 'Invalid findings edit body', requestId));
    }
    const { state, edits } = parsed.data;
    const next = state.findings.slice();
    for (const edit of edits) {
      const idx = next.findIndex((f) => f.id === edit.id);
      if (idx === -1) continue;
      const cur = next[idx];
      if (!cur) continue;
      if (edit.remove) {
        next.splice(idx, 1);
        continue;
      }
      next[idx] = {
        ...cur,
        label: edit.label ?? cur.label,
        summary: edit.summary ?? cur.summary,
        // Human edits keep their source.
        source: 'human',
      };
    }
    const replyTexts = state.replies.map((r) => ({ id: r.id, text: r.text }));
    const trusted = recomputeFromState(next, state.original, replyTexts);

    return reply.code(200).send({
      state: { ...state, findings: trusted },
      findings: trusted,
      meta: { requestId, latencyMs: 0, rejected: 0, reasons: [] },
    });
  });
}
