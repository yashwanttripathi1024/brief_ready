import { describe, it, expect } from 'vitest';
import { GeminiAdapter, type GeminiClient } from '../src/ai/gemini.js';
import { BRIEFREADY_SYSTEM_PROMPT, GEMINI_SYSTEM, LOCAL_LLM_SYSTEM } from '../src/ai/prompts.js';
import { recomputeFromState } from '../src/engine/merge.js';

function makeAdapter(responseJson: string) {
  const client: GeminiClient = {
    async generateJson() {
      return responseJson;
    },
  };
  return new GeminiAdapter({
    apiKey: 'test-key',
    model: 'test-model',
    enabled: true,
    timeoutMs: 5000,
    maxOutputTokens: 1024,
    concurrency: 1,
    dailyCap: 100,
    cacheEnabled: false,
    cacheTtlSec: 60,
    cacheMax: 10,
    client,
  });
}

describe('BRIEFREADY_SYSTEM_PROMPT & evidence verification', () => {
  it('shares one provider-neutral system prompt across Groq and Gemini', () => {
    expect(GEMINI_SYSTEM).toBe(BRIEFREADY_SYSTEM_PROMPT);
    expect(LOCAL_LLM_SYSTEM).toBe(BRIEFREADY_SYSTEM_PROMPT);
    expect(BRIEFREADY_SYSTEM_PROMPT).toContain('expert project requirements analyst');
  });

  it('rejects unsupported confirmed claims without matching quote', () => {
    const trusted = recomputeFromState(
      [
        {
          id: 'f-1',
          item: 'budget',
          label: 'confirmed',
          summary: 'Budget is Rs. 50000.',
          quotes: [],
          source: 'gemini',
        },
      ],
      'Need a coffee website.',
      [],
    );
    expect(trusted.every((f) => f.label !== 'confirmed')).toBe(true);
  });

  it('handles incorrect evidence offsets by recomputing or rejecting', async () => {
    const text = 'We need 5 pages for our coffee site.';
    const adapter = makeAdapter(
      JSON.stringify({
        findings: [
          {
            item: 'pages',
            label: 'confirmed',
            summary: 'Requires 5 pages.',
            quotes: [{ text: '5 pages', start: 0, end: 5, from: 'original' }],
          },
        ],
      }),
    );
    const res = await adapter.analyze(text, 'Website', ['pages']);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.quotes[0]?.start).toBe(text.indexOf('5 pages'));
  });

  it('supports client replies with replyId and preserves Hinglish input', async () => {
    const original = 'Website chahiye, abhi nahi baad mein launch karenge.';
    const replyText = 'We need 5 pages and Stripe checkout.';
    const adapter = makeAdapter(
      JSON.stringify({
        findings: [
          {
            item: 'pages',
            label: 'confirmed',
            summary: '5 pages confirmed in reply.',
            quotes: [{ text: '5 pages', start: 8, end: 15, from: 'reply', replyId: 'r-1' }],
          },
        ],
      }),
    );
    const res = await adapter.analyze(original, 'Website', ['pages'], {
      replies: [{ id: 'r-1', text: replyText }],
    });
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.quotes[0]?.from).toBe('reply');
    expect(res.findings[0]?.quotes[0]?.replyId).toBe('r-1');
  });
});
