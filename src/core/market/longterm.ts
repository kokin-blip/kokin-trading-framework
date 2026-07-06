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

/** Volatility regime: a calm tape trends cleanly; a volatile one whipsaws. */
export type MarketRegime = 'calm' | 'volatile';

/** Tunable knobs for the trend + dip model. */
export interface LongTermParams {
  trendPeriod: number; // SMA period for the regime filter (default 200)
  fastPeriod: number; // shorter SMA, shown for context (default 50)
  rsiPeriod: number; // RSI lookback (default 14)
  rsiOversold: number; // dip threshold within an uptrend (default 40)
  rsiOverbought: number; // trim threshold (default 70)
  volLookback: number; // days of returns for realized volatility (default 30)
  volatileThresholdPct: number; // annualized vol (%) at/above which the tape is "volatile" (default 80)
}

export const DEFAULT_LONG_TERM_PARAMS: LongTermParams = {
  trendPeriod: 200,
  fastPeriod: 50,
  rsiPeriod: 14,
  rsiOversold: 40,
  rsiOverbought: 70,
  volLookback: 30,
  volatileThresholdPct: 80,
};

/**
 * Optional live context for {@link evaluateLongTerm}. Absent (e.g. in backtests,
 * where no historical Fear & Greed exists) ⇒ pure trend + buy-the-dip, no overlay.
 */
export interface LongTermContext {
  /** Market-wide Crypto Fear & Greed (0–100), or null to skip the sentiment overlay. */
  fearGreed?: number | null;
}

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
  /** Annualized realized volatility (%) over the recent window, or null. */
  volatilityPct: number | null;
  /** Volatility regime derived from {@link volatilityPct}. */
  regime: MarketRegime;
}

function pct(a: number, b: number): number {
  return ((a - b) / b) * 100;
}

/**
 * Annualized realized volatility (%) from the last `lookback` daily returns —
 * the regime gauge. Null without enough history. Sample stdev × √365 × 100.
 */
export function realizedVolatilityPct(closes: number[], lookback = 30): number | null {
  if (closes.length < lookback + 1) return null;
  const rets: number[] = [];
  for (let i = closes.length - lookback; i < closes.length; i++) {
    const prev = closes[i - 1]!;
    if (prev > 0) rets.push((closes[i]! - prev) / prev);
  }
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

/** Map an action to a target invested fraction; `hold` keeps you in when bullish. */
function actionTarget(action: LongTermAction, prevTarget: number): number {
  switch (action) {
    case 'accumulate':
      return 1; // fully invested on a dip
    case 'trim':
      return 0.5; // half off when overbought
    case 'exit':
      return 0; // flat in a bear regime
    case 'hold':
      // 'hold' only fires in a bull regime → stay invested (or enter if flat).
      return prevTarget > 0 ? prevTarget : 1;
  }
}

/** A buy/sell point on the simulated run (index relative to the window start). */
export interface BacktestMark {
  i: number;
  kind: 'buy' | 'sell';
}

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
  /** Normalized strategy equity curve (starts at 1). */
  equityCurve: number[];
  /** Normalized buy-and-hold equity curve over the same window (starts at 1). */
  holdCurve: number[];
  /** Close prices over the window (for a price line). */
  priceWindow: number[];
  /** Entry/exit markers, indices relative to the window start. */
  marks: BacktestMark[];
  /** Number of days in the measured window. */
  days: number;
}

/**
 * Replay the trend + buy-the-dip model over a daily-close history as a long/flat
 * allocation backtest: each day, recompute the action from the data UP TO that
 * day (look-ahead free) and rebalance to its target (accumulate=100%, trim=50%,
 * exit=0, hold=stay-in), charging `commissionPct` on turnover.
 *
 * `windowDays` measures only the most recent N days (still warming the 200-day
 * trend from the full prior history) — that's how the Simulation tab does
 * "last week / month / year". Returns null without enough history.
 */
export function backtestLongTerm(
  closes: number[],
  params: LongTermParams = DEFAULT_LONG_TERM_PARAMS,
  opts: { commissionPct?: number; windowDays?: number } = {},
): LongTermBacktest | null {
  const minStart = params.trendPeriod;
  if (closes.length <= minStart + 1) return null;
  const start =
    opts.windowDays !== undefined ? Math.max(minStart, closes.length - opts.windowDays) : minStart;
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
  const holdCurve: number[] = [];
  const priceWindow: number[] = [];
  const marks: BacktestMark[] = [];
  const startPrice = closes[start]!;

  for (let i = start; i < closes.length; i++) {
    const price = closes[i]!;
    const action = evaluateLongTerm(closes.slice(0, i + 1), params).action;
    const target = actionTarget(action, targetPrev);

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
        marks.push({ i: i - start, kind: 'buy' });
      } else if (inPosition && target === 0) {
        inPosition = false;
        if (cash + units * price > entryEquity) wins++;
        marks.push({ i: i - start, kind: 'sell' });
      }
    }
    targetPrev = target;

    const eq = cash + units * price;
    equityCurve.push(eq);
    holdCurve.push(price / startPrice);
    priceWindow.push(price);
    if (units > 0) investedDays++;
    if (eq > peak) peak = eq;
    const dd = (eq - peak) / peak;
    if (dd < maxDD) maxDD = dd;
  }

  const days = closes.length - start;
  const finalEq = equityCurve[equityCurve.length - 1] ?? 1;
  return {
    totalReturnPct: (finalEq - 1) * 100,
    buyHoldReturnPct: pct(closes[closes.length - 1]!, startPrice),
    maxDrawdownPct: Math.abs(maxDD) * 100,
    exposurePct: (investedDays / days) * 100,
    trades,
    winRatePct: trades > 0 ? (wins / trades) * 100 : 0,
    equityCurve,
    holdCurve,
    priceWindow,
    marks,
    days,
  };
}

