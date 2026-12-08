import { z } from 'zod';

// ---- Labels and core enums ----

export const LabelSchema = z.enum(['confirmed', 'unclear', 'missing', 'ai_suggestion']);
export type Label = z.infer<typeof LabelSchema>;

export const SourceSchema = z.enum(['rule', 'local_nlp', 'local_llm', 'gemini', 'groq', 'human']);
export type Source = z.infer<typeof SourceSchema>;

export const ItemStatusSchema = z.enum(['settled', 'unclear', 'missing', 'deferred']);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

export const ScopeLevelSchema = z.enum(['required', 'optional']);
export type ScopeLevel = z.infer<typeof ScopeLevelSchema>;

export const ScopePhaseSchema = z.union([z.literal(1), z.literal(2)]);
export type ScopePhase = z.infer<typeof ScopePhaseSchema>;

export const ScopeOriginSchema = z.enum(['confirmed', 'human']);
export type ScopeOrigin = z.infer<typeof ScopeOriginSchema>;

// ---- Quote ----

export const QuoteSchema = z.object({
  text: z.string().min(1).max(200),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  from: z.enum(['original', 'reply']),
  replyId: z.string().optional(),
});
export type Quote = z.infer<typeof QuoteSchema>;

// ---- Finding ----

export const FindingSchema = z.object({
  id: z.string().min(1),
  item: z.string().min(1),
  label: LabelSchema,
  summary: z.string().max(160),
  quotes: z.array(QuoteSchema).default([]),
  source: SourceSchema,
  risk: z.enum(['schedule', 'rework', 'budget', 'style', 'reach']).optional(),
  questionId: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

// ---- Checklist ----

export const ChecklistEntrySchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  status: ItemStatusSchema,
  findingIds: z.array(z.string()).default([]),
  asked: z.boolean().default(false),
});
export type ChecklistEntry = z.infer<typeof ChecklistEntrySchema>;

// ---- Question ----

export const QuestionSchema = z.object({
  id: z.string().min(1),
  item: z.string().min(1),
  text: z.string().min(1),
  choices: z.array(z.string()).optional(),
  impact: z.number().nonnegative(),
  followUp: z.boolean(),
  reason: z.string(),
});
export type Question = z.infer<typeof QuestionSchema>;

// ---- Reply ----

export const ReplySchema = z.object({
  id: z.string().min(1).max(128),
  questionId: z.string().min(1).max(128),
  text: z.string().min(1).max(1500),
});
export type Reply = z.infer<typeof ReplySchema>;

// ---- Scope ----

export const ScopeItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(120),
  level: ScopeLevelSchema,
  phase: ScopePhaseSchema,
  origin: ScopeOriginSchema,
  quoteRef: QuoteSchema.optional(),
  acceptance: z.string().max(1000).optional(),
});
export type ScopeItem = z.infer<typeof ScopeItemSchema>;

// ---- State ----

export const StateSchema = z.object({
  v: z.literal(1),
  domain: z.enum(['website', 'video']),
  original: z.string().min(1).max(4000),
  replies: z.array(ReplySchema).max(20).default([]),
  findings: z.array(FindingSchema).max(200).default([]),
  items: z.array(ChecklistEntrySchema).max(60).default([]),
  asked: z.array(z.string().min(1).max(128)).max(100).default([]),
  scope: z.array(ScopeItemSchema).max(100).optional(),
});
export type State = z.infer<typeof StateSchema>;

// ---- Readiness ----

export const ReadinessSchema = z.object({
  settled: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  openHighImpact: z.number().int().nonnegative(),
});
export type Readiness = z.infer<typeof ReadinessSchema>;

// ---- Provider status ----

export const ProviderStateSchema = z.enum([
  'available',
  'degraded',
  'unavailable',
  'disabled',
  'not_configured',
]);
export type ProviderState = z.infer<typeof ProviderStateSchema>;

export const ProviderStatusSchema = z.object({
  provider: z.enum(['local_llm', 'gemini', 'groq', 'local_nlp', 'rule']),
  state: ProviderStateSchema,
  reason: z.string().optional(),
});
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;

// ---- AI strategy ----

export const AIStrategySchema = z.enum([
  'dual',
  'local_primary_gemini_fallback',
  'local_only',
  'gemini_only',
  'local_nlp_gemini',
  'local_nlp_groq_gemini',
  'local_nlp_only',
]);
export type AIStrategy = z.infer<typeof AIStrategySchema>;

// ---- Analysis response ----

export const AnalysisResponseSchema = z.object({
  state: StateSchema,
  checklist: z.array(ChecklistEntrySchema),
  findings: z.array(FindingSchema),
  topQuestions: z.array(QuestionSchema),
  questions: z.array(QuestionSchema),
  readiness: ReadinessSchema,
  ai: z.object({
    strategy: AIStrategySchema,
    providers: z.array(ProviderStatusSchema),
    mode: z.enum([
      'dual_ai',
      'local_llm_only',
      'gemini_only',
      'hybrid_local_nlp_gemini',
      'hybrid_local_nlp_groq',
      'groq_only',
      'local_nlp_and_rules',
      'rules_only',
      'partial',
    ]),
    fallback: z
      .object({
        used: z.boolean(),
        provider: z.enum(['local_nlp_and_rules', 'rules_only']),
        reason: z.string().optional(),
      })
      .optional(),
    localModel: z
      .object({
        modelVersion: z.string().nullable(),
        abstained: z.boolean(),
        language: z.string().nullable(),
        labels: z.array(z.object({ label: z.string(), score: z.number().min(0).max(1) })),
        signals: z.record(z.string(), z.unknown()),
      })
      .optional(),
  }),
  meta: z.object({
    requestId: z.string(),
    latencyMs: z.number().nonnegative(),
    rejected: z.number().int().nonnegative().default(0),
    reasons: z.array(z.string()).default([]),
  }),
});
export type AnalysisResponse = z.infer<typeof AnalysisResponseSchema>;
