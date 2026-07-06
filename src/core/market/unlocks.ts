/**
 * Token-unlock calendar — a supply-overhang signal for the long-term majors. A
 * large vesting cliff (team/investor tokens hitting the market) is real, datable
 * sell pressure the price-trend model can't see, so surfacing the next unlock is
 * decision-support context (CLAUDE.md §1).
 *
 * Source: DefiLlama's public emissions dataset CDN — free and keyless (§1A), the
 * same data behind defillama.com/unlocks. Only tokens with a vesting schedule are
 * tracked (most L1s like BTC/ETH/SOL have none); everything else returns `null`.
 * Any failure degrades to `null` — never blocks the long-term read.
 */

import type { HttpClient } from '../http';
import type { CoinMeta } from './prices';

/** Host the DefiLlama emissions dataset is served from (CDN, keyless). */
export const UNLOCKS_HOST = 'defillama-datasets.llama.fi';

/**
 * CoinGecko id → DefiLlama emissions slug, for the catalog coins that actually
 * have a vesting schedule (verified against the dataset). Coins absent here have
 * no unlock data — which for BTC/ETH/SOL/XRP/etc. is correct: no team vesting.
 */
const SLUG_BY_ID: Record<string, string> = {
  sui: 'sui',
  'avalanche-2': 'avalanche',
  'the-open-network': 'ton',
  chainlink: 'chainlink',
  tron: 'tron',
};

/** The DefiLlama unlock slug for a coin, or `null` when it has no schedule. */
export function unlockSlug(coin: CoinMeta): string | null {
  return SLUG_BY_ID[coin.id] ?? null;
}

/** The next vesting unlock for a coin. */
export interface TokenUnlock {
  /** Unix ms of the next unlock event. */
  date: number;
  /** Tokens released at that event (summed across same-day tranches). */
  amountTokens: number;
  /** Share of tracked supply, percent — or null when supply is unknown. */
  pctSupply: number | null;
}

interface EmissionsResponse {
  metadata?: { events?: { timestamp?: number; noOfTokens?: number[] }[] };
  documentedData?: { data?: { data?: { unlocked?: number }[] }[] };
}

/**
 * The next upcoming unlock for a coin, or `null` when it has no schedule, no
 * future event, or the request fails. Same-timestamp tranches are summed into one
 * event; `pctSupply` is computed against the dataset's total tracked supply.
 */
export async function fetchUnlock(http: HttpClient, coin: CoinMeta): Promise<TokenUnlock | null> {
  const slug = unlockSlug(coin);
  if (!slug) return null;
  const res = await http.getJson<EmissionsResponse>(`https://${UNLOCKS_HOST}/emissions/${slug}`);
  if (!res.ok) return null;

  const events = res.data.metadata?.events ?? [];
  const nowSec = Date.now() / 1000;
  const future = events.filter((e) => typeof e.timestamp === 'number' && e.timestamp > nowSec);
  if (future.length === 0) return null;

  const soonest = Math.min(...future.map((e) => e.timestamp as number));
  const amountTokens = future
    .filter((e) => e.timestamp === soonest)
    .reduce((sum, e) => sum + (e.noOfTokens ?? []).reduce((a, n) => a + (Number(n) || 0), 0), 0);
  if (amountTokens <= 0) return null;

  // Total tracked supply ≈ sum of each category series' final cumulative unlock.
  const series = res.data.documentedData?.data ?? [];
  let total = 0;
  for (const s of series) {
    const pts = s.data ?? [];
    const last = pts[pts.length - 1]?.unlocked;
    if (typeof last === 'number') total += last;
  }
  const pctSupply = total > 0 ? (amountTokens / total) * 100 : null;

  return { date: soonest * 1000, amountTokens, pctSupply };
}
