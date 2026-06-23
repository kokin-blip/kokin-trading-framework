/**
 * Long-term majors strategy — trend + buy-the-dip (BUILD_PLAN: the "Long-term"
 * tab). Decision support for blue-chips (BTC/ETH/SOL/…), NOT memecoin sniping:
 * slow daily-close signals you can actually reason about.
 *
 * The model, over daily closes:
 *  - Trend filter: price vs the 200-day SMA defines bull (≥) vs bear (<).
 *  - In a bull regime: an RSI pullback (≤ oversold) is a dip to ACCUMULATE;
 *    an overbought RSI (≥ overbought) says TRIM; otherwise HOLD.
 *  - In a bear regime (below the 200-day): the long-term trend is broken → EXIT.
 *  - Not enough history (< 200 closes) → HOLD ("insufficient history").
 *
 * Pure: a function of the close series + thresholds only. The signal is advice,
 * never an instruction — same posture as the rest of the decision layer.
 */

import { sma, rsi } from './indicators';

/** What the long-term model advises for one coin. */
export type LongTermAction = 'accumulate' | 'hold' | 'trim' | 'exit';

/** Tunable knobs for the trend + dip model. */
export interface LongTermParams {
  trendPeriod: number; // SMA period for the regime filter (default 200)
  fastPeriod: number; // shorter SMA, shown for context (default 50)
  rsiPeriod: number; // RSI lookback (default 14)
  rsiOversold: number; // dip threshold within an uptrend (default 40)
  rsiOverbought: number; // trim threshold (default 70)
}

export const DEFAULT_LONG_TERM_PARAMS: LongTermParams = {
  trendPeriod: 200,
  fastPeriod: 50,
  rsiPeriod: 14,
  rsiOversold: 40,
  rsiOverbought: 70,
};

/** The model's read on one coin. */
export interface LongTermAssessment {
  action: LongTermAction;
  /** Plain-English why, citing the actual numbers. */
  rationale: string;
  /** Latest close used for the read. */
  priceUsd: number | null;
  fastSma: number | null;
  trendSma: number | null;
  rsi: number | null;
  /** Percent the price sits above (+) or below (−) the trend SMA. */
  pctFromTrend: number | null;
  /** True when the price is at/above the trend SMA (bull regime). */
  bull: boolean;
}

function pct(a: number, b: number): number {
  return ((a - b) / b) * 100;
}

/**
 * Evaluate the trend + buy-the-dip model over `closes` (oldest-first daily
 * closes). Degrades to HOLD with a clear reason when history is too short.
 */
export function evaluateLongTerm(
  closes: number[],
  params: LongTermParams = DEFAULT_LONG_TERM_PARAMS,
): LongTermAssessment {
  const price = closes.length > 0 ? closes[closes.length - 1]! : null;
  const trendSma = sma(closes, params.trendPeriod);
  const fastSma = sma(closes, params.fastPeriod);
  const r = rsi(closes, params.rsiPeriod);
  const pctFromTrend = price !== null && trendSma !== null ? pct(price, trendSma) : null;
  const bull = price !== null && trendSma !== null ? price >= trendSma : false;

  const base = { priceUsd: price, fastSma, trendSma, rsi: r, pctFromTrend, bull };

  if (price === null || trendSma === null || r === null) {
    return { ...base, action: 'hold', rationale: 'Insufficient price history for a long-term read.' };
  }

  const above = pctFromTrend! >= 0;
  const trendWord = `${Math.abs(pctFromTrend!).toFixed(0)}% ${above ? 'above' : 'below'} its ${params.trendPeriod}-day average`;

  if (!bull) {
    return {
      ...base,
      action: 'exit',
      rationale: `Long-term trend broken — price is ${trendWord} (RSI ${r.toFixed(0)}). Reduce / stay out until it reclaims the trend.`,
    };
  }
  if (r >= params.rsiOverbought) {
    return {
      ...base,
      action: 'trim',
      rationale: `Uptrend but overbought — RSI ${r.toFixed(0)} ≥ ${params.rsiOverbought}, ${trendWord}. Trim into strength.`,
    };
  }
  if (r <= params.rsiOversold) {
    return {
      ...base,
      action: 'accumulate',
      rationale: `Uptrend pullback — RSI ${r.toFixed(0)} ≤ ${params.rsiOversold} while ${trendWord}. A dip to accumulate.`,
    };
  }
  return {
    ...base,
    action: 'hold',
    rationale: `Healthy uptrend — ${trendWord}, RSI ${r.toFixed(0)} (neutral). Hold.`,
  };
}
