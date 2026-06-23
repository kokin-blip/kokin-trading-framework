/**
 * Plain technical indicators over a price series — the math behind the long-term
 * majors signals. Pure and dependency-free; every function returns `null` when
 * there isn't enough data rather than guessing.
 *
 * Series convention: `closes` is oldest-first (closes[last] is the most recent).
 */

/** Simple moving average of the last `period` values, or null if too short. */
export function sma(values: number[], period: number): number | null {
  if (period <= 0 || values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i]!;
  return sum / period;
}

/**
 * Wilder's RSI over `period` (default 14), in [0,100]. Needs `period + 1` closes.
 * RSI = 100 − 100/(1+RS), RS = avg gain / avg loss with Wilder smoothing. When
 * there are no losses in the window RSI is 100 (and 0 when no gains).
 */
export function rsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;

  // Seed average gain/loss over the first `period` deltas.
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i]! - closes[i - 1]!;
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;

  // Wilder-smooth across the rest of the series.
  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i]! - closes[i - 1]!;
    const g = delta >= 0 ? delta : 0;
    const l = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }

  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}
