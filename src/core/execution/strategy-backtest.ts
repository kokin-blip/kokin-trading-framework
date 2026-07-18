/**
 * Strategy backtest — Phase B of the algorithm refinement (vault note 17). Pure
 * (CLAUDE.md §2). Replays four portfolio strategies over the SAME real daily
 * closes so they're directly comparable, look-ahead-free, and reports risk-
 * adjusted metrics (Sortino/Calmar/max-drawdown) — the honest scoreboard for
 * "does the signal tilt actually beat passive + buy-and-hold?".
 *
 *  - hold     : buy the base mix once, never touch it (the do-nothing benchmark).
 *  - passive  : rebalance back to the base mix every N days (constant-mix).
 *  - signal   : every N days, re-read each asset from the data UP TO that day,
 *               tilt the base targets ({@link tiltTargets}), rebalance to that —
 *               raising cash when the reads turn defensive.
 *  - momentum : every N days, rebuild targets from absolute momentum, relative
 *               risk-adjusted momentum, and volatility scaling.
 *  - voltarget: every N days, scale the base mix's total exposure to hit a target
 *               portfolio volatility (raise cash when hot), with an absolute trend
 *               gate — the strongest-evidenced risk-adjusted lever (vault note 25).
 *  - trendvol : momentum's weights scaled by voltarget's exposure — the research-
 *               backed pairing: trend/momentum picks WHAT to hold, vol targeting
 *               sizes HOW MUCH is invested (both deep-research reports converge
 *               on this combo as the solo-builder default).
 *
 * The per-asset read is INJECTED (`evalSignal`) so this engine never imports the
 * market module — it stays trivially testable with a stub.
 */

import { momentumTargets, type MomentumConfig } from './momentum';
import { volTargetTargets, type VolTargetConfig } from './vol-target';
import { tiltTargets, type AssetSignal, type TiltConfig, DEFAULT_TILT_CONFIG } from './signal-tilt';
import {
  DEFAULT_TRADE_COST_CONFIG,
  estimateTradeCost,
  type TradeCostConfig,
} from './trade-costs';
import { deflatedSharpe, moments, periodSharpe, probabilisticSharpe } from './significance';
import { walkForwardSelection, type WalkForwardResult } from './walk-forward';
import type { DecisionMarketDataset } from './market-bars';

/** A point on a strategy's equity curve. */
export interface EquityPoint {
  /** Index into the tradeable window (0-based). */
  t: number;
  value: number;
}

/** Risk/return metrics derived from an equity curve. */
export interface StrategyMetrics {
  totalReturnPct: number;
  annualizedReturnPct: number;
  /** Worst peak-to-trough drop, percent (≤ 0). */
  maxDrawdownPct: number;
  /** Annualized volatility of daily returns, percent. */
  volatilityPct: number;
  /** Annualized Sharpe (mean ÷ σ of daily returns, rf = 0); null when σ is 0. */
  sharpe: number | null;
  /** Annualized return ÷ downside deviation; null when there's no downside. */
  sortino: number | null;
  /** Annualized return ÷ |max drawdown|; null when there's no drawdown. */
  calmar: number | null;
}

export interface StrategyCostSummary {
  /** Total dollars moved across all allocation/rebalance events. */
  turnoverUsd: number;
  /** Total estimated fees/spread/slippage charged to the equity curve. */
  totalCostUsd: number;
  /** Cost as percent of the starting notional. */
  costPctOfStart: number;
  /** Number of allocation/rebalance events charged. */
  events: number;
}

export interface TrackResult {
  equity: EquityPoint[];
  metrics: StrategyMetrics;
  costs: StrategyCostSummary;
}

export type SignificanceVerdict = 'significant' | 'inconclusive' | 'no_edge' | 'insufficient_data';

/**
 * Is the leading active strategy a real edge, or the luckiest of the tracks we raced?
 * PSR asks "is its true Sharpe > 0?"; DSR deflates that for having searched N tracks.
 */
