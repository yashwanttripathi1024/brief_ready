/**
 * Daily request cap for an external AI provider. The window resets at
 * midnight UTC. Counts are kept in memory; no persistence.
 */
export interface QuotaOptions {
  cap: number;
  now?: () => number;
}

export class DailyQuota {
  private day = '';
  private used = 0;
  constructor(private readonly opts: QuotaOptions) {}

  private currentDay(now: number): string {
    const d = new Date(now);
    return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  }

  tryConsume(now: number = this.opts.now?.() ?? Date.now()): boolean {
    const day = this.currentDay(now);
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
    if (this.used >= this.opts.cap) return false;
    this.used++;
    return true;
  }

  get remaining(): number {
    return Math.max(0, this.opts.cap - this.used);
  }

  get consumed(): number {
    return this.used;
  }

  reset(): void {
    this.day = '';
    this.used = 0;
  }
}
