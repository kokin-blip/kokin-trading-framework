import type { TokenSnapshot, TokenSource } from '../types';
import type { RpcClient } from '../rpc';
import type { TokenEnricher } from './enricher';
import type { Cache } from '../cache';
import type { Semaphore } from '../concurrency';

/** Dependencies for {@link fetchTokenSnapshot}. */
export interface FetchSnapshotDeps {
  /** Chain reads (supply, authorities). */
  rpc: RpcClient;
  /** Optional off-chain enrichment (metadata, market data, creation info). */
  enricher?: TokenEnricher;
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** Recorded as the snapshot's provenance. Defaults to `'rpc'`. */
  source?: TokenSource;
  /**
   * L1 in-memory snapshot cache. On hit, returns immediately without any
   * network calls. On miss, fetches and populates the cache.
   * Call `onSnapshotCached` after population to invalidate downstream caches.
   */
  snapshotCache?: Cache<string, TokenSnapshot>;
  /**
   * Called after a fresh snapshot is stored in `snapshotCache`. Use this to
   * invalidate a downstream risk-report cache for the same mint.
   */
  onSnapshotCached?: (mint: string) => void;
  /**
   * Concurrency limiter for enricher calls. All enricher methods (metadata,
   * market, creation) share one semaphore slot. RPC getMintInfo is not gated.
   * Recommended: createSemaphore(5) shared across the scoring pipeline.
   */
  semaphore?: Semaphore;
}

/** Await a maybe-promise, converting absence or rejection into `null`. */
async function settle<T>(value: Promise<T> | undefined): Promise<T | null> {
  if (value === undefined) return null;
  try {
    return await value;
  } catch {
    return null;
  }
}

/**
 * Assemble a populated {@link TokenSnapshot} for a mint from on-chain reads plus
 * optional off-chain enrichment. Every lookup degrades gracefully: missing or
 * failed data becomes null (or empty string for the non-nullable name/symbol),
 * never a thrown error, so a partially-resolvable token still yields an
 * analyze-ready snapshot (BUILD_PLAN 1.2).
 */
export async function fetchTokenSnapshot(
  mint: string,
  deps: FetchSnapshotDeps,
): Promise<TokenSnapshot> {
  const { rpc, enricher, now = Date.now, source = 'rpc', snapshotCache, semaphore } = deps;

  // L1 cache hit — return immediately without hitting the network.
  const cached = snapshotCache?.get(mint);
  if (cached !== undefined) return cached;

  function wrap<T>(fn: () => Promise<T | null>): Promise<T | null> {
    if (semaphore) return semaphore.run(fn);
    return fn();
  }

  const [mintInfo, metadata, market, creation] = await Promise.all([
    settle(rpc.getMintInfo(mint)),
    settle(wrap(() => settle(enricher?.fetchMetadata?.(mint)))),
    settle(wrap(() => settle(enricher?.fetchMarketData?.(mint)))),
    settle(wrap(() => settle(enricher?.fetchCreation?.(mint)))),
  ]);

  const snapshot: TokenSnapshot = {
    mint,
    name: metadata?.name ?? '',
    symbol: metadata?.symbol ?? '',
    createdAt: creation?.createdAt ?? 0,
    observedAt: now(),
    priceSol: market?.priceSol ?? null,
    marketCapSol: market?.marketCapSol ?? null,
    liquiditySol: market?.liquiditySol ?? null,
    totalSupply: mintInfo?.supply ?? '0',
    deployerWallet: creation?.deployerWallet ?? null,
    mintAuthority: mintInfo?.mintAuthority ?? null,
    freezeAuthority: mintInfo?.freezeAuthority ?? null,
    tokenProgram: mintInfo?.tokenProgram ?? 'token',
    riskyExtensions: mintInfo?.riskyExtensions ?? [],
    source,
  };

  if (snapshotCache) {
    snapshotCache.set(mint, snapshot);
    deps.onSnapshotCached?.(mint);
  }

  return snapshot;
}
