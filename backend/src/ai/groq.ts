import type { GeminiClient, GeminiConfig } from './gemini.js';
import { GeminiAdapter } from './gemini.js';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL_SCHEMA = {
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
          summary: { type: 'string', maxLength: 160 },
          quotes: {
            type: 'array',
            maxItems: 30,
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                start: { type: 'integer', minimum: 0 },
                end: { type: 'integer', minimum: 0 },
                from: { type: 'string', enum: ['original', 'reply'] },
                // Strict JSON Schema requires every property. Empty string means
                // an original-text quote; reply quotes must carry the exact reply ID.
                replyId: { type: 'string' },
              },
              required: ['text', 'start', 'end', 'from', 'replyId'],
              additionalProperties: false,
            },
          },
          risk: {
            type: ['string', 'null'],
            enum: ['schedule', 'rework', 'budget', 'style', 'reach', null],
          },
        },
        required: ['item', 'label', 'summary', 'quotes', 'risk'],
        additionalProperties: false,
      },
    },
  },
  required: ['findings'],
  additionalProperties: false,
} as const;

interface GroqError extends Error {
  status?: number;
  retryAfterMs?: number;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function normaliseStrictOutput(content: string): string {
  // The strict schema requires nullable/empty placeholders for optional values.
  // Convert those placeholders to the optional properties accepted by Zod.
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== 'object' || parsed === null || !('findings' in parsed)) return content;
    const findings = (parsed as { findings?: unknown }).findings;
    if (!Array.isArray(findings)) return content;
    for (const finding of findings) {
      if (typeof finding !== 'object' || finding === null) continue;
      const row = finding as Record<string, unknown>;
      if (row.risk === null) delete row.risk;
      if (Array.isArray(row.quotes)) {
        for (const quote of row.quotes) {
          if (typeof quote === 'object' && quote !== null) {
            const q = quote as Record<string, unknown>;
            if (q.from === 'original' && q.replyId === '') delete q.replyId;
          }
        }
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return content;
  }
}

export class GroqHttpClient implements GeminiClient {
  constructor(private readonly apiKey: string) {}

  async generateJson(args: {
    system: string;
    prompt: string;
    model: string;
    maxOutputTokens: number;
    timeoutMs: number;
  }): Promise<string> {
    const system = `${args.system}\n\nSTRICT OUTPUT RULES: Return only the requested JSON object. Every quote must include replyId. Use an empty string for replyId when from is original. For reply quotes, use the exact reply ID supplied in the input. Set risk to null when no risk applies. Never invent quotations or offsets.`;
    const response = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: args.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: args.prompt },
        ],
        max_completion_tokens: args.maxOutputTokens,
        reasoning_effort: 'low',
        include_reasoning: false,
        stream: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'briefready_analysis',
            strict: true,
            schema: GROQ_MODEL_SCHEMA,
          },
        },
      }),
      signal: AbortSignal.timeout(args.timeoutMs),
    });

    const responseText = await response.text();
    if (!response.ok) {
      let detail = responseText.slice(0, 300);
      try {
        const parsed = JSON.parse(responseText) as { error?: { message?: string } };
        if (typeof parsed.error?.message === 'string') detail = parsed.error.message.slice(0, 300);
      } catch {
        // Keep the bounded response text for diagnostics.
      }
      const err = new Error(`Groq API request failed (${response.status}): ${detail}`) as GroqError;
      err.name = 'GroqApiError';
      err.status = response.status;
      err.retryAfterMs = retryAfterMs(response.headers.get('retry-after'));
      throw err;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('groq-invalid-response-json');
    }
    const choices =
      typeof payload === 'object' && payload !== null && 'choices' in payload
        ? (payload as { choices?: unknown }).choices
        : undefined;
    const first = Array.isArray(choices) ? choices[0] : undefined;
    const message =
      typeof first === 'object' && first !== null && 'message' in first
        ? (first as { message?: unknown }).message
        : undefined;
    const content =
      typeof message === 'object' && message !== null && 'content' in message
        ? (message as { content?: unknown }).content
        : undefined;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('groq-empty-response');
    }
    return normaliseStrictOutput(content);
  }
}

export type GroqConfig = Omit<GeminiConfig, 'provider'>;

/** Groq uses the same validated analysis pipeline as Gemini, with its own HTTP client. */
export class GroqAdapter extends GeminiAdapter {
  constructor(config: GroqConfig) {
    super({
      ...config,
      provider: 'groq',
      client: config.client ?? new GroqHttpClient(config.apiKey),
    });
  }
}
