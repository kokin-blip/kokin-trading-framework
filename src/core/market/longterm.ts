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

/** Target invested fraction per action — drives the backtest's allocation. */
const ACTION_TARGET: Record<LongTermAction, number | null> = {
  accumulate: 1, // fully invested on a dip
  trim: 0.5, // half off when overbought
  exit: 0, // flat in a bear regime
  hold: null, // carry the previous allocation
};

/** Result of replaying the strategy over a daily-close history. */
export interface LongTermBacktest {
  /** Strategy total return over the testable window, percent. */
  totalReturnPct: number;
  /** Buy-and-hold return over the same window, percent (the benchmark). */
  buyHoldReturnPct: number;
  /** Worst peak-to-trough drawdown of the strategy equity, percent (magnitude). */
  maxDrawdownPct: number;
  /** Share of days the strategy held any position, percent. */
  exposurePct: number;
  /** Completed round-trips (flat → invested → flat). */
  trades: number;
  /** Percent of round-trips that ended above their entry equity. */
  winRatePct: number;
  /** Normalized strategy equity curve (starts at 1), for a sparkline. */
  equityCurve: number[];
  /** Number of days in the testable window. */
  days: number;
}

/**
 * Replay the trend + buy-the-dip model over a daily-close history as a long/flat
 * allocation backtest: each day, recompute the action from the data up to that
 * day and rebalance to its target allocation (accumulate=100%, trim=50%, exit=0,
 * hold=carry), charging `commissionPct` on turnover. Reports the strategy's
 * return, drawdown, exposure and round-trip win rate against a buy-and-hold
 * benchmark over the same window. Returns null without enough history.
 *
 * Look-ahead free: day i's decision uses only closes[0..i].
 */
export function backtestLongTerm(
  closes: number[],
  params: LongTermParams = DEFAULT_LONG_TERM_PARAMS,
  opts: { commissionPct?: number } = {},
): LongTermBacktest | null {
  const start = params.trendPeriod;
  if (closes.length <= start + 1) return null;
  const commission = (opts.commissionPct ?? 0.1) / 100;

  let cash = 1; // normalized starting equity
  let units = 0;
  let targetPrev = 0;
  let inPosition = false;
  let entryEquity = 0;
  let trades = 0;
  let wins = 0;
  let investedDays = 0;
  let peak = 1;
  let maxDD = 0;
  const equityCurve: number[] = [];

  for (let i = start; i < closes.length; i++) {
    const price = closes[i]!;
    const action = evaluateLongTerm(closes.slice(0, i + 1), params).action;
    const target = ACTION_TARGET[action] ?? targetPrev;

    const eqBefore = cash + units * price;
    const delta = target * eqBefore - units * price; // +buy / −sell, in equity terms
    if (Math.abs(delta) > 1e-9) {
      units += delta / price;
      cash -= delta;
      cash -= Math.abs(delta) * commission;
      if (!inPosition && target > 0) {
        inPosition = true;
        entryEquity = eqBefore;
        trades++;
      } else if (inPosition && target === 0) {
        inPosition = false;
        if (cash + units * price > entryEquity) wins++;
      }
    }
    targetPrev = target;

    const eq = cash + units * price;
    equityCurve.push(eq);
    if (units > 0) investedDays++;
    if (eq > peak) peak = eq;
    const dd = (eq - peak) / peak;
    if (dd < maxDD) maxDD = dd;
  }

  const days = closes.length - start;
  const finalEq = equityCurve[equityCurve.length - 1] ?? 1;
  return {
    totalReturnPct: (finalEq - 1) * 100,
    buyHoldReturnPct: pct(closes[closes.length - 1]!, closes[start]!),
    maxDrawdownPct: Math.abs(maxDD) * 100,
    exposurePct: (investedDays / days) * 100,
    trades,
    winRatePct: trades > 0 ? (wins / trades) * 100 : 0,
    equityCurve,
    days,
  };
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