export interface SignificanceReport {
  /** Number of active strategies raced (hold is the benchmark, not counted). */
  trials: number;
  /** Return observations the test used. */
  sampleDays: number;
  /** Best active track by Sharpe. */
  leader: string;
  /** Leader's annualized Sharpe (display). */
  leaderSharpe: number | null;
  /** Probabilistic Sharpe: P(true Sharpe > 0). */
  psr: number | null;
  /** Deflated Sharpe: P(leader beats the field's search luck). */
  dsr: number | null;
  verdict: SignificanceVerdict;
  /** Plain-English one-liner for the UI. */
  note: string;
}

export interface StrategyBacktestResult {
  hold: TrackResult;
  passive: TrackResult;
  signal: TrackResult;
  momentum: TrackResult;
  voltarget: TrackResult;
  /** Momentum weights × vol-target exposure — the combined trend+vol strategy. */
  trendvol: TrackResult;
  /** Overfitting/multiple-testing check on the leading active strategy. */
  significance: SignificanceReport;
  /** Out-of-sample test: does adaptively picking the leader beat holding/passive? */
  walkForward: WalkForwardResult;
  /** Assets actually used (those with enough aligned history). */
  assets: string[];
  /** Tradeable days measured (after warmup). */
  days: number;
  rebalanceEveryDays: number;
}

export interface DecisionStrategyBacktestResult extends StrategyBacktestResult {
  executionModel: 'next_open' | 'next_close_conservative';
  datasetHash: string;
}

/** The injected per-asset read at a point in time (null = not enough data yet). */
export type SignalEvaluator = (
  closes: number[],
) => { action: AssetSignal['action']; rsi: number | null; regime: AssetSignal['regime'] } | null;

export interface StrategyBacktestOptions {
  /** Days of leading history reserved for indicator warmup (e.g. the 200-day SMA). */
  warmup: number;
  rebalanceEveryDays: number;
  /** Round-trip cost per unit turnover, percent (default 0.1%). */
  commissionPct?: number;
  /** Preferred cost model: exchange fee + spread + slippage in basis points. */
  tradeCosts?: TradeCostConfig;
  tilt?: TiltConfig;
  momentum?: MomentumConfig;
  volTarget?: VolTargetConfig;
  /**
   * APR (%) accrued daily on each book's CASH sleeve (e.g. ~4 for USDC
   * rewards). Defaults to 0 — the conservative "idle cash earns nothing"
   * assumption. Applied to every track equally, so fully-invested tracks are
   * unaffected and defensive tracks are only credited for cash they hold.
   */
  cashAprPct?: number;
  /**
   * Optional per-day exposure multiplier applied to the voltarget and trendvol
   * exposure at each rebalance (research seam — e.g. a Fear & Greed contrarian
   * overlay). Indexed like the ALIGNED close series (length L, oldest first);
   * missing/out-of-range days default to 1. Total invested weight stays ≤ 1.
   */
  exposureScale?: number[];
  /**
   * Optional prices at the next eligible execution point, normally the next
   * UTC bar's open. Signals still observe only `closesById`.
   */
  executionPricesById?: Record<string, number[]>;
  /** Total registered strategy/parameter trials represented by this research family. */
  trialCount?: number;
  /** Per-asset read for the signal track; same fn applied to each asset's closes. */
  evalSignal: SignalEvaluator;
}

const YEAR = 365;
const START_VALUE = 10_000;

const EMPTY_COSTS: StrategyCostSummary = {
  turnoverUsd: 0,
  totalCostUsd: 0,
  costPctOfStart: 0,
  events: 0,
};

function resolveTradeCosts(opts: StrategyBacktestOptions): TradeCostConfig {
  if (opts.tradeCosts) return opts.tradeCosts;
  if (opts.commissionPct !== undefined) {
    return {
      feeBps: Math.max(0, opts.commissionPct) * 100,
      spreadBps: 0,
      slippageBps: 0,
      minUsefulTradeUsd: DEFAULT_TRADE_COST_CONFIG.minUsefulTradeUsd,
    };
  }
  return DEFAULT_TRADE_COST_CONFIG;
}

