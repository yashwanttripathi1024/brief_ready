/**
 * Circuit breaker: 5 consecutive failures opens for 30s; half-open probe;
 * success resets.
 */
export interface BreakerOptions {
  failureThreshold?: number;
  resetMs?: number;
  now?: () => number;
}

export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly resetMs: number;
  private readonly now: () => number;

  constructor(options: BreakerOptions = {}) {
    this.threshold = options.failureThreshold ?? 5;
    this.resetMs = options.resetMs ?? 30_000;
    this.now = options.now ?? Date.now;
  }

  get state(): 'closed' | 'open' | 'half-open' {
    if (this.failures < this.threshold) return 'closed';
    const elapsed = this.now() - this.openedAt;
    if (elapsed >= this.resetMs) return 'half-open';
    return 'open';
  }

  get remainingMs(): number {
    if (this.state !== 'open') return 0;
    return Math.max(0, this.resetMs - (this.now() - this.openedAt));
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = 0;
  }

  recordFailure(): void {
    this.failures++;
    if (this.failures >= this.threshold && this.openedAt === 0) {
      this.openedAt = this.now();
    }
  }

  /** Returns true if a call may proceed. */
  allow(): boolean {
    const s = this.state;
    if (s === 'closed' || s === 'half-open') return true;
    return false;
  }
}
