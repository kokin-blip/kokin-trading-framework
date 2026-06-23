/**
 * Crypto Fear & Greed Index — a 0–100 market-sentiment gauge (0 = extreme fear,
 * 100 = extreme greed). Memecoin risk appetite tracks the broad market: when the
 * market is fearful, degens go risk-off, so this is decision-support context for
 * the dashboard — never a trading input on its own (CLAUDE.md §1).
 *
 * Source: alternative.me's public `fng` endpoint — free and keyless (§1A). Any
 * failure degrades to `null`; the caller keeps its last good reading.
 */

import type { HttpClient } from '../http';

/** Host alternative.me is served from — used to scope the shared rate limiter. */
export const FNG_HOST = 'api.alternative.me';

/** One reading of the Fear & Greed Index. */
export interface FearGreed {
  /** 0–100; lower = more fear, higher = more greed. */
  value: number;
  /** The source's bucket label, e.g. "Fear", "Extreme Greed". */
  classification: string;
  /** Unix ms the reading was published. */
  updatedAt: number;
}

interface FngResponse {
  data?: { value?: string; value_classification?: string; timestamp?: string }[];
}

/**
 * Fetch the latest Fear & Greed reading. Returns `null` on any transport/parse
 * failure or a malformed/out-of-range value — the caller keeps its last good one.
 */
export async function fetchFearGreed(http: HttpClient): Promise<FearGreed | null> {
  const res = await http.getJson<FngResponse>(`https://${FNG_HOST}/fng/?limit=1`);
  if (!res.ok) return null;
  const row = res.data.data?.[0];
  if (!row) return null;
  const value = Number(row.value);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  const tsSec = Number(row.timestamp);
  return {
    value: Math.round(value),
    classification: row.value_classification ?? classify(value),
    updatedAt: Number.isFinite(tsSec) ? tsSec * 1000 : Date.now(),
  };
}

/** Fallback bucket label when the source omits one. Mirrors alternative.me's bands. */
export function classify(value: number): string {
  if (value < 25) return 'Extreme Fear';
  if (value < 45) return 'Fear';
  if (value < 55) return 'Neutral';
  if (value < 75) return 'Greed';
  return 'Extreme Greed';
}
