import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  findAllNormalized,
  findNormalized,
  normalize,
  sliceByNormalized,
} from '../src/engine/normalize.js';

describe('normalize', () => {
  it('lowercases ASCII and collapses whitespace', () => {
    const n = normalize('Hello   WORLD\t\nFoo');
    expect(n.normalized).toBe('hello world foo');
  });

  it('converts smart quotes and dashes to ASCII', () => {
    const n = normalize('\u201cHello\u201d \u2014 world');
    expect(n.normalized).toBe('"hello" - world');
  });

  it('NFKC normalizes compatibility characters', () => {
    const n = normalize('\u00bd'); // 1/2 fraction glyph
    expect(n.normalized.length).toBeGreaterThan(0);
    expect(n.normalized.includes('\u00bd')).toBe(false);
  });

  it('produces an indexMap of length normalized.length', () => {
    const text = 'Hello, world!';
    const n = normalize(text);
    expect(n.indexMap.length).toBe(n.normalized.length);
  });

  it('sliceByNormalized returns substring for full range', () => {
    const text = 'Hello world';
    const n = normalize(text);
    const slice = sliceByNormalized(text, n, 0, n.normalized.length);
    expect(slice).not.toBeNull();
    expect(slice!.text).toBe('Hello world');
    expect(slice!.start).toBe(0);
    expect(slice!.end).toBe(text.length);
  });

  it('sliceByNormalized returns null for out-of-range', () => {
    const n = normalize('abc');
    expect(sliceByNormalized('abc', n, 0, 99)).toBeNull();
    expect(sliceByNormalized('abc', n, 5, 6)).toBeNull();
  });

  it('findNormalized locates an exact substring', () => {
    const text = 'Hello world hello';
    const n = normalize(text);
    const slice = findNormalized(text, n, 'hello');
    expect(slice).not.toBeNull();
    expect(slice!.start).toBe(0);
    expect(slice!.end).toBe(5);
  });

  it('findAllNormalized returns all occurrences', () => {
    const text = 'foo bar foo baz foo';
    const n = normalize(text);
    const all = findAllNormalized(text, n, 'foo');
    expect(all.length).toBe(3);
  });
});

describe('normalize (property)', () => {
  it('arbitrary strings normalize without throwing and produce a valid map', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const n = normalize(s);
        expect(n.indexMap.length).toBe(n.normalized.length);
        // normalized text should not contain newline or tab
        expect(n.normalized.includes('\n')).toBe(false);
        expect(n.normalized.includes('\t')).toBe(false);
      }),
      { numRuns: 50 },
    );
  });

  it('pathological 4000-char input completes under 50ms', () => {
    const text = 'a'.repeat(4000);
    const start = performance.now();
    normalize(text);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });
});
