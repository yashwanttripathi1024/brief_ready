import { z } from 'zod';

/** Wire schema for the local Python classifier service. */
export const ClassifierLabelSchema = z.object({
  label: z.string().min(1),
  score: z.number().min(0).max(1),
});

export const ClassifierPredictionSchema = z.object({
  labels: z.array(ClassifierLabelSchema),
  abstained: z.boolean(),
  model_version: z.string().nullable(),
  language: z.string().nullable(),
  signals: z.record(z.string(), z.unknown()).optional(),
});

export const ClassifierHealthSchema = z.object({
  status: z.enum(['available', 'not_configured', 'unavailable']),
  model_version: z.string().nullable().optional(),
});

export const ClassifierClassifyRequestSchema = z.object({
  text: z.string().min(1).max(4000),
});

export type ClassifierLabel = z.infer<typeof ClassifierLabelSchema>;
export type ClassifierPrediction = z.infer<typeof ClassifierPredictionSchema>;
export type ClassifierHealth = z.infer<typeof ClassifierHealthSchema>;
