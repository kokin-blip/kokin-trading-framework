import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { createCache, createTokenSnapshotCache, createRiskReportCache } from '../src/core/cache';

describe('createCache', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('set → get returns the value', () => {
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 60_000 });
    cache.set('a', 42);
    expect(cache.get('a')).toBe(42);
  });

  it('get before set returns undefined', () => {
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 60_000 });
    expect(cache.get('missing')).toBeUndefined();
  });

  it('delete removes the entry', () => {
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 60_000 });
    cache.set('a', 1);
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
  });

  it('clear empties the cache', () => {
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 60_000 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.size()).toBe(0);
  });

  it('size() reflects current entry count', () => {
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 60_000 });
    expect(cache.size()).toBe(0);
    cache.set('a', 1);
    expect(cache.size()).toBe(1);
    cache.set('b', 2);
    expect(cache.size()).toBe(2);
  });

  it('entries expire after TTL', async () => {
    // lru-cache v11 uses performance.now() for TTL, which isn't affected by
    // vitest fake timers. Restore real timers for this test only.
    vi.useRealTimers();
    const cache = createCache<string, number>({ maxSize: 10, ttlMs: 20 });
    cache.set('a', 99);
    expect(cache.get('a')).toBe(99);
    await new Promise((r) => setTimeout(r, 60));
    expect(cache.get('a')).toBeUndefined();
  }, 500);

  it('LRU evicts the least-recently-used entry when maxSize exceeded', () => {
    const cache = createCache<string, number>({ maxSize: 2, ttlMs: 60_000 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // access 'a' to make it recently used
    cache.set('c', 3); // should evict 'b' (LRU)
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.get('b')).toBeUndefined();
  });
});

describe('pre-configured cache factories', () => {
  it('createTokenSnapshotCache() creates a usable cache', () => {
    const cache = createTokenSnapshotCache();
    expect(cache.size()).toBe(0);
  });

  it('createRiskReportCache() creates a usable cache', () => {
    const cache = createRiskReportCache();
    expect(cache.size()).toBe(0);
  });
});
