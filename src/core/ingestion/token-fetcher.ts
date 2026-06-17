import type { TokenSnapshot, TokenSource } from '../types';
import type { RpcClient } from '../rpc';
import type { TokenEnricher } from './enricher';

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
  const { rpc, enricher, now = Date.now, source = 'rpc' } = deps;

  const [mintInfo, metadata, market, creation] = await Promise.all([
    settle(rpc.getMintInfo(mint)),
    settle(enricher?.fetchMetadata?.(mint)),
    settle(enricher?.fetchMarketData?.(mint)),
    settle(enricher?.fetchCreation?.(mint)),
  ]);

  return {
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
}
