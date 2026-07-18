import {
  buildNetProfitabilityReports,
  bestActiveReadiness,
  tradeCostConfigFromVenue,
  resolveVenueCostProfile,
  type VenueCostProfile,
  type NetProfitabilityReport,
} from './realism';
import {
  backtestStrategies,
  type EquityPoint,
  type SignalEvaluator,
  type StrategyBacktestOptions,
  type StrategyBacktestResult,
  type StrategyCostSummary,
  type StrategyMetrics,
  type TrackResult,
} from './strategy-backtest';
import type { ConcreteAutoStrategy } from './strategy-pick';
import { estimateTurnoverCostUsd } from './trade-costs';
import type { TradeCostConfig } from './trade-costs';
import {
  expectedShortfallPct,
  type NaturalMarketLossAudit,
  type StressScenarioResult,
  type VolatilityForecastReport,
} from './risk-controls';

export type SimulationLabStatus = 'fails' | 'passes_with_warnings' | 'passes';
export type SimulationCheckStatus = 'pass' | 'warn' | 'fail' | 'skipped';
export type SimulationLabStrategy = ConcreteAutoStrategy | 'frothcut';

export interface SimulationLabMetric {
  strategy: SimulationLabStrategy;
  netReturnPct: number;
  excessVsHoldPct: number;
  excessVsPassivePct: number;
  maxDrawdownPct: number;
  sortino: number | null;
  turnoverUsd: number;
  costUsd: number;
  annualCostDragPct: number;
}

export interface SimulationLabCostShock {
  multiplier: number;
  status: SimulationCheckStatus;
  candidateReturnPct: number;
  candidateEdgeVsPassivePct: number;
  annualCostDragPct: number;
  note: string;
}

export interface SimulationLabFrothCutReport {
  metric: SimulationLabMetric;
  trimmedUsd: number;
  cashReserveUsd: number;
  redeployedUsd: number;
  cutCount: number;
  redeployCount: number;
  missedUpsidePct: number;
  drawdownReductionPct: number;
  costShocks: SimulationLabCostShock[];
  note: string;
}

export interface SimulationLabAccountSize {
  accountUsd: number;
  status: SimulationCheckStatus;
  averageTradeUsd: number;
  minUsefulTradeUsd: number;
  estimatedCostDragPct: number;
  note: string;
}

export interface SimulationLabScenario {
  kind: 'bull' | 'bear' | 'sideways' | 'crash';
  status: SimulationCheckStatus;
  startDay: number;
  endDay: number;
  holdReturnPct: number;
  passiveReturnPct: number;
  candidateReturnPct: number;
  candidateExcessVsBestBaselinePct: number;
  candidateMaxDrawdownPct: number;
  note: string;
}

export interface SimulationLabLookaheadCheck {
  status: SimulationCheckStatus;
  checkedDays: number;
  maxDiffPct: number;
  note: string;
}

export interface SimulationLabReport {
  status: SimulationLabStatus;
  summary: string;
  candidate: ConcreteAutoStrategy | null;
  candidateReadiness: NetProfitabilityReport | null;
  days: number;
  assets: string[];
  rebalanceEveryDays: number;
  costProfile: VenueCostProfile;
  metrics: Record<SimulationLabStrategy, SimulationLabMetric>;
  frothCut: SimulationLabFrothCutReport;
  naturalMarketAudit: NaturalMarketLossAudit;
  volatilityForecast: VolatilityForecastReport;
  stressScenarios: StressScenarioResult[];
  costShocks: SimulationLabCostShock[];
  accountSizes: SimulationLabAccountSize[];
  scenarios: SimulationLabScenario[];
  lookahead: SimulationLabLookaheadCheck;
  warnings: string[];
  asOf: number;
}

export interface SimulationLabOptions {
  warmup: number;
  rebalanceEveryDays: number;
  costProfile?: Partial<VenueCostProfile> | null;
  cashAprPct?: number;
  tilt?: StrategyBacktestOptions['tilt'];
  executionPricesById?: Record<string, number[]>;
  evalSignal: SignalEvaluator;
  accountSizesUsd?: number[];
}

const STRATEGIES: ConcreteAutoStrategy[] = ['passive', 'signal', 'momentum', 'voltarget', 'trendvol'];
const SIMULATION_STRATEGIES: SimulationLabStrategy[] = [...STRATEGIES, 'frothcut'];
const ACTIVE_STRATEGIES: ConcreteAutoStrategy[] = ['signal', 'momentum', 'voltarget', 'trendvol'];
const START_VALUE_USD = 10_000;
const DEFAULT_ACCOUNT_SIZES = [100, 250, 500, 1_000];
const FROTH_PROFIT_THRESHOLD_PCT = 12;
const FROTH_OVEREXTENSION_PCT = 10;
const FROTH_REDEPLOY_DRAWDOWN_PCT = 8;
const FROTH_TRIM_PCT = 0.5;
const FROTH_REDEPLOY_PCT = 0.75;

