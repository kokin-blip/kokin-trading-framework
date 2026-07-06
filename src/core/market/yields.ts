/**
 * Earn / staking APYs — the best single-asset yield per token, for the "earn"
 * surface (a Coinbase-style detail). Source: DefiLlama's free, keyless, rate-
 * limit-free yields API (§1A). Degrade-safe: any failure returns `{}`.
 */

import type { HttpClient } from '../http';

/** Host the DefiLlama yields API is served from. */
export const YIELDS_HOST = 'yields.llama.fi';

/** The best earn opportunity for one token. */
export interface CoinYield {
  /** Token symbol (upper-case). */
  symbol: string;
  /** Best APY found, percent. */
  apyPct: number;
  /** Protocol offering it (e.g. "kamino-lend"). */
  project: string;
  /** Chain it's on. */
  chain: string;
  /** Pool TVL (USD) — a liquidity/credibility hint. */
  tvlUsd: number;
}

interface PoolRow {
  symbol?: string;
  project?: string;
  chain?: string;
  apy?: number | null;
  tvlUsd?: number | null;
}

interface PoolsResponse {
  data?: PoolRow[];
}

/** Only count single-asset pools (no LP pairs) above a TVL floor, to avoid junk. */
const MIN_TVL_USD = 1_000_000;
const SINGLE_ASSET = /^[A-Z0-9]+$/;

/**
 * Map of token symbol → its best (highest-APY) single-asset pool. One request;
 * the caller caches it (the payload is large). Returns `{}` on any failure.
 */
export async function fetchYields(http: HttpClient): Promise<Record<string, CoinYield>> {
  const res = await http.getJson<PoolsResponse>(`https://${YIELDS_HOST}/pools`);
  if (!res.ok || !Array.isArray(res.data.data)) return {};
  const best: Record<string, CoinYield> = {};
  for (const p of res.data.data) {
    const symbol = typeof p.symbol === 'string' ? p.symbol.toUpperCase() : '';
    const apy = typeof p.apy === 'number' && Number.isFinite(p.apy) ? p.apy : 0;
    const tvl = typeof p.tvlUsd === 'number' && Number.isFinite(p.tvlUsd) ? p.tvlUsd : 0;
    if (!SINGLE_ASSET.test(symbol) || apy <= 0 || tvl < MIN_TVL_USD) continue;
    const cur = best[symbol];
    if (!cur || apy > cur.apyPct) {
      best[symbol] = {
        symbol,
        apyPct: apy,
        project: p.project ?? '?',
        chain: p.chain ?? '?',
        tvlUsd: tvl,
      };
    }
  }
  return best;
}