/**
 * Evaluate the trend + buy-the-dip model over `closes` (oldest-first daily
 * closes). Degrades to HOLD with a clear reason when history is too short.
 *
 * The base read is trend (200-day SMA) + RSI. When a live {@link LongTermContext}
 * carries the market Fear & Greed index, a sentiment overlay nudges an otherwise
 * neutral HOLD in a bull regime — "be greedy when others are fearful": extreme
 * market fear during an uptrend leans toward ACCUMULATE, extreme greed leans
 * toward TRIM. A volatile tape demands a stronger RSI lean before the overlay
 * fires (don't act on sentiment alone in chop). Clear trend extremes and a broken
 * trend (EXIT) are never overridden. With no context (e.g. backtests) the overlay
 * is inert, so the base strategy stays pure and look-ahead free.
 */
export function evaluateLongTerm(
  closes: number[],
  params: LongTermParams = DEFAULT_LONG_TERM_PARAMS,
  context: LongTermContext = {},
): LongTermAssessment {
  const price = closes.length > 0 ? closes[closes.length - 1]! : null;
  const trendSma = sma(closes, params.trendPeriod);
  const fastSma = sma(closes, params.fastPeriod);
  const r = rsi(closes, params.rsiPeriod);
  const pctFromTrend = price !== null && trendSma !== null ? pct(price, trendSma) : null;
  const bull = price !== null && trendSma !== null ? price >= trendSma : false;
  const volatilityPct = realizedVolatilityPct(closes, params.volLookback);
  const regime: MarketRegime =
    volatilityPct !== null && volatilityPct >= params.volatileThresholdPct ? 'volatile' : 'calm';

  const base = {
    priceUsd: price,
    fastSma,
    trendSma,
    rsi: r,
    pctFromTrend,
    bull,
    volatilityPct,
    regime,
  };

  if (price === null || trendSma === null || r === null) {
    return {
      ...base,
      action: 'hold',
      rationale: 'Insufficient price history for a long-term read.',
    };
  }

  const above = pctFromTrend! >= 0;
  const trendWord = `${Math.abs(pctFromTrend!).toFixed(0)}% ${above ? 'above' : 'below'} its ${params.trendPeriod}-day average`;

  // Base trend + buy-the-dip read.
  let action: LongTermAction;
  let rationale: string;
  if (!bull) {
    action = 'exit';
    rationale = `Long-term trend broken — price is ${trendWord} (RSI ${r.toFixed(0)}). Reduce / stay out until it reclaims the trend.`;
  } else if (r >= params.rsiOverbought) {
    action = 'trim';
    rationale = `Uptrend but overbought — RSI ${r.toFixed(0)} ≥ ${params.rsiOverbought}, ${trendWord}. Trim into strength.`;
  } else if (r <= params.rsiOversold) {
    action = 'accumulate';
    rationale = `Uptrend pullback — RSI ${r.toFixed(0)} ≤ ${params.rsiOversold} while ${trendWord}. A dip to accumulate.`;
  } else {
    action = 'hold';
    rationale = `Healthy uptrend — ${trendWord}, RSI ${r.toFixed(0)} (neutral). Hold.`;
  }

  // Market Fear & Greed overlay — only nudges a neutral HOLD inside a bull regime.
  const fg = context.fearGreed;
  if (bull && action === 'hold' && typeof fg === 'number') {
    const volNote = regime === 'volatile' ? ' Volatile tape — scale in/out gradually.' : '';
    const greedRsi = regime === 'volatile' ? 60 : 55; // stronger lean required in chop
    const fearRsi = regime === 'volatile' ? 45 : 50;
    if (fg >= 75 && r >= greedRsi) {
      action = 'trim';
      rationale = `Market in extreme greed (Fear & Greed ${fg}) and getting extended — RSI ${r.toFixed(0)}, ${trendWord}. Trim into the froth.${volNote}`;
    } else if (fg <= 25 && r <= fearRsi) {
      action = 'accumulate';
      rationale = `Market in extreme fear (Fear & Greed ${fg}) within an uptrend — RSI ${r.toFixed(0)}, ${trendWord}. Be greedy when others are fearful: accumulate.${volNote}`;
    }
  }

  return { ...base, action, rationale };
}
