import { describe, expect, it, vi } from 'vitest';
import { GroqAdapter } from '../src/ai/groq.js';
import type { GeminiClient } from '../src/ai/gemini.js';

function config(client: GeminiClient) {
  return {
    apiKey: 'test-key-not-a-real-secret',
    model: 'openai/gpt-oss-120b',
    enabled: true,
    timeoutMs: 1000,
    maxOutputTokens: 800,
    concurrency: 1,
    dailyCap: 5,
    cacheEnabled: false,
    cacheTtlSec: 60,
    cacheMax: 10,
    client,
  };
}

describe('GroqAdapter', () => {
  it('reuses validated analysis conversion and marks findings as groq', async () => {
    const client: GeminiClient = {
      generateJson: vi.fn().mockResolvedValue(
        JSON.stringify({
          findings: [
            {
              item: 'security_privacy',
              label: 'ai_suggestion',
              summary: 'Possible account privacy requirement.',
              quotes: [],
            },
          ],
        }),
      ),
    };
    const adapter = new GroqAdapter(config(client));
    const result = await adapter.analyze('Protect student account information.', 'Website', [
      'security_privacy',
    ]);

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.source).toBe('groq');
    expect(result.findings[0]?.id).toContain('groq-');
    expect(result.rejected).toBe(0);
  });

  it('cooldowns after a 429 response instead of repeatedly calling the provider', async () => {
    const generateJson = vi.fn().mockRejectedValue(
      Object.assign(new Error('rate limited'), {
        status: 429,
        retryAfterMs: 60_000,
      }),
    );
    const client: GeminiClient = { generateJson };
    let now = 1_000;
    const adapter = new GroqAdapter({ ...config(client), now: () => now });

    const first = await adapter.analyze('First request.', 'Website', ['features']);
    const second = await adapter.analyze('Second request.', 'Website', ['features']);

    expect(first.reasons['provider-quota-exhausted']).toBe(1);
    expect(second.reasons['provider-quota-exhausted']).toBe(1);
    expect(generateJson).toHaveBeenCalledTimes(1);
    now += 61_000;
  });
});
