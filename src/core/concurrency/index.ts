import pLimit from 'p-limit';

export interface Semaphore {
  /** Run fn respecting the concurrency limit. */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Number of currently active slots. */
  active(): number;
  /** Number of calls waiting for a slot. */
  pending(): number;
}

export function createSemaphore(concurrency: number): Semaphore {
  const limit = pLimit(concurrency);
  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      return limit(fn);
    },
    active() {
      return limit.activeCount;
    },
    pending() {
      return limit.pendingCount;
    },
  };
}
