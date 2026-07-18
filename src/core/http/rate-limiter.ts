export interface RateLimiter {
  /** Acquire a token. Resolves immediately if tokens are available, otherwise queues. */
  acquire(): Promise<void>;
  /** Number of tokens currently available. */
  available(): number;
  /** Clear the refill interval and resolve all queued waiters immediately. */
  destroy(): void;
}

export interface RateLimiterOptions {
  /** Number of requests allowed per window. */
  requests: number;
  /** Window duration in milliseconds. */
  windowMs: number;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { requests, windowMs } = options;
  let tokens = requests;
  const queue: Array<() => void> = [];

  const interval = setInterval(() => {
    tokens = requests;
    // Drain as many queued waiters as we now have tokens for.
    while (queue.length > 0 && tokens > 0) {
      tokens--;
      const resolve = queue.shift();
      resolve?.();
    }
  }, windowMs);

  // Don't keep the process alive just for the refill timer.
  if (typeof interval === 'object' && 'unref' in interval) {
    (interval as NodeJS.Timeout).unref();
  }

  return {
    acquire() {
      if (tokens > 0) {
        tokens--;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    },
    available() {
      return tokens;
    },
    destroy() {
      clearInterval(interval);
      // Resolve all queued waiters so callers aren't left hanging.
      while (queue.length > 0) {
        const resolve = queue.shift();
        resolve?.();
      }
    },
  };
}

/** Per-domain rate limiter registry. */
export interface RateLimiterRegistry {
  /** Get (or create) the limiter for a given hostname. */
  forDomain(hostname: string): RateLimiter;
  /** Destroy all limiters (clears all intervals). */
  destroyAll(): void;
}

const DEFAULT_LIMITS: Record<string, RateLimiterOptions> = {
  // CoinGecko free tier is the tight one (~30 req/min); Coinbase public REST allows
  // ~10 req/s per IP — kept conservative to stay well under the ban threshold.
  'api.coingecko.com': { requests: 30, windowMs: 60_000 },
  'pro-api.coingecko.com': { requests: 120, windowMs: 60_000 },
  'api.exchange.coinbase.com': { requests: 8, windowMs: 1_000 },
  'api.coinbase.com': { requests: 8, windowMs: 1_000 },
};

const FALLBACK_LIMIT: RateLimiterOptions = { requests: 120, windowMs: 60_000 };

export function createRateLimiterRegistry(
  overrides?: Record<string, RateLimiterOptions>,
): RateLimiterRegistry {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  const registry = new Map<string, RateLimiter>();

  return {
    forDomain(hostname) {
      const existing = registry.get(hostname);
      if (existing) return existing;
      const limiterOptions = limits[hostname] ?? FALLBACK_LIMIT;
      const limiter = createRateLimiter(limiterOptions);
      registry.set(hostname, limiter);
      return limiter;
    },
    destroyAll() {
      for (const limiter of registry.values()) {
        limiter.destroy();
      }
      registry.clear();
    },
  };
}
