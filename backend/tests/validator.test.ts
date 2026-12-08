import { describe, expect, it } from 'vitest';
import {
  ensureIdempotent,
  isAcceptableQuote,
  numericGrounding,
  validateFinding,
  validateFindings,
  verifyQuote,
} from '../src/engine/validator.js';
import type { Finding } from '../src/types.js';

function makeFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'f1',
    item: 'pages',
    label: 'confirmed',
    summary: 'Pages are mentioned in the original text.',
    quotes: [{ text: 'pages', start: 0, end: 5, from: 'original' }],
    source: 'rule',
    ...overrides,
  };
}

describe('verifyQuote', () => {
  it('accepts exact substring match with correct offsets', () => {
    expect(verifyQuote('hello world', 'world', 6, 11)).toBe(true);
  });
  it('rejects wrong text', () => {
    expect(verifyQuote('hello world', 'world!', 6, 12)).toBe(false);
  });
  it('rejects out-of-range offsets', () => {
    expect(verifyQuote('hi', 'hi', 0, 10)).toBe(false);
  });
});

describe('isAcceptableQuote', () => {
  it('rejects empty', () => {
    expect(isAcceptableQuote('')).toBe(false);
  });
  it('rejects single character', () => {
    expect(isAcceptableQuote('a')).toBe(false);
  });
  it('accepts meaningful two-character phrase', () => {
    expect(isAcceptableQuote('ok')).toBe(true);
  });
  it('rejects punctuation-only', () => {
    expect(isAcceptableQuote('!!')).toBe(false);
  });
  it('rejects stopword-only', () => {
    expect(isAcceptableQuote('a an')).toBe(false);
  });
  it('rejects more than 200 chars', () => {
    expect(isAcceptableQuote('a'.repeat(201))).toBe(false);
  });
});

describe('numericGrounding', () => {
  it('passes when numbers appear in quote', () => {
    expect(numericGrounding('Budget: 50000', ['50000 mentioned'])).toBe(true);
  });
  it('fails when summary contains number not in quote', () => {
    expect(numericGrounding('Budget: 50000', ['budget mentioned'])).toBe(false);
  });
  it('returns true when summary has no numbers', () => {
    expect(numericGrounding('Need pages soon', ['pages mentioned'])).toBe(true);
  });
});

describe('validateFinding', () => {
  it('keeps a valid confirmed finding', () => {
    const f = makeFinding();
    const out = validateFinding(f, { original: 'pages here', replies: {} });
    expect(out.rejected).toBe(false);
    expect(out.finding.label).toBe('confirmed');
  });

  it('downgrades an AI finding without a quote', () => {
    const f = makeFinding({
      source: 'gemini',
      quotes: [],
      summary: 'There may be features.',
    });
    const out = validateFinding(f, { original: 'unknown', replies: {} });
    expect(out.finding.label).toBe('ai_suggestion');
    expect(out.reasons).toContain('ai-no-evidence-downgraded');
  });

  it('rejects a confirmed finding without a quote (non-AI)', () => {
    const f = makeFinding({ source: 'rule', quotes: [], summary: 'Pages here.' });
    const out = validateFinding(f, { original: 'unknown', replies: {} });
    expect(out.rejected).toBe(true);
    expect(out.reasons).toContain('missing-evidence');
  });

  it('downgrades confirmed with unmatched numbers', () => {
    const f = makeFinding({
      source: 'gemini',
      summary: 'Budget is 50000 dollars.',
      quotes: [{ text: 'budget mentioned', start: 0, end: 17, from: 'original' }],
    });
    const out = validateFinding(f, {
      original: 'budget mentioned',
      replies: {},
    });
    expect(out.finding.label).toBe('ai_suggestion');
  });

  it('rejects quote that is not in source', () => {
    const f = makeFinding({
      quotes: [{ text: 'absent', start: 0, end: 6, from: 'original' }],
    });
    const out = validateFinding(f, { original: 'present here', replies: {} });
    expect(out.rejected || out.finding.label !== 'confirmed').toBe(true);
  });
});

describe('validateFindings', () => {
  it('returns accepted and rejected counts', () => {
    const ok = makeFinding({ id: 'a' });
    const bad = makeFinding({ id: 'b', quotes: [], source: 'rule' });
    const report = validateFindings([ok, bad], { original: 'pages here', replies: {} });
    expect(report.accepted.length).toBe(1);
    expect(report.rejected).toBe(1);
  });
});

describe('ensureIdempotent', () => {
  it('does not throw', () => {
    expect(() => ensureIdempotent()).not.toThrow();
  });
});
