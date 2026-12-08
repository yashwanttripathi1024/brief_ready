import { z } from 'zod';

function integerEnv(defaultValue: number, min: number, max: number) {
  return z
    .string()
    .default(String(defaultValue))
    .transform((raw, ctx) => {
      const value = raw.trim();
      if (!/^\d+$/.test(value)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be a whole number' });
        return z.NEVER;
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `must be between ${min} and ${max}`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

function booleanEnv(defaultValue: boolean) {
  return z
    .string()
    .default(defaultValue ? 'true' : 'false')
    .transform((value) => value.toLowerCase())
    .pipe(z.enum(['true', 'false']))
    .transform((value) => value === 'true');
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: integerEnv(8080, 1, 65535),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGIN: z.string().default(''),
    // Only enable this behind a reverse proxy whose forwarded headers are trusted.
    TRUST_PROXY: booleanEnv(false),

    GEMINI_API_KEY: z
      .string()
      .default('')
      .transform((value) => value.trim()),
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.8-flash'),
    GEMINI_ENABLED: booleanEnv(true),

    // Optional to keep existing typed test fixtures backwards-compatible.
    GROQ_API_KEY: z.string().optional(),
    GROQ_MODEL: z.string().trim().min(1).optional(),
    GROQ_ENABLED: booleanEnv(true).optional(),
    GROQ_TIMEOUT_MS: integerEnv(60000, 500, 120000).optional(),
    GROQ_DAILY_CAP: integerEnv(100, 0, 1000000).optional(),

    AI_ENABLED: booleanEnv(true),
    AI_STRATEGY: z
      .enum([
        'dual',
        'local_primary_gemini_fallback',
        'local_only',
        'gemini_only',
        'local_nlp_gemini',
        'local_nlp_groq_gemini',
        'local_nlp_only',
      ])
      .default('local_nlp_gemini'),
    AI_TIMEOUT_MS: integerEnv(12000, 500, 120000),
    AI_MAX_OUTPUT_TOKENS: integerEnv(1200, 64, 8192),
    AI_DAILY_CAP: integerEnv(500, 0, 1000000),
    AI_CONCURRENCY: integerEnv(4, 1, 64),

    LOCAL_LLM_ENABLED: booleanEnv(false),
    LOCAL_LLM_PROVIDER: z.string().trim().min(1).default('ollama'),
    LOCAL_LLM_BASE_URL: z.string().url().default('http://127.0.0.1:11434'),
    LOCAL_LLM_MODEL: z.string().default(''),
    LOCAL_LLM_API_KEY: z.string().default(''),
    LOCAL_LLM_TIMEOUT_MS: integerEnv(60000, 500, 300000),
    LOCAL_LLM_MAX_OUTPUT_TOKENS: integerEnv(1200, 64, 8192),
    LOCAL_LLM_CONCURRENCY: integerEnv(1, 1, 64),

    ML_NLP_ENABLED: booleanEnv(true),
    ML_NLP_SERVICE_URL: z.string().url().default('http://127.0.0.1:8090'),
    ML_NLP_TIMEOUT_MS: integerEnv(1500, 100, 30000),
    ML_NLP_REQUIRED: booleanEnv(false),

    MAX_INPUT_CHARS: integerEnv(4000, 1, 50000),
    MAX_REPLY_CHARS: integerEnv(1500, 1, 10000),
    RATE_LIMIT_PER_MIN: integerEnv(60, 1, 100000),
    AI_RATE_LIMIT_PER_MIN: integerEnv(12, 1, 10000),

    CACHE_ENABLED: booleanEnv(true),
    CACHE_TTL_SEC: integerEnv(600, 1, 86400),
    CACHE_MAX: integerEnv(100, 1, 10000),
  })
  .superRefine((config, ctx) => {
    if (config.ML_NLP_REQUIRED && !config.ML_NLP_ENABLED) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ML_NLP_REQUIRED'],
        message: 'cannot be true while ML_NLP_ENABLED is false',
      });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | null = null;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cached) return cached;
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid configuration: ${issues}`);
  }
  cached = result.data;
  return cached;
}

export function resetConfigCacheForTests(): void {
  cached = null;
}
