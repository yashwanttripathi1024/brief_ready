import { z } from 'zod';

/**
 * Full JSON Schema shared with the optional local generative adapter.
 * Gemini uses the separate JSON Schema object below with the current
 * @google/genai responseJsonSchema API. Zod remains the authoritative
 * runtime validator after generation.
 */
export const AIAnalysisJsonSchema = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          item: { type: 'string' },
          label: { type: 'string', enum: ['confirmed', 'unclear', 'missing', 'ai_suggestion'] },
          summary: { type: 'string', maxLength: 160 },
          quotes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                start: { type: 'integer', minimum: 0 },
                end: { type: 'integer', minimum: 0 },
                from: { type: 'string', enum: ['original', 'reply'] },
                replyId: { type: 'string' },
              },
              required: ['text', 'start', 'end', 'from'],
              additionalProperties: false,
            },
          },
          risk: { type: 'string', enum: ['schedule', 'rework', 'budget', 'style', 'reach'] },
          metadata: { type: 'object' },
        },
        required: ['item', 'label', 'summary'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string', maxLength: 500 },
  },
  required: ['findings'],
  additionalProperties: false,
} as const;

/**
 * Gemini structured-output schema for @google/genai responseJsonSchema.
 * This API accepts additionalProperties and the supported JSON Schema subset.
 * Free-form metadata is omitted to keep the generated contract deterministic;
 * output is still parsed through AIAnalysisSchema before use.
 */
export const GeminiAIAnalysisJsonSchema = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          item: { type: 'string' },
          label: {
            type: 'string',
            enum: ['confirmed', 'unclear', 'missing', 'ai_suggestion'],
          },
          summary: { type: 'string' },
          quotes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                start: { type: 'integer' },
                end: { type: 'integer' },
                from: { type: 'string', enum: ['original', 'reply'] },
                replyId: { type: 'string' },
              },
              required: ['text', 'start', 'end', 'from'],
              additionalProperties: false,
            },
          },
          risk: {
            type: 'string',
            enum: ['schedule', 'rework', 'budget', 'style', 'reach'],
          },
        },
        required: ['item', 'label', 'summary'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string' },
  },
  required: ['findings'],
  additionalProperties: false,
} as const;

/**
 * AI provider output schema. Both local LLM and Gemini must conform.
 * This is intentionally strict; the validator (V5) drops invalid output
 * without surfacing rejected content.
 */
export const AIFindingSchema = z.object({
  item: z.string().min(1),
  label: z.enum(['confirmed', 'unclear', 'missing', 'ai_suggestion']),
  summary: z.string().min(1).max(160),
  quotes: z
    .array(
      z.object({
        text: z.string().min(1),
        start: z.number().int().nonnegative(),
        end: z.number().int().nonnegative(),
        from: z.enum(['original', 'reply']),
        replyId: z.string().optional(),
      }),
    )
    .default([]),
  risk: z.enum(['schedule', 'rework', 'budget', 'style', 'reach']).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const AIAnalysisSchema = z.object({
  findings: z.array(AIFindingSchema).max(50),
  notes: z.string().max(500).optional(),
});

export type AIFinding = z.infer<typeof AIFindingSchema>;
export type AIAnalysis = z.infer<typeof AIAnalysisSchema>;