function normalize(targets: { assetId: string; weight: number }[]): Map<string, number> {
  const sum = targets.reduce((s, t) => s + Math.max(0, t.weight), 0);
  const m = new Map<string, number>();
  if (sum <= 0) return m;
  for (const t of targets) if (t.weight > 0) m.set(t.assetId, t.weight / sum);
  return m;
}

/** Value a {cash, units} book at day `i`. */
function bookValue(cash: number, units: Map<string, number>, prices: Map<string, number>): number {
  let v = cash;
  for (const [id, u] of units) v += u * (prices.get(id) ?? 0);
  return v;
}

/** Rebalance the book to `weights` (summing ≤ 1; remainder → cash), charging commission. */
function rebalance(
  cash: number,
  units: Map<string, number>,
  prices: Map<string, number>,
  weights: Map<string, number>,
  tradeCosts: TradeCostConfig,
): { cash: number; units: Map<string, number>; turnoverUsd: number; costUsd: number } {
  const v = bookValue(cash, units, prices);
  if (v <= 0) return { cash, units, turnoverUsd: 0, costUsd: 0 };
  let turnover = 0;
  let cost = 0;
  for (const [id, price] of prices) {
    const oldVal = (units.get(id) ?? 0) * price;
    const newVal = (weights.get(id) ?? 0) * v;
    const amountUsd = Math.abs(newVal - oldVal);
    turnover += amountUsd;
    if (amountUsd > 0) {
      cost += estimateTradeCost(
        {
          assetId: id,
          symbol: id,
          side: newVal >= oldVal ? 'buy' : 'sell',
          amountUsd,
        },
        tradeCosts,
      ).totalCostUsd;
    }
  }
  const vAfter = Math.max(0, v - cost);

  const newUnits = new Map<string, number>();
  for (const [id, price] of prices) {
    if (price > 0) newUnits.set(id, ((weights.get(id) ?? 0) * vAfter) / price);
  }
  const invested = [...weights.values()].reduce((s, w) => s + w, 0);
  return { cash: Math.max(0, (1 - invested) * vAfter), units: newUnits, turnoverUsd: turnover, costUsd: cost };
}

function addCost(
  costs: StrategyCostSummary,
  event: { turnoverUsd: number; costUsd: number },
): StrategyCostSummary {
  const turnoverUsd = costs.turnoverUsd + event.turnoverUsd;
  const totalCostUsd = costs.totalCostUsd + event.costUsd;
  return {
    turnoverUsd,
    totalCostUsd,
    costPctOfStart: (totalCostUsd / START_VALUE) * 100,
    events: costs.events + (event.turnoverUsd > 0 ? 1 : 0),
  };
}

function metricsFrom(equity: EquityPoint[]): StrategyMetrics {
  const zero: StrategyMetrics = {
    totalReturnPct: 0,
    annualizedReturnPct: 0,
    maxDrawdownPct: 0,
    volatilityPct: 0,
    sharpe: null,
    sortino: null,
    calmar: null,
  };
  if (equity.length < 2) return zero;
  const first = equity[0]!.value;
  const last = equity[equity.length - 1]!.value;
  if (first <= 0) return zero;

  const rets: number[] = [];
  let peak = first;
  let maxDd = 0;
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1]!.value;
    const cur = equity[i]!.value;
    if (prev > 0) rets.push(cur / prev - 1);
    if (cur > peak) peak = cur;
    if (peak > 0) maxDd = Math.min(maxDd, (cur - peak) / peak);
  }
  const nDays = equity.length - 1;
  const totalReturn = last / first - 1;
  const annReturn = Math.pow(last / first, YEAR / nDays) - 1;

  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length;
  const sd = Math.sqrt(variance);
  const vol = sd * Math.sqrt(YEAR);
  const downside = rets.filter((r) => r < 0);
  const dd =
    downside.length > 0
      ? Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length) * Math.sqrt(YEAR)
      : 0;

  return {
    totalReturnPct: totalReturn * 100,
    annualizedReturnPct: annReturn * 100,
    maxDrawdownPct: maxDd * 100,
    volatilityPct: vol * 100,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(YEAR) : null,
    sortino: dd > 0 ? annReturn / dd : null,
    calmar: maxDd < 0 ? annReturn / Math.abs(maxDd) : null,
  };
}

