/**
 * Feature engineering for the supervised meta-label layer — the "smaller model than
 * you expect, more cleaning than you expect" advice from Erick's research reports.
 * Pure and look-ahead-free: every feature at day `i` uses only closes[0..i]. Free
 * data only (the daily closes the app already fetches). No prices leak forward.
 *
 * Kept deliberately small and interpretable: momentum at a few horizons, realized
 * vol, RSI, and distance-from-trend. These are the repeatedly-cited robust features,
 * not an ad-hoc kitchen sink.
 */

/** Feature column names, in the order {@link featureRow} returns them. */
export const FEATURE_NAMES = [
  'ret_1',
  'ret_5',
  'ret_20',
  'realized_vol_20',
  'rsi_14',
  'ma_gap_20',
  'ma_gap_50',
] as const;

/** Longest lookback any feature needs; rows before this are null. */
export const FEATURE_WARMUP = 50;

function sma(closes: number[], end: number, window: number): number | null {
  if (end + 1 < window) return null;
  let s = 0;
  for (let i = end - window + 1; i <= end; i++) s += closes[i]!;
  return s / window;
}

function ret(closes: number[], end: number, lag: number): number | null {
  if (end - lag < 0) return null;
  const prev = closes[end - lag]!;
  return prev > 0 ? closes[end]! / prev - 1 : null;
}

function realizedVol(closes: number[], end: number, window: number): number | null {
  if (end < window) return null;
  const rs: number[] = [];
  for (let i = end - window + 1; i <= end; i++) {
    const prev = closes[i - 1]!;
    if (prev > 0) rs.push(closes[i]! / prev - 1);
  }
  if (rs.length < 2) return null;
  const m = rs.reduce((a, b) => a + b, 0) / rs.length;
  const v = rs.reduce((a, b) => a + (b - m) ** 2, 0) / (rs.length - 1);
  return Math.sqrt(v);
}

/** Wilder-style RSI over `window` days ending at `end` (0–100), or null. */
export function rsi(closes: number[], end: number, window = 14): number | null {
  if (end < window) return null;
  let gain = 0;
  let loss = 0;
  for (let i = end - window + 1; i <= end; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  if (loss === 0) return 100;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

/**
 * Feature vector at day `i` (uses only data up to and including `i`). Returns null
 * until enough history exists, or if any component is undefined — callers skip nulls.
 */
export function featureRow(closes: number[], i: number): number[] | null {
  if (i < FEATURE_WARMUP) return null;
  const r1 = ret(closes, i, 1);
  const r5 = ret(closes, i, 5);
  const r20 = ret(closes, i, 20);
  const rv = realizedVol(closes, i, 20);
  const rsiV = rsi(closes, i, 14);
  const sma20 = sma(closes, i, 20);
  const sma50 = sma(closes, i, 50);
  if (r1 === null || r5 === null || r20 === null || rv === null || rsiV === null || sma20 === null || sma50 === null) {
    return null;
  }
  const maGap20 = sma20 > 0 ? closes[i]! / sma20 - 1 : 0;
  const maGap50 = sma50 > 0 ? closes[i]! / sma50 - 1 : 0;
  return [r1, r5, r20, rv, rsiV / 100, maGap20, maGap50];
}
