/**
 * Ingestion — assembles normalized `TokenSnapshot`s from on-chain reads plus
 * optional off-chain enrichment (BUILD_PLAN 1.2). The live websocket feed
 * arrives in Phase 2.1.
 */
export type { TokenMetadata, MarketData, TokenCreation, TokenEnricher } from './enricher';
export type { FetchSnapshotDeps } from './token-fetcher';
export { fetchTokenSnapshot } from './token-fetcher';
export { createDexScreenerEnricher } from './providers/dexscreener';
export type { DexScreenerOptions, FetchLike, FetchLikeResponse } from './providers/dexscreener';
