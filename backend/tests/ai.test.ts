import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '../src/ai/breaker.js';
import { Semaphore } from '../src/ai/semaphore.js';
import { DailyQuota } from '../src/ai/quota.js';
import { LRUCache, makeCacheKey } from '../src/ai/cache.js';

describe('CircuitBreaker', () => {
  it('starts closed', () => {
    const b = new CircuitBreaker();
    expect(b.state).toBe('closed');
    expect(b.allow()).toBe(true);
  });

  it('opens after 5 consecutive failures', () => {
    const b = new CircuitBreaker({ failureThreshold: 5, resetMs: 30_000 });
    for (let i = 0; i < 4; i++) b.recordFailure();
    expect(b.state).toBe('closed');
    b.recordFailure();
    expect(b.state).toBe('open');
    expect(b.allow()).toBe(false);
  });

  it('resets on success', () => {
    const b = new CircuitBreaker({ failureThreshold: 5, resetMs: 30_000 });
    for (let i = 0; i < 3; i++) b.recordFailure();
    b.recordSuccess();
    expect(b.state).toBe('closed');
  });

  it('half-opens after reset window', () => {
    let now = 0;
    const b = new CircuitBreaker({ failureThreshold: 2, resetMs: 100, now: () => now });
    b.recordFailure();
    b.recordFailure();
    expect(b.state).toBe('open');
    now = 150;
    expect(b.state).toBe('half-open');
    expect(b.allow()).toBe(true);
  });
});

describe('Semaphore', () => {
  it('limits concurrency', async () => {
    const sem = new Semaphore(2);
    let active = 0;
    let maxActive = 0;
    const tasks = Array.from({ length: 6 }, () =>
      sem.run(async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return true;
      }),
    );
    await Promise.all(tasks);
    expect(maxActive).toBeLessThanOrEqual(2);
  });
});

describe('DailyQuota', () => {
  it('caps at limit', () => {
    const now = 0;
    const q = new DailyQuota({ cap: 3, now: () => now });
    expect(q.tryConsume()).toBe(true);
    expect(q.tryConsume()).toBe(true);
    expect(q.tryConsume()).toBe(true);
    expect(q.tryConsume()).toBe(false);
    expect(q.remaining).toBe(0);
  });

  it('resets at new day', () => {
    let now = 0;
    const q = new DailyQuota({ cap: 1, now: () => now });
    expect(q.tryConsume()).toBe(true);
    expect(q.tryConsume()).toBe(false);
    now = 24 * 60 * 60 * 1000 + 1;
    expect(q.tryConsume()).toBe(true);
  });
});

describe('LRUCache', () => {
  it('returns null on miss', () => {
    const c = new LRUCache<string>({ ttlMs: 1000, maxEntries: 10 });
    expect(c.get('x')).toBeNull();
  });

  it('stores and retrieves within TTL', () => {
    const c = new LRUCache<string>({ ttlMs: 1000, maxEntries: 10 });
    c.set('x', 'value');
    expect(c.get('x')).toBe('value');
  });

  it('expires entries', () => {
    let now = 0;
    const c = new LRUCache<string>({ ttlMs: 100, maxEntries: 10, now: () => now });
    c.set('x', 'value');
    now = 200;
    expect(c.get('x')).toBeNull();
  });

  it('evicts oldest when full', () => {
    const c = new LRUCache<string>({ ttlMs: 1000, maxEntries: 2 });
    c.set('a', '1');
    c.set('b', '2');
    c.set('c', '3');
    expect(c.get('a')).toBeNull();
    expect(c.get('b')).toBe('2');
    expect(c.get('c')).toBe('3');
  });
});

describe('makeCacheKey', () => {
  it('produces deterministic 64-char hex', () => {
    const k1 = makeCacheKey(['a', 'b', 'c']);
    const k2 = makeCacheKey(['a', 'b', 'c']);
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('different inputs differ', () => {
    expect(makeCacheKey(['a'])).not.toBe(makeCacheKey(['b']));
  });
});