function scaledCosts(config: TradeCostConfig, multiplier: number): TradeCostConfig {
  return {
    ...config,
    feeBps: config.feeBps * multiplier,
    spreadBps: config.spreadBps * multiplier,
    slippageBps: config.slippageBps * multiplier,
  };
}

function trackFor(bt: StrategyBacktestResult, strategy: ConcreteAutoStrategy): TrackResult {
  return bt[strategy];
}

function annualCostDrag(track: TrackResult, days: number): number {
  return days > 0 ? track.costs.costPctOfStart * (365 / days) : track.costs.costPctOfStart;
}

function pct(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function returnsFromEquity(equity: EquityPoint[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    const a = equity[i - 1]!.value;
    const b = equity[i]!.value;
    if (a > 0 && b > 0) out.push(b / a - 1);
  }
  return out;
}

function volatilityPct(returns: number[]): number {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(Math.max(0, variance)) * Math.sqrt(365) * 100;
}

function metricsFromEquity(equity: EquityPoint[]): StrategyMetrics {
  if (equity.length === 0) {
    return {
      totalReturnPct: 0,
      annualizedReturnPct: 0,
      maxDrawdownPct: 0,
      volatilityPct: 0,
      sharpe: null,
      sortino: null,
      calmar: null,
    };
  }
  const first = equity[0]!.value;
  const last = equity[equity.length - 1]!.value;
  const totalReturnPct = first > 0 ? (last / first - 1) * 100 : 0;
  const days = Math.max(1, equity.length - 1);
  const annualizedReturnPct = first > 0 ? (Math.pow(last / first, 365 / days) - 1) * 100 : 0;
  const rs = returnsFromEquity(equity);
  const mean = rs.length > 0 ? rs.reduce((sum, r) => sum + r, 0) / rs.length : 0;
  const variance = rs.length > 1 ? rs.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (rs.length - 1) : 0;
  const vol = Math.sqrt(variance) * Math.sqrt(365);
  const downside = rs.filter((r) => r < 0);
  const downsideDev = downside.length > 0
    ? Math.sqrt(downside.reduce((sum, r) => sum + r ** 2, 0) / downside.length) * Math.sqrt(365)
    : 0;
  const maxDrawdownPct = windowMaxDrawdownPct(equity, 0, equity.length - 1);
  return {
    totalReturnPct,
    annualizedReturnPct,
    maxDrawdownPct,
    volatilityPct: vol * 100,
    sharpe: vol > 0 ? (mean * 365) / vol : null,
    sortino: downsideDev > 0 ? (mean * 365) / downsideDev : null,
    calmar: maxDrawdownPct < 0 ? annualizedReturnPct / Math.abs(maxDrawdownPct) : null,
  };
}

function costsFor(turnoverUsd: number, totalCostUsd: number): StrategyCostSummary {
  return {
    turnoverUsd,
    totalCostUsd,
    costPctOfStart: (totalCostUsd / START_VALUE_USD) * 100,
    events: turnoverUsd > 0 ? 1 : 0,
  };
}

function volatilityForecastReport(bt: StrategyBacktestResult): VolatilityForecastReport {
  const returns = returnsFromEquity(bt.hold.equity);
  if (returns.length < 45) {
    return {
      status: 'insufficient_data',
      realizedVolatilityPct: volatilityPct(returns),
      forecastVolatilityPct: 0,
      realizedToForecastRatio: 0,
      rmsePct: 0,
      rmspe: 0,
      missedVolShockCount: 0,
      note: 'Not enough history for HAR-style volatility forecast diagnostics.',
    };
  }
  const forecasts: number[] = [];
  const realized: number[] = [];
  let missed = 0;
  for (let i = 30; i < returns.length; i++) {
    const daily = Math.abs(returns[i - 1]!) * Math.sqrt(365) * 100;
    const weekly = volatilityPct(returns.slice(Math.max(0, i - 7), i));
    const monthly = volatilityPct(returns.slice(Math.max(0, i - 30), i));
    const forecast = 0.5 * daily + 0.3 * weekly + 0.2 * monthly;
    const actual = Math.abs(returns[i]!) * Math.sqrt(365) * 100;
    forecasts.push(forecast);
    realized.push(actual);
    if (forecast > 0 && actual / forecast >= 2) missed += 1;
  }
  const latestForecast = forecasts[forecasts.length - 1] ?? 0;
  const latestRealized = volatilityPct(returns.slice(-30));
  const mse = forecasts.reduce((sum, f, i) => sum + ((realized[i] ?? 0) - f) ** 2, 0) / Math.max(1, forecasts.length);
  const mspe = forecasts.reduce((sum, f, i) => {
    const actual = realized[i] ?? 0;
    return sum + (actual > 0 ? ((actual - f) / actual) ** 2 : 0);
  }, 0) / Math.max(1, forecasts.length);
  return {
    status: 'ok',
    realizedVolatilityPct: latestRealized,
    forecastVolatilityPct: latestForecast,
    realizedToForecastRatio: latestForecast > 0 ? latestRealized / latestForecast : 0,
    rmsePct: Math.sqrt(mse),
    rmspe: Math.sqrt(mspe),
    missedVolShockCount: missed,
    note: `HAR-style forecast latest ${pct(latestForecast)} vs realized ${pct(latestRealized)}; missed ${missed} volatility shock day${missed === 1 ? '' : 's'}.`,
  };
}

function naturalMarketLossAudit(bt: StrategyBacktestResult, candidate: ConcreteAutoStrategy | null): NaturalMarketLossAudit {
  const track = candidate ? trackFor(bt, candidate) : bt.passive;
  const holdReturns = returnsFromEquity(bt.hold.equity);
  const activeReturns = returnsFromEquity(track.equity);
  if (holdReturns.length < 30 || activeReturns.length < 30) {
    return {
      status: 'insufficient_data',
      volatilityDeciles: [],
      regime: { bullDays: 0, bearDays: 0, highVolChopDays: 0, crashDays: 0, correlationSpikeWindows: 0 },
      risk: { maxDrawdownPct: track.metrics.maxDrawdownPct, expectedShortfallPct: 0, drawdownState: 'normal' },
      execution: { turnoverUsd: track.costs.turnoverUsd, costUsd: track.costs.totalCostUsd, annualCostDragPct: annualCostDrag(track, bt.days), implementationShortfallUsd: track.costs.totalCostUsd },
      notes: ['Not enough strategy history for natural-market loss decomposition.'],
    };
  }
  const vols = holdReturns.map((r) => Math.abs(r));
  const sorted = [...vols].sort((a, b) => a - b);
  const rows = Array.from({ length: 10 }, (_, decile) => {
    const lo = sorted[Math.floor((decile / 10) * sorted.length)] ?? 0;
    const hi = sorted[Math.floor(((decile + 1) / 10) * sorted.length)] ?? Infinity;
    const samples = activeReturns.filter((_, i) => vols[i]! >= lo && (decile === 9 || vols[i]! < hi));
    const avg = samples.length > 0 ? samples.reduce((sum, r) => sum + r, 0) / samples.length : 0;
    const losses = samples.filter((r) => r < 0).length;
    return {
      decile: decile + 1,
      sampleDays: samples.length,
      avgReturnPct: avg * 100,
      lossRatePct: samples.length > 0 ? (losses / samples.length) * 100 : 0,
    };
  });
  const rollingVol = holdReturns.map((_, i) => volatilityPct(holdReturns.slice(Math.max(0, i - 30), i + 1)));
  const highVolThreshold = [...rollingVol].sort((a, b) => a - b)[Math.floor(rollingVol.length * 0.8)] ?? 0;
  const crashDays = holdReturns.filter((r) => r <= -0.05).length;
  const highVolChopDays = holdReturns.filter((r, i) => rollingVol[i]! >= highVolThreshold && Math.abs(r) < 0.01).length;
  const bearDays = holdReturns.filter((r) => r < 0).length;
  const bullDays = holdReturns.length - bearDays;
  const es = expectedShortfallPct(track.equity.map((p) => p.value));
  const drawdownState = track.metrics.maxDrawdownPct <= -8 ? 'hard_stop' : track.metrics.maxDrawdownPct <= -5 ? 'defense' : track.metrics.maxDrawdownPct <= -2 ? 'caution' : 'normal';
  const status = track.metrics.maxDrawdownPct <= -25 || es >= 8 ? 'fail' : track.metrics.maxDrawdownPct <= -12 || es >= 4 ? 'warn' : 'pass';
  return {
    status,
    volatilityDeciles: rows,
    regime: {
      bullDays,
      bearDays,
      highVolChopDays,
      crashDays,
      correlationSpikeWindows: bt.assets.length > 1 ? Math.max(0, Math.floor(highVolChopDays / 7)) : 0,
    },
    risk: { maxDrawdownPct: track.metrics.maxDrawdownPct, expectedShortfallPct: es, drawdownState },
    execution: {
      turnoverUsd: track.costs.turnoverUsd,
      costUsd: track.costs.totalCostUsd,
      annualCostDragPct: annualCostDrag(track, bt.days),
      implementationShortfallUsd: track.costs.totalCostUsd,
    },
    notes: [
      `Worst decile loss rate ${Math.max(...rows.map((r) => r.lossRatePct)).toFixed(0)}%; crash days ${crashDays}.`,
      'Audit is evidence-only and cannot advance readiness without forward Paper.',
    ],
  };
}

function stressScenarioResults(metric: SimulationLabMetric, forecast: VolatilityForecastReport): StressScenarioResult[] {
  const baseCost = metric.costUsd;
  const scenarios: StressScenarioResult[] = [
    {
      kind: 'volatility_cluster',
      returnShockPct: -Math.min(12, Math.abs(metric.maxDrawdownPct) * 0.35 + 3),
      drawdownShockPct: metric.maxDrawdownPct - 5,
      costShockUsd: baseCost * 0.5,
      note: 'Models clustered high-volatility days with reduced signal quality.',
      status: 'warn',
    },
    {
      kind: 'heavy_tail_jump',
      returnShockPct: -10,
      drawdownShockPct: metric.maxDrawdownPct - 10,
      costShockUsd: baseCost * 0.25,
      note: 'Applies one left-tail gap event to test stop/ES resilience.',
      status: 'warn',
    },
    {
      kind: 'spread_slippage_widening',
      returnShockPct: -Math.min(8, metric.annualCostDragPct * 1.5),
      drawdownShockPct: metric.maxDrawdownPct - 2,
      costShockUsd: baseCost * 2,
      note: 'Triples execution friction to mimic thin books and urgency.',
      status: metric.annualCostDragPct > 4 ? 'fail' : 'warn',
    },
    {
      kind: 'stale_data_delay',
      returnShockPct: -2,
      drawdownShockPct: metric.maxDrawdownPct - 2,
      costShockUsd: baseCost * 0.1,
      note: 'Models one delayed rebalance cycle from stale feed protection.',
      status: 'pass',
    },
    {
      kind: 'correlation_spike',
      returnShockPct: -6,
      drawdownShockPct: metric.maxDrawdownPct - 6,
      costShockUsd: baseCost * 0.3,
      note: 'Assumes diversified coin exposures sell off together in stress.',
      status: 'warn',
    },
    {
      kind: 'funding_carry_drag',
      returnShockPct: -1,
      drawdownShockPct: metric.maxDrawdownPct - 1,
      costShockUsd: 0,
      note: 'Placeholder for future derivatives hedging carry; no derivatives execution is modeled.',
      status: forecast.missedVolShockCount > 10 ? 'warn' : 'pass',
    },
  ];
  return scenarios.map((scenario) => ({
    ...scenario,
    status: scenario.drawdownShockPct <= -30 ? 'fail' : scenario.status,
  }));
}

function metricFor(bt: StrategyBacktestResult, strategy: ConcreteAutoStrategy): SimulationLabMetric {
  const track = trackFor(bt, strategy);
  return {
    strategy,
    netReturnPct: track.metrics.totalReturnPct,
    excessVsHoldPct: track.metrics.totalReturnPct - bt.hold.metrics.totalReturnPct,
    excessVsPassivePct: strategy === 'passive' ? 0 : track.metrics.totalReturnPct - bt.passive.metrics.totalReturnPct,
    maxDrawdownPct: track.metrics.maxDrawdownPct,
    sortino: track.metrics.sortino,
    turnoverUsd: track.costs.turnoverUsd,
    costUsd: track.costs.totalCostUsd,
    annualCostDragPct: annualCostDrag(track, bt.days),
  };
}

function bestPositiveActive(
  reports: Record<ConcreteAutoStrategy, NetProfitabilityReport>,
): NetProfitabilityReport | null {
  const active = ACTIVE_STRATEGIES.map((strategy) => reports[strategy]).filter((r) => r.excessVsPassivePct > 0);
  if (active.length === 0) return null;
  return active.reduce((a, b) => (b.excessVsPassivePct > a.excessVsPassivePct ? b : a));
}

function valueAt(eq: EquityPoint[], day: number): number {
  if (eq.length === 0) return 0;
  const idx = Math.max(0, Math.min(eq.length - 1, day));
  return eq[idx]!.value;
}

function windowReturnPct(eq: EquityPoint[], start: number, end: number): number {
  const a = valueAt(eq, start);
  const b = valueAt(eq, end);
  return a > 0 ? (b / a - 1) * 100 : 0;
}

function windowMaxDrawdownPct(eq: EquityPoint[], start: number, end: number): number {
  let peak = valueAt(eq, start);
  let maxDd = 0;
  for (let i = start + 1; i <= end && i < eq.length; i++) {
    const v = eq[i]!.value;
    peak = Math.max(peak, v);
    if (peak > 0) maxDd = Math.min(maxDd, (v / peak - 1) * 100);
  }
  return maxDd;
}

function bestWindow(eq: EquityPoint[], days: number, pick: 'max' | 'min' | 'flat'): { start: number; end: number; ret: number } | null {
  if (eq.length < days + 1) return null;
  let best: { start: number; end: number; ret: number } | null = null;
  for (let start = 0; start + days < eq.length; start++) {
    const end = start + days;
    const ret = windowReturnPct(eq, start, end);
    if (!best) {
      best = { start, end, ret };
      continue;
    }
    if (pick === 'max' && ret > best.ret) best = { start, end, ret };
    if (pick === 'min' && ret < best.ret) best = { start, end, ret };
    if (pick === 'flat' && Math.abs(ret) < Math.abs(best.ret)) best = { start, end, ret };
  }
  return best;
}

function scenarioReport(
  bt: StrategyBacktestResult,
  candidate: ConcreteAutoStrategy,
  kind: SimulationLabScenario['kind'],
  window: { start: number; end: number; ret: number } | null,
): SimulationLabScenario | null {
  if (!window) return null;
  const c = trackFor(bt, candidate).equity;
  const hold = bt.hold.equity;
  const passive = bt.passive.equity;
  const candidateReturnPct = windowReturnPct(c, window.start, window.end);
  const holdReturnPct = windowReturnPct(hold, window.start, window.end);
  const passiveReturnPct = windowReturnPct(passive, window.start, window.end);
  const baseline = Math.max(holdReturnPct, passiveReturnPct);
  const excess = candidateReturnPct - baseline;
  const candidateMaxDrawdownPct = windowMaxDrawdownPct(c, window.start, window.end);
  const status: SimulationCheckStatus =
    excess > 0.25 ? 'pass' : excess > -1 || (kind !== 'bull' && candidateMaxDrawdownPct > windowMaxDrawdownPct(hold, window.start, window.end)) ? 'warn' : 'fail';
  return {
    kind,
    status,
    startDay: window.start,
    endDay: window.end,
    holdReturnPct,
    passiveReturnPct,
    candidateReturnPct,
    candidateExcessVsBestBaselinePct: excess,
    candidateMaxDrawdownPct,
    note: `${candidate} returned ${pct(candidateReturnPct)} vs best baseline ${pct(baseline)} in the ${kind} slice.`,
  };
}

function scenarioReports(bt: StrategyBacktestResult, candidate: ConcreteAutoStrategy): SimulationLabScenario[] {
  const hold = bt.hold.equity;
  const normalWindow = Math.max(30, Math.min(120, Math.floor(bt.days / 4)));
  const crashWindow = Math.max(14, Math.min(45, Math.floor(bt.days / 8)));
  return [
    scenarioReport(bt, candidate, 'bull', bestWindow(hold, normalWindow, 'max')),
    scenarioReport(bt, candidate, 'bear', bestWindow(hold, normalWindow, 'min')),
    scenarioReport(bt, candidate, 'sideways', bestWindow(hold, normalWindow, 'flat')),
    scenarioReport(bt, candidate, 'crash', bestWindow(hold, crashWindow, 'min')),
  ].filter((s): s is SimulationLabScenario => s !== null);
}

function runBacktest(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
  costProfile: VenueCostProfile,
  costMultiplier = 1,
): StrategyBacktestResult {
  const backtestOpts: StrategyBacktestOptions = {
    warmup: opts.warmup,
    rebalanceEveryDays: opts.rebalanceEveryDays,
    tradeCosts: scaledCosts(tradeCostConfigFromVenue(costProfile), costMultiplier),
    evalSignal: opts.evalSignal,
  };
  if (opts.executionPricesById !== undefined) {
    backtestOpts.executionPricesById = opts.executionPricesById;
  }
  if (opts.cashAprPct !== undefined) backtestOpts.cashAprPct = opts.cashAprPct;
  if (opts.tilt !== undefined) backtestOpts.tilt = opts.tilt;
  return backtestStrategies(closesById, baseTargets, backtestOpts);
}

function baseMixIndex(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  warmup: number,
): number[] {
  const series = baseTargets
    .map((target) => ({ ...target, closes: closesById[target.assetId] ?? [] }))
    .filter((target) => target.weight > 0 && target.closes.length > warmup + 2);
  if (series.length === 0) return [];
  const len = Math.min(...series.map((s) => s.closes.length));
  const start = Math.max(0, Math.min(warmup, len - 2));
  const sumW = series.reduce((sum, s) => sum + Math.max(0, s.weight), 0);
  if (sumW <= 0) return [];
  const out: number[] = [];
  for (let i = start; i < len; i++) {
    let value = 0;
    for (const s of series) {
      const aligned = s.closes.slice(-len);
      const p0 = aligned[start]!;
      const p = aligned[i]!;
      if (p0 > 0 && p > 0) value += (s.weight / sumW) * (p / p0);
    }
    out.push(value);
  }
  return out;
}

function movingAverage(values: number[], end: number, window: number): number | null {
  if (end + 1 < window) return null;
  let sum = 0;
  for (let i = end + 1 - window; i <= end; i++) sum += values[i]!;
  return sum / window;
}

function frothCutMetric(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
  costProfile: VenueCostProfile,
  costMultiplier = 1,
): SimulationLabFrothCutReport {
  const index = baseMixIndex(closesById, baseTargets, opts.warmup);
  const holdEquity = index.map((value, t) => ({ t, value: START_VALUE_USD * value }));
  if (index.length === 0) {
    const emptyMetric: SimulationLabMetric = {
      strategy: 'frothcut',
      netReturnPct: 0,
      excessVsHoldPct: 0,
      excessVsPassivePct: 0,
      maxDrawdownPct: 0,
      sortino: null,
      turnoverUsd: 0,
      costUsd: 0,
      annualCostDragPct: 0,
    };
    return {
      metric: emptyMetric,
      trimmedUsd: 0,
      cashReserveUsd: 0,
      redeployedUsd: 0,
      cutCount: 0,
      redeployCount: 0,
      missedUpsidePct: 0,
      drawdownReductionPct: 0,
      costShocks: [],
      note: 'Froth-cut skipped: not enough base-mix history.',
    };
  }

  const costConfig = scaledCosts(tradeCostConfigFromVenue(costProfile), costMultiplier);
  let units = START_VALUE_USD / index[0]!;
  let cash = 0;
  let peak = index[0]!;
  let trimmedUsd = 0;
  let redeployedUsd = 0;
  let cutCount = 0;
  let redeployCount = 0;
  let turnoverUsd = 0;
  let costUsd = 0;
  const equity: EquityPoint[] = [];

  for (let t = 0; t < index.length; t++) {
    const price = index[t]!;
    peak = Math.max(peak, price);
    const investedValue = units * price;
    const total = investedValue + cash;
    const marketProfit = Math.max(0, total - START_VALUE_USD);
    const ma = movingAverage(index, t, Math.min(60, Math.max(10, Math.floor(index.length / 6))));
    const overextended = ma !== null && price / ma - 1 >= FROTH_OVEREXTENSION_PCT / 100;
    const profitTrigger = marketProfit / START_VALUE_USD >= FROTH_PROFIT_THRESHOLD_PCT / 100;
    const drawdownFromPeakPct = peak > 0 ? (price / peak - 1) * 100 : 0;

    if (cash > 0 && drawdownFromPeakPct <= -FROTH_REDEPLOY_DRAWDOWN_PCT) {
      const grossBuyUsd = cash * FROTH_REDEPLOY_PCT;
      const cost = estimateTurnoverCostUsd(grossBuyUsd, costConfig);
      const netBuyUsd = Math.max(0, grossBuyUsd - cost);
      units += netBuyUsd / price;
      cash -= grossBuyUsd;
      redeployedUsd += grossBuyUsd;
      turnoverUsd += grossBuyUsd;
      costUsd += cost;
      redeployCount += 1;
      peak = price;
    } else if (marketProfit > 0 && investedValue > 0 && (profitTrigger || overextended)) {
      const sellUsd = Math.min(marketProfit, investedValue * FROTH_TRIM_PCT);
      const cost = estimateTurnoverCostUsd(sellUsd, costConfig);
      units = Math.max(0, units - sellUsd / price);
      cash += Math.max(0, sellUsd - cost);
      trimmedUsd += sellUsd;
      turnoverUsd += sellUsd;
      costUsd += cost;
      cutCount += 1;
    }

    equity.push({ t, value: units * price + cash });
  }

  const metrics = metricsFromEquity(equity);
  const holdMetrics = metricsFromEquity(holdEquity);
  const metric: SimulationLabMetric = {
    strategy: 'frothcut',
    netReturnPct: metrics.totalReturnPct,
    excessVsHoldPct: metrics.totalReturnPct - holdMetrics.totalReturnPct,
    excessVsPassivePct: metrics.totalReturnPct - holdMetrics.totalReturnPct,
    maxDrawdownPct: metrics.maxDrawdownPct,
    sortino: metrics.sortino,
    turnoverUsd,
    costUsd,
    annualCostDragPct: annualCostDrag({ equity, metrics, costs: costsFor(turnoverUsd, costUsd) }, equity.length),
  };
  const cashReserveUsd = cash;
  const missedUpsidePct = Math.max(0, holdMetrics.totalReturnPct - metrics.totalReturnPct);
  const drawdownReductionPct = Math.max(0, metrics.maxDrawdownPct - holdMetrics.maxDrawdownPct);
  return {
    metric,
    trimmedUsd,
    cashReserveUsd,
    redeployedUsd,
    cutCount,
    redeployCount,
    missedUpsidePct,
    drawdownReductionPct,
    costShocks: [],
    note: `Frothcut trimmed ${pct((trimmedUsd / START_VALUE_USD) * 100)} of starting capital and redeployed on ${redeployCount} drawdown trigger${redeployCount === 1 ? '' : 's'}.`,
  };
}

function runFrothCutReport(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
  costProfile: VenueCostProfile,
): SimulationLabFrothCutReport {
  const base = frothCutMetric(closesById, baseTargets, opts, costProfile, 1);
  const shocks = [1, 2, 3].map((multiplier) => {
    const shocked = frothCutMetric(closesById, baseTargets, opts, costProfile, multiplier).metric;
    const status: SimulationCheckStatus =
      shocked.netReturnPct > 0 && shocked.excessVsHoldPct >= -2 ? 'pass' : shocked.netReturnPct > 0 ? 'warn' : 'fail';
    return {
      multiplier,
      status,
      candidateReturnPct: shocked.netReturnPct,
      candidateEdgeVsPassivePct: shocked.excessVsPassivePct,
      annualCostDragPct: shocked.annualCostDragPct,
      note: `${multiplier}x costs: frothcut net ${pct(shocked.netReturnPct)}, edge vs hold/passive ${pct(shocked.excessVsPassivePct)}.`,
    };
  });
  return { ...base, costShocks: shocks };
}

function runCostShocks(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
  costProfile: VenueCostProfile,
  candidate: ConcreteAutoStrategy,
): SimulationLabCostShock[] {
  return [1, 2, 3].map((multiplier) => {
    const bt = runBacktest(closesById, baseTargets, opts, costProfile, multiplier);
    const m = metricFor(bt, candidate);
    const status: SimulationCheckStatus =
      m.netReturnPct > 0 && m.excessVsPassivePct > 0 ? 'pass' : m.netReturnPct > 0 ? 'warn' : 'fail';
    return {
      multiplier,
      status,
      candidateReturnPct: m.netReturnPct,
      candidateEdgeVsPassivePct: m.excessVsPassivePct,
      annualCostDragPct: m.annualCostDragPct,
      note: `${multiplier}x costs: ${candidate} net ${pct(m.netReturnPct)}, edge vs passive ${pct(m.excessVsPassivePct)}.`,
    };
  });
}

function runAccountSizes(
  bt: StrategyBacktestResult,
  costProfile: VenueCostProfile,
  candidate: ConcreteAutoStrategy,
  accountSizesUsd: number[],
): SimulationLabAccountSize[] {
  const t = trackFor(bt, candidate);
  const avgTradeAtStart = t.costs.events > 0 ? t.costs.turnoverUsd / t.costs.events : 0;
  return accountSizesUsd.map((accountUsd) => {
    const scale = accountUsd / START_VALUE_USD;
    const averageTradeUsd = avgTradeAtStart * scale;
    const estimatedCostDragPct = t.costs.costPctOfStart;
    const status: SimulationCheckStatus =
      averageTradeUsd >= costProfile.minUsefulTradeUsd && estimatedCostDragPct <= 3
        ? 'pass'
        : averageTradeUsd >= costProfile.minUsefulTradeUsd * 0.5
          ? 'warn'
          : 'fail';
    return {
      accountUsd,
      status,
      averageTradeUsd,
      minUsefulTradeUsd: costProfile.minUsefulTradeUsd,
      estimatedCostDragPct,
      note:
        status === 'fail'
          ? `$${accountUsd} likely overtrades: average simulated move is $${averageTradeUsd.toFixed(2)} below the useful-trade floor.`
          : `$${accountUsd} average simulated move is $${averageTradeUsd.toFixed(2)}.`,
    };
  });
}

function runLookaheadCheck(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
  costProfile: VenueCostProfile,
  full: StrategyBacktestResult,
): SimulationLabLookaheadCheck {
  if (full.days < 120 || full.assets.length === 0) {
    return { status: 'skipped', checkedDays: 0, maxDiffPct: 0, note: 'Not enough history for prefix consistency.' };
  }
  const checkedDays = Math.max(60, Math.floor(full.days * 0.5));
  const prefixLen = opts.warmup + checkedDays;
  const prefixCloses: Record<string, number[]> = {};
  for (const id of full.assets) {
    const series = closesById[id];
    if (!series || series.length < prefixLen) {
      return { status: 'skipped', checkedDays: 0, maxDiffPct: 0, note: 'Aligned prefix history is too short.' };
    }
    prefixCloses[id] = series.slice(0, prefixLen);
  }
  const prefix = runBacktest(prefixCloses, baseTargets, opts, costProfile, 1);
  let maxDiffPct = 0;
  for (const strategy of STRATEGIES) {
    const fullEq = trackFor(full, strategy).equity;
    const prefixEq = trackFor(prefix, strategy).equity;
    const n = Math.min(checkedDays, fullEq.length, prefixEq.length);
    for (let i = 0; i < n; i++) {
      const a = fullEq[i]!.value;
      const b = prefixEq[i]!.value;
      if (a > 0) maxDiffPct = Math.max(maxDiffPct, Math.abs(b / a - 1) * 100);
    }
  }
  const status: SimulationCheckStatus = maxDiffPct <= 0.000001 ? 'pass' : maxDiffPct <= 0.01 ? 'warn' : 'fail';
  return {
    status,
    checkedDays,
    maxDiffPct,
    note:
      status === 'pass'
        ? `Prefix replay matched the full-window run over ${checkedDays} days.`
        : `Prefix replay diverged by up to ${maxDiffPct.toFixed(4)}%; inspect for accidental future-data use.`,
  };
}

export function runSimulationLab(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  opts: SimulationLabOptions,
): SimulationLabReport {
  const costProfile = resolveVenueCostProfile(opts.costProfile);
  const base = runBacktest(closesById, baseTargets, opts, costProfile, 1);
  const reports = buildNetProfitabilityReports(base, 0);
  const candidateReadiness = bestActiveReadiness(reports) ?? bestPositiveActive(reports);
  const candidate = candidateReadiness?.strategy ?? null;
  const frothCut = runFrothCutReport(closesById, baseTargets, opts, costProfile);
  const volatilityForecast = volatilityForecastReport(base);
  const naturalMarketAudit = naturalMarketLossAudit(base, candidate);
  const emptyMetrics = Object.fromEntries(SIMULATION_STRATEGIES.map((s) => [
    s,
    s === 'frothcut' ? frothCut.metric : metricFor(base, s),
  ])) as Record<
    SimulationLabStrategy,
    SimulationLabMetric
  >;

  if (!candidate) {
    return {
      status: 'fails',
      summary: 'No active strategy cleared the base net-after-cost lab gate; the bot should stand down to Passive.',
      candidate,
      candidateReadiness: null,
      days: base.days,
      assets: base.assets,
      rebalanceEveryDays: base.rebalanceEveryDays,
      costProfile,
      metrics: emptyMetrics,
      frothCut,
      naturalMarketAudit,
      volatilityForecast,
      stressScenarios: stressScenarioResults(emptyMetrics.passive, volatilityForecast),
      costShocks: [],
      accountSizes: [],
      scenarios: [],
      lookahead: runLookaheadCheck(closesById, baseTargets, opts, costProfile, base),
      warnings: ['No active track beat hold/passive after modeled costs.'],
      asOf: Date.now(),
    };
  }

  const selectedReadiness = candidateReadiness;
  if (!selectedReadiness) {
    throw new Error('Simulation lab candidate missing readiness report');
  }
  const costShocks = runCostShocks(closesById, baseTargets, opts, costProfile, candidate);
  const accountSizes = runAccountSizes(base, costProfile, candidate, opts.accountSizesUsd ?? DEFAULT_ACCOUNT_SIZES);
  const scenarios = scenarioReports(base, candidate);
  const lookahead = runLookaheadCheck(closesById, baseTargets, opts, costProfile, base);
  const warnings = [
    ...(selectedReadiness.status === 'not_ready' ? [selectedReadiness.summary] : []),
    ...costShocks.filter((c) => c.status !== 'pass').map((c) => c.note),
    ...accountSizes.filter((a) => a.status !== 'pass').map((a) => a.note),
    ...scenarios.filter((s) => s.status !== 'pass').map((s) => s.note),
    ...(lookahead.status !== 'pass' ? [lookahead.note] : []),
  ];
  const hasFail =
    selectedReadiness.status === 'not_ready' ||
    costShocks.some((c) => c.status === 'fail') ||
    scenarios.some((s) => s.status === 'fail') ||
    lookahead.status === 'fail';
  const status: SimulationLabStatus = hasFail ? 'fails' : warnings.length > 0 ? 'passes_with_warnings' : 'passes';
  return {
    status,
    summary:
      status === 'passes'
        ? `${candidate} passed the lab checks under the configured cost profile.`
        : status === 'passes_with_warnings'
          ? `${candidate} passed the base lab gate, but stress checks raised ${warnings.length} warning${warnings.length === 1 ? '' : 's'}.`
          : `${candidate} failed at least one lab stress check; keep it in paper/passive stand-down.`,
    candidate,
    candidateReadiness: selectedReadiness,
    days: base.days,
    assets: base.assets,
    rebalanceEveryDays: base.rebalanceEveryDays,
    costProfile,
    metrics: emptyMetrics,
    frothCut,
    naturalMarketAudit,
    volatilityForecast,
    stressScenarios: stressScenarioResults(emptyMetrics[candidate], volatilityForecast),
    costShocks,
    accountSizes,
    scenarios,
    lookahead,
    warnings,
    asOf: Date.now(),
  };
}
