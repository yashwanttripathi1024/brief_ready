/**
 * Simple concurrency semaphore. Limits the number of concurrent
 * in-flight calls to a provider.
 */
export class Semaphore {
  private inFlight = 0;
  private readonly queue: Array<() => void> = [];
  constructor(private readonly capacity: number) {
    if (capacity < 1) throw new Error('capacity must be >= 1');
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inFlight >= this.capacity) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.inFlight++;
    try {
      return await fn();
    } finally {
      this.inFlight--;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  get pending(): number {
    return this.queue.length;
  }
  get active(): number {
    return this.inFlight;
  }
}
