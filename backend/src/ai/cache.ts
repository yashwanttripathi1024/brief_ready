import { createHash } from 'node:crypto';

/**
 * In-memory LRU cache with TTL. No disk persistence. Privacy-preserving:
 * the cache key is a SHA-256 hash; raw text is never used as a key or
 * surfaced in logs.
 */
export interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export interface CacheOptions {
  ttlMs: number;
  maxEntries: number;
  now?: () => number;
}

export class LRUCache<V> {
  private readonly map = new Map<string, CacheEntry<V>>();
  private readonly ttlMs: number;
  private readonly max: number;
  private readonly now: () => number;

  constructor(options: CacheOptions) {
    this.ttlMs = options.ttlMs;
    this.max = options.maxEntries;
    this.now = options.now ?? Date.now;
  }

  get(key: string): V | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.map.delete(key);
      return null;
    }
    // refresh LRU order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }

  size(): number {
    return this.map.size;
  }
}

export function makeCacheKey(parts: Array<string | number>): string {
  const h = createHash('sha256');
  for (const part of parts) {
    const value = String(part);
    h.update(String(Buffer.byteLength(value, 'utf8')));
    h.update(':');
    h.update(value);
    h.update('\u0000');
  }
  return h.digest('hex');
}
