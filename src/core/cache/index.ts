import { LRUCache } from 'lru-cache';
import type { TokenSnapshot } from '../types';
import type { RiskReport } from '../types';

export interface CacheOptions {
  /** Maximum number of entries before LRU eviction. */
  maxSize: number;
  /** Time-to-live in milliseconds; stale entries are treated as misses. */
  ttlMs: number;
}

export interface Cache<K extends string | number, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  delete(key: K): void;
  clear(): void;
  size(): number;
}

export function createCache<K extends string | number, V extends NonNullable<unknown>>(options: CacheOptions): Cache<K, V> {
  const lru = new LRUCache<K, V>({
    max: options.maxSize,
    ttl: options.ttlMs,
  });

  return {
    get: (key) => lru.get(key),
    set: (key, value) => { lru.set(key, value); },
    delete: (key) => { lru.delete(key); },
    clear: () => { lru.clear(); },
    size: () => lru.size,
  };
}

/** Pre-configured cache for TokenSnapshot — TTL 30s, max 1000 entries. */
export function createTokenSnapshotCache(): Cache<string, TokenSnapshot> {
  return createCache<string, TokenSnapshot>({ maxSize: 1000, ttlMs: 30_000 });
}

/** Pre-configured cache for RiskReport — TTL 60s, max 1000 entries. */
export function createRiskReportCache(): Cache<string, RiskReport> {
  return createCache<string, RiskReport>({ maxSize: 1000, ttlMs: 60_000 });
}