function equityReturns(equity: EquityPoint[]): number[] {
  const rets: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1]!.value;
    if (prev > 0) rets.push(equity[i]!.value / prev - 1);
  }
  return rets;
}

const NO_SIGNIFICANCE: SignificanceReport = {
  trials: 0,
  sampleDays: 0,
  leader: 'passive',
  leaderSharpe: null,
  psr: null,
  dsr: null,
  verdict: 'insufficient_data',
  note: 'Not enough history to test whether any strategy beats the field.',
};

/** ~60 daily returns is the floor for a Sharpe significance read worth reporting. */
const MIN_SIGNIFICANCE_DAYS = 60;

const NO_WALK_FORWARD = walkForwardSelection({}, { passive: [], hold: [] });

/**
 * Overfitting check on the ACTIVE tracks (hold excluded — it's the benchmark, not a
 * searched strategy). Finds the leader by per-day Sharpe, then reports PSR (edge > 0?)
 * and the Deflated Sharpe (edge beats the luckiest of `trials` tracks?).
 */
function computeSignificance(
  tracks: Record<string, EquityPoint[]>,
  registeredTrialCount?: number,
): SignificanceReport {
  const entries = Object.entries(tracks).map(([name, eq]) => {
    const rets = equityReturns(eq);
    return { name, rets, sr: periodSharpe(rets) };
  });
  const rated = entries.filter((e): e is typeof e & { sr: number } => e.sr !== null);
  if (rated.length === 0) return { ...NO_SIGNIFICANCE, trials: entries.length };

  const trialCount = Math.max(entries.length, Math.floor(registeredTrialCount ?? entries.length));
  const trialSharpes = rated.map((e) => e.sr);
  while (trialSharpes.length < trialCount) trialSharpes.push(0);
  const leader = rated.reduce((best, e) => (e.sr > best.sr ? e : best));
  const sampleDays = leader.rets.length;
  const leaderSharpeAnn = leader.sr * Math.sqrt(YEAR);
  const { skew, kurt } = moments(leader.rets);
  const psr = probabilisticSharpe(leader.sr, sampleDays, skew, kurt, 0);
  const dsr = deflatedSharpe(leader.sr, sampleDays, skew, kurt, trialSharpes);

  const base = {
    trials: trialCount,
    sampleDays,
    leader: leader.name,
    leaderSharpe: leaderSharpeAnn,
    psr,
    dsr,
  };
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

  if (sampleDays < MIN_SIGNIFICANCE_DAYS) {
    return {
      ...base,
      verdict: 'insufficient_data',
      note: `Only ${sampleDays}d of history — too short for a trustworthy significance test (need ~${MIN_SIGNIFICANCE_DAYS}+).`,
    };
  }
  if (leader.sr <= 0) {
    return {
      ...base,
      verdict: 'no_edge',
      note: `No track has a positive Sharpe over this ${sampleDays}d window — nothing to call an edge yet.`,
    };
  }
  if (dsr !== null && dsr >= 0.95) {
    return {
      ...base,
      verdict: 'significant',
      note: `"${leader.name}" clears the deflated-Sharpe bar (DSR ${pct(dsr)}): unlikely to be just the luckiest of ${trialCount} registered trials over ${sampleDays}d.`,
    };
  }
  return {
    ...base,
    verdict: 'inconclusive',
    note: `"${leader.name}" leads but isn't yet distinguishable from ${trialCount}-trial search luck (DSR ${pct(dsr)}, need ≥95%). PSR vs 0 is ${pct(psr)}. More out-of-sample time needed.`,
  };
}

