/**
 * CoinGecko social adapter — the FREE, KEYLESS primary half of the social consensus
 * (replaces the paywalled LunarCrush feed). Reuses the app's existing keyless
 * CoinGecko client, so it needs no API key and no subscription (§1A: free default
 * path). Fail-safe: any missing field or error → null, and the price/trend path plus
 * the Gemini check run exactly as before.
 *
 * It maps CoinGecko's public community signals onto the same {@link SocialSignal}
 * shape the consensus already consumes:
 *   - up-vote %          → `sentiment` (directional crowd read) + `galaxyScore` proxy
 *   - watchlist users    → `socialVolume` (attention proxy; display only)
 *   - trending rank      → `altRank`-equivalent (a small positive attention tilt)
 * Pure scoring is done by the shared {@link socialSignalScore} so CoinGecko and any
 * future source score identically.
 */

import type { HttpClient } from '../http';
import { socialSignalScore, type SocialSignal } from '../social';
import { COINGECKO_HOST } from './prices';

/** Inputs distilled from CoinGecko's public endpoints for one coin. */
export interface CoinGeckoSocialInput {
  symbol: string;
  /** `sentiment_votes_up_percentage` (0–100), or null when unvoted. */
  upVotePct: number | null;
  /** `watchlist_portfolio_users` — attention proxy, or null. */
  watchlistUsers: number | null;
  /** 1-based rank in CoinGecko's trending list, or null when not trending. */
  trendingRank: number | null;
}

/**
 * Build a {@link SocialSignal} from CoinGecko's free community signals. Pure. Returns
 * null when nothing usable is present (so the consensus degrades to the Gemini-only
 * read). Up-vote % is the spine (centered at 50 → 0), being trending adds a mild
 * positive tilt; every metric is optional and simply doesn't contribute when absent.
 */
export function coinGeckoSocialSignal(input: CoinGeckoSocialInput): SocialSignal | null {
  const galaxyScore =
    input.upVotePct !== null && Number.isFinite(input.upVotePct)
      ? Math.max(0, Math.min(100, input.upVotePct))
      : null;
  const sentiment = galaxyScore === null ? null : Math.max(-1, Math.min(1, (galaxyScore - 50) / 50));
  const altRank =
    input.trendingRank !== null && Number.isFinite(input.trendingRank) && input.trendingRank > 0
      ? input.trendingRank
      : null;
  const socialVolume =
    input.watchlistUsers !== null && Number.isFinite(input.watchlistUsers) ? input.watchlistUsers : null;

  const score = socialSignalScore({ galaxyScore, altRank, socialVolume, sentiment });
  if (score === null) return null;
  return {
    symbol: input.symbol.toUpperCase(),
    galaxyScore,
    altRank,
    socialVolume,
    sentiment,
    score,
    source: 'coingecko',
  };
}

interface CoinGeckoCoinResponse {
  sentiment_votes_up_percentage?: unknown;
  watchlist_portfolio_users?: unknown;
}

function asNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Fetch one coin's CoinGecko community signal → {@link SocialSignal}. `trendingRank`
 * is supplied by the caller (fetch the trending list once for all coins). Degrade-safe:
 * any non-200 or parse failure → null.
 */
export async function fetchCoinGeckoSocialSignal(
  http: HttpClient,
  coingeckoId: string,
  symbol: string,
  trendingRank: number | null = null,
): Promise<SocialSignal | null> {
  const url =
    `https://${COINGECKO_HOST}/api/v3/coins/${encodeURIComponent(coingeckoId)}` +
    `?localization=false&tickers=false&market_data=false&community_data=true` +
    `&developer_data=false&sparkline=false`;
  const res = await http.getJson<CoinGeckoCoinResponse>(url);
  if (!res.ok || !res.data) return null;
  return coinGeckoSocialSignal({
    symbol,
    upVotePct: asNum(res.data.sentiment_votes_up_percentage),
    watchlistUsers: asNum(res.data.watchlist_portfolio_users),
    trendingRank,
  });
}
