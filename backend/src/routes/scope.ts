import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { StateSchema } from '../types.js';
import { envelope } from '../errors.js';
import { applyScopeOps, initialScope, type ScopeOp } from '../engine/scope.js';
import { recomputeFromState } from '../engine/merge.js';

export const ScopeOpSchema = z.union([
  z
    .object({
      type: z.literal('add'),
      title: z.string().trim().min(1).max(120),
      level: z.enum(['required', 'optional']).optional(),
    })
    .strict(),
  z.object({ type: z.literal('remove'), id: z.string().min(1) }).strict(),
  z
    .object({
      type: z.literal('rename'),
      id: z.string().min(1),
      title: z.string().trim().min(1).max(120),
    })
    .strict(),
  z
    .object({
      type: z.literal('setLevel'),
      id: z.string().min(1),
      level: z.enum(['required', 'optional']),
    })
    .strict(),
  z
    .object({
      type: z.literal('setPhase'),
      id: z.string().min(1),
      phase: z.union([z.literal(1), z.literal(2)]),
    })
    .strict(),
  z
    .object({
      type: z.literal('setAcceptance'),
      id: z.string().min(1),
      acceptance: z.string().min(1).max(1000),
    })
    .strict(),
]);

export const ScopeBodySchema = z
  .object({
    state: StateSchema,
    ops: z.array(ScopeOpSchema).max(50).default([]),
  })
  .strict();

export async function registerScopeRoutes(app: FastifyInstance, _config: AppConfig): Promise<void> {
  app.post('/api/scope', async (req, reply) => {
    const requestId = req.id;
    const parsed = ScopeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send(envelope('invalid_input', 'Invalid scope body', requestId));
    }
    const { state, ops } = parsed.data;
    const replyTexts = state.replies.map((entry) => ({ id: entry.id, text: entry.text }));
    const trustedFindings = recomputeFromState(state.findings, state.original, replyTexts);
    const base = state.scope ?? initialScope(trustedFindings, state.original);
    const result = applyScopeOps(base, ops as ScopeOp[]);

    return reply.code(200).send({
      state: { ...state, scope: result.items },
      items: result.items,
      phase1: result.phase1,
      phase2: result.phase2,
      diff: result.diff,
      notes: result.notes,
      meta: { requestId, latencyMs: 0, rejected: 0, reasons: [] },
    });
  });
}