/**
 * Run the four tracks over the aligned closes. Assets are trimmed to their
 * shortest common length; the first `warmup` days are skipped so the signal read
 * has a valid trend. Returns equity curves + metrics for hold/passive/signal/
 * momentum.
 */
export function backtestStrategies(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: StrategyBacktestOptions,
): StrategyBacktestResult {
  const tradeCosts = resolveTradeCosts(opts);
  const tiltOpts = opts.tilt ?? DEFAULT_TILT_CONFIG;

  // Use only assets that have history AND a (positive) base weight.
  const baseWeights = normalize(baseTargets);
  const assets = [...baseWeights.keys()].filter((id) => (closesById[id]?.length ?? 0) > 0);
  const empty: TrackResult = { equity: [], metrics: metricsFrom([]), costs: EMPTY_COSTS };
  if (assets.length === 0) {
    return { hold: empty, passive: empty, signal: empty, momentum: empty, voltarget: empty, trendvol: empty, significance: NO_SIGNIFICANCE, walkForward: NO_WALK_FORWARD, assets: [], days: 0, rebalanceEveryDays: opts.rebalanceEveryDays };
  }

  // Align to the shortest series (most recent L closes of each).
  const L = Math.min(...assets.map((id) => closesById[id]!.length));
  const series = new Map<string, number[]>(assets.map((id) => [id, closesById[id]!.slice(-L)]));
  const start = opts.warmup;
  if (L - start < 2) {
    return { hold: empty, passive: empty, signal: empty, momentum: empty, voltarget: empty, trendvol: empty, significance: NO_SIGNIFICANCE, walkForward: NO_WALK_FORWARD, assets, days: Math.max(0, L - start), rebalanceEveryDays: opts.rebalanceEveryDays };
  }

  // Re-normalize base weights over the assets we kept.
  const keptBase = normalize(assets.map((id) => ({ assetId: id, weight: baseWeights.get(id) ?? 0 })));
  const baseTargetList = assets.map((id) => ({ assetId: id, weight: keptBase.get(id) ?? 0 }));

  const closePricesAt = (i: number): Map<string, number> =>
    new Map(assets.map((id) => [id, series.get(id)![i]!]));
  const executionSeries = new Map<string, number[]>(
    assets.map((id) => {
      const supplied = opts.executionPricesById?.[id];
      return [id, supplied?.length === L ? supplied : series.get(id)!];
    }),
  );
  const executionPricesAt = (i: number): Map<string, number> =>
    new Map(assets.map((id) => [id, executionSeries.get(id)![i]!]));

  // Base-mix value index over the full window (starts at 1 on day 0) — the value
  // series the vol-target overlay reads for realized vol + its trend gate. Uses the
  // kept base weights so vol estimation is stable across rebalances.
  const mixIndex: number[] = [];
  for (let j = 0; j < L; j++) {
    let v = 0;
    for (const id of assets) {
      const p0 = series.get(id)![0]!;
      if (p0 > 0) v += (keptBase.get(id) ?? 0) * (series.get(id)![j]! / p0);
    }
    mixIndex.push(v);
  }

  // Initialize all four books fully allocated to the base mix at day `start`.
  const init = () => {
    const cash = START_VALUE;
    const r = rebalance(cash, new Map(), executionPricesAt(start), keptBase, tradeCosts);
    return r;
  };
  const initialCosts = (r: { turnoverUsd: number; costUsd: number }): StrategyCostSummary => ({
    turnoverUsd: r.turnoverUsd,
    totalCostUsd: r.costUsd,
    costPctOfStart: (r.costUsd / START_VALUE) * 100,
    events: r.turnoverUsd > 0 ? 1 : 0,
  });
  const hold = init();
  let passive = init();
  let signal = init();
  let momentum = init();
  let voltarget = init();
  let trendvol = init();
  const holdCosts = initialCosts(hold);
  let passiveCosts = initialCosts(passive);
  let signalCosts = initialCosts(signal);
  let momentumCosts = initialCosts(momentum);
  let voltargetCosts = initialCosts(voltarget);
  let trendvolCosts = initialCosts(trendvol);

  const holdEq: EquityPoint[] = [];
  const passiveEq: EquityPoint[] = [];
  const signalEq: EquityPoint[] = [];
  const momentumEq: EquityPoint[] = [];
  const voltargetEq: EquityPoint[] = [];
  const trendvolEq: EquityPoint[] = [];

  const cashGrowthDaily =
    opts.cashAprPct && opts.cashAprPct > 0 ? Math.pow(1 + opts.cashAprPct / 100, 1 / YEAR) : 1;

  for (let i = start; i < L; i++) {
    const tIdx = i - start;
    const prices = closePricesAt(i);
    const executionPrices = executionPricesAt(i);

    // Accrue yield on each book's cash sleeve (no-op at the default 0% APR).
    if (cashGrowthDaily !== 1 && tIdx > 0) {
      hold.cash *= cashGrowthDaily;
      passive.cash *= cashGrowthDaily;
      signal.cash *= cashGrowthDaily;
      momentum.cash *= cashGrowthDaily;
      voltarget.cash *= cashGrowthDaily;
      trendvol.cash *= cashGrowthDaily;
    }

    // Rebalance on cadence (not on the first day — already allocated).
    if (tIdx > 0 && tIdx % opts.rebalanceEveryDays === 0) {
      passive = rebalance(passive.cash, passive.units, executionPrices, keptBase, tradeCosts);
      passiveCosts = addCost(passiveCosts, passive);

      // A decision made from completed bar D may execute no earlier than the
      // next eligible interval. The execution interval itself is never passed
      // to the signal evaluator.
      const signals: AssetSignal[] = [];
      for (const id of assets) {
        const read = opts.evalSignal(series.get(id)!.slice(0, i));
        if (read) signals.push({ assetId: id, action: read.action, rsi: read.rsi, regime: read.regime });
      }
      const tilted = tiltTargets(baseTargetList, signals, tiltOpts);
      const weights = new Map(tilted.targets.map((t) => [t.assetId, t.weight]));
      signal = rebalance(signal.cash, signal.units, executionPrices, weights, tradeCosts);
      signalCosts = addCost(signalCosts, signal);

      // Momentum: rank/scale from data through the preceding completed bar. If no asset has enough
      // lookback yet, stay with the passive base mix rather than fabricating a
      // defensive read.
      const closesToDate: Record<string, number[]> = {};
      for (const id of assets) closesToDate[id] = series.get(id)!.slice(0, i);
      const mom = momentumTargets(baseTargetList, closesToDate, opts.momentum);
      const momentumWeights =
        mom.stats.length > 0 ? new Map(mom.targets.map((t) => [t.assetId, t.weight])) : keptBase;
      momentum = rebalance(
        momentum.cash,
        momentum.units,
        executionPrices,
        momentumWeights,
        tradeCosts,
      );
      momentumCosts = addCost(momentumCosts, momentum);

      // Vol-target also observes only completed intervals before execution.
      const vt = volTargetTargets(baseTargetList, mixIndex.slice(0, i), opts.volTarget);
      // External exposure modifier (e.g. F&G overlay): scale the vol-target
      // exposure, never past fully invested.
      const scale = Math.max(0, opts.exposureScale?.[i] ?? 1);
      const scaledExposure = Math.min(1, vt.exposure * scale);
      const vtFactor = vt.exposure > 0 ? scaledExposure / vt.exposure : 0;
      const voltargetWeights = new Map(vt.targets.map((t) => [t.assetId, t.weight * vtFactor]));
      voltarget = rebalance(
        voltarget.cash,
        voltarget.units,
        executionPrices,
        voltargetWeights,
        tradeCosts,
      );
      voltargetCosts = addCost(voltargetCosts, voltarget);

      // Trend+Vol combo: momentum decides WHAT to hold, the vol-target exposure
      // decides HOW MUCH is invested. Momentum weights already sum ≤ 1 (its own
      // defensive cash), so scaling by exposure only ever gets more defensive.
      const trendvolWeights = new Map<string, number>();
      for (const [id, w] of momentumWeights) trendvolWeights.set(id, w * scaledExposure);
      trendvol = rebalance(
        trendvol.cash,
        trendvol.units,
        executionPrices,
        trendvolWeights,
        tradeCosts,
      );
      trendvolCosts = addCost(trendvolCosts, trendvol);
    }

    holdEq.push({ t: tIdx, value: bookValue(hold.cash, hold.units, prices) });
    passiveEq.push({ t: tIdx, value: bookValue(passive.cash, passive.units, prices) });
    signalEq.push({ t: tIdx, value: bookValue(signal.cash, signal.units, prices) });
    momentumEq.push({ t: tIdx, value: bookValue(momentum.cash, momentum.units, prices) });
    voltargetEq.push({ t: tIdx, value: bookValue(voltarget.cash, voltarget.units, prices) });
    trendvolEq.push({ t: tIdx, value: bookValue(trendvol.cash, trendvol.units, prices) });
  }

  return {
    hold: { equity: holdEq, metrics: metricsFrom(holdEq), costs: holdCosts },
    passive: { equity: passiveEq, metrics: metricsFrom(passiveEq), costs: passiveCosts },
    signal: { equity: signalEq, metrics: metricsFrom(signalEq), costs: signalCosts },
    momentum: { equity: momentumEq, metrics: metricsFrom(momentumEq), costs: momentumCosts },
    voltarget: { equity: voltargetEq, metrics: metricsFrom(voltargetEq), costs: voltargetCosts },
    trendvol: { equity: trendvolEq, metrics: metricsFrom(trendvolEq), costs: trendvolCosts },
    // Hold is the benchmark, not a searched strategy — deflate over the active tracks only.
    significance: computeSignificance(
      {
        passive: passiveEq,
        signal: signalEq,
        momentum: momentumEq,
        voltarget: voltargetEq,
        trendvol: trendvolEq,
      },
      opts.trialCount,
    ),
    // Out-of-sample: does picking the leader-so-far each period beat holding/passive?
    walkForward: walkForwardSelection(
      {
        passive: equityReturns(passiveEq),
        signal: equityReturns(signalEq),
        momentum: equityReturns(momentumEq),
        voltarget: equityReturns(voltargetEq),
        trendvol: equityReturns(trendvolEq),
      },
      { passive: equityReturns(passiveEq), hold: equityReturns(holdEq) },
    ),
    assets,
    days: L - start,
    rebalanceEveryDays: opts.rebalanceEveryDays,
  };
}

/**
 * Canonical decision entry point. It accepts only a completed, timestamp-aligned
 * dataset and never treats close-only compatibility rows as observed opens.
 */
export function backtestDecisionDataset(
  dataset: DecisionMarketDataset,
  baseTargets: { assetId: string; weight: number }[],
  opts: Omit<StrategyBacktestOptions, 'executionPricesById'>,
): DecisionStrategyBacktestResult {
  const hasObservedOpens = dataset.assets.every((assetId) =>
    (dataset.barsById[assetId] ?? []).every(
      (bar) => (bar.quality ?? 'reported_ohlc') === 'reported_ohlc',
    ),
  );
  const executionModel = hasObservedOpens ? 'next_open' : 'next_close_conservative';
  const result = backtestStrategies(dataset.closesById, baseTargets, {
    ...opts,
    ...(hasObservedOpens ? { executionPricesById: dataset.opensById } : {}),
  });
  return { ...result, executionModel, datasetHash: dataset.report.datasetHash };
}
