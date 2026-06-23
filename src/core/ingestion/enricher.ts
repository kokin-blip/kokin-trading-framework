/**
 * Off-chain enrichment seams for the token fetcher (BUILD_PLAN 1.2).
 *
 * On-chain facts (supply, authorities) come straight from the RPC client. The
 * remaining `TokenSnapshot` fields — display metadata, market data, and the
 * deployer/creation info — come from external providers (Metaplex metadata,
 * DexScreener / Birdeye, pump.fun data feeds). Those are modeled as an optional
 * interface so the assembler stays pure and testable; concrete HTTP providers
 * are wired in behind this seam after verifying their live endpoints
 * (CLAUDE.md §8 — never assume endpoint shapes).
 */

/** Display metadata for a token. */
export interface TokenMetadata {
  /** Token name, or `null` if unresolved. */
  name: string | null;
  /** Token symbol / ticker, or `null` if unresolved. */
  symbol: string | null;
}

/** Market data, denominated in SOL. */
export interface MarketData {
  /** Price in SOL, or `null` if unknown. */
  priceSol: number | null;
  /** Market cap in SOL, or `null` if unknown. */
  marketCapSol: number | null;
  /** Pool liquidity in SOL, or `null` if unknown. */
  liquiditySol: number | null;
}

/**
 * Early-demand / momentum signals for a mint, from a market data provider's
 * recent-activity fields (DexScreener `priceChange` / `txns` / `volume`). Used
 * by the decision layer to require *confirmed demand* before a buy — fresh
 * launches that are already fading, or have no real buy pressure, are skipped.
 * Every field is nullable: a brand-new mint with no pair yet has no momentum,
 * which the decision layer treats as "unconfirmed" (no buy).
 */
export interface TokenMomentum {
  /** Price change over the last 5 minutes, in percent (e.g. 12 = +12%). */
  priceChangePctM5: number | null;
  /** Price change over the last hour, in percent. */
  priceChangePctH1: number | null;
  /** Buy transactions in the last 5 minutes. */
  buysM5: number | null;
  /** Sell transactions in the last 5 minutes. */
  sellsM5: number | null;
  /** Traded volume in the last 5 minutes (USD — provider-denominated). */
  volumeM5Usd: number | null;
}

/** Creation provenance for a mint. */
export interface TokenCreation {
  /** Deployer / creator wallet, or `null` if unresolved. */
  deployerWallet: string | null;
  /** Token creation time, unix milliseconds, or `null` if unknown. */
  createdAt: number | null;
}

/**
 * Optional external enrichment. Every method is optional and may reject; the
 * fetcher treats any absence or failure as "unknown" and fills the relevant
 * `TokenSnapshot` fields with null/empty rather than crashing.
 */
export interface TokenEnricher {
  fetchMetadata?(mint: string): Promise<TokenMetadata>;
  fetchMarketData?(mint: string): Promise<MarketData>;
  fetchMomentum?(mint: string): Promise<TokenMomentum>;
  fetchCreation?(mint: string): Promise<TokenCreation>;
}
