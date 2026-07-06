import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createRateLimiter, createRateLimiterRegistry } from '../src/core/http/rate-limiter';

describe('createRateLimiter', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('grants tokens immediately up to the limit', async () => {
    const limiter = createRateLimiter({ requests: 3, windowMs: 1000 });
    await expect(limiter.acquire()).resolves.toBeUndefined();
    await expect(limiter.acquire()).resolves.toBeUndefined();
    await expect(limiter.acquire()).resolves.toBeUndefined();
    expect(limiter.available()).toBe(0);
    limiter.destroy();
  });

  it('queues the (n+1)th acquire and resolves after refill', async () => {
    const limiter = createRateLimiter({ requests: 2, windowMs: 1000 });
    await limiter.acquire();
    await limiter.acquire();

    let resolved = false;
    const waiting = limiter.acquire().then(() => { resolved = true; });

    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1001);
    await waiting;
    expect(resolved).toBe(true);
    limiter.destroy();
  });

  it('destroy() resolves queued waiters immediately', async () => {
    const limiter = createRateLimiter({ requests: 1, windowMs: 10_000 });
    await limiter.acquire(); // exhaust tokens

    let resolved = false;
    const waiting = limiter.acquire().then(() => { resolved = true; });

    limiter.destroy();
    await waiting;
    expect(resolved).toBe(true);
  });
});

describe('createRateLimiterRegistry', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('returns the same instance for the same domain', () => {
    const reg = createRateLimiterRegistry();
    const a = reg.forDomain('api.coingecko.com');
    const b = reg.forDomain('api.coingecko.com');
    expect(a).toBe(b);
    reg.destroyAll();
  });

  it('returns different instances for different domains', () => {
    const reg = createRateLimiterRegistry();
    const a = reg.forDomain('api.coingecko.com');
    const b = reg.forDomain('api.exchange.coinbase.com');
    expect(a).not.toBe(b);
    reg.destroyAll();
  });

  it('destroyAll clears the registry', () => {
    const reg = createRateLimiterRegistry();
    const a = reg.forDomain('example.com');
    reg.destroyAll();
    const b = reg.forDomain('example.com');
    // After destroy + re-create, should be a fresh instance
    expect(a).not.toBe(b);
    reg.destroyAll();
  });
});
