/**
 * LunarCrush adapter — the quantitative half of the social consensus. Opt-in and
 * PAID (LunarCrush's API is no longer free), so it lives strictly in the §1A opt-in
 * layer: off by default, behind a keychain key, fail-safe (no key / any error →
 * null, and the price/trend path runs unchanged). Auth is a Bearer token injected
 * as a {@link FetchLike} (same pattern as the Coinbase signed client).
 */

import type { FetchLike, HttpClient } from '../http';
import { socialSignalScore, type SocialSignal } from '../social';

const HOST = 'https://lunarcrush.com/api4/public';

/** A {@link FetchLike} that attaches the LunarCrush Bearer token; inject into createFullHttpClient. */
export function createLunarCrushFetch(apiKey: string): FetchLike {
  return (url, init) => {
    const headers = {
      ...(init?.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${apiKey}`,
    };
    return fetch(url, { ...init, headers } as RequestInit) as ReturnType<FetchLike>;
  };
}

interface LunarCoinResponse {
  data?: Record<string, unknown>;
}

function num(d: Record<string, unknown>, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

/**
 * Fetch one coin's social metrics → {@link SocialSignal}. `http` must already carry
 * the Bearer auth (built with {@link createLunarCrushFetch}). Field names are read
 * defensively across LunarCrush versions; a missing metric simply doesn't count.
 */
export async function fetchLunarCrushSignal(http: HttpClient, symbol: string): Promise<SocialSignal | null> {
  const res = await http.getJson<LunarCoinResponse>(
    `${HOST}/coins/${encodeURIComponent(symbol.toUpperCase())}/v1`,
  );
  if (!res.ok || !res.data?.data) return null;
  const d = res.data.data;
  const galaxyScore = num(d, 'galaxy_score', 'galaxyScore');
  const altRank = num(d, 'alt_rank', 'altRank');
  const socialVolume = num(d, 'social_volume_24h', 'interactions_24h', 'social_volume', 'social_dominance');
  // Sentiment may be 0–100 (bullish %) or already −1..1; normalize to −1..1.
  const rawSent = num(d, 'sentiment', 'average_sentiment');
  const sentiment = rawSent === null ? null : rawSent > 1 ? (rawSent - 50) / 50 : rawSent < 0 ? rawSent : rawSent * 2 - 1;
  const score = socialSignalScore({ galaxyScore, altRank, socialVolume, sentiment });
  if (score === null) return null;
  return { symbol: symbol.toUpperCase(), galaxyScore, altRank, socialVolume, sentiment, score, source: 'lunarcrush' };
}
