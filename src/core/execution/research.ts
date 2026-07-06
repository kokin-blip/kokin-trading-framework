/**
 * Research harness for candidate strategy defaults. This never drives trading;
 * it runs candidate configs through the existing look-ahead-free strategy
 * backtest over multiple rolling windows so we can reject one-window luck.
 */

import { backtestStrategies, type SignalEvaluator, type StrategyMetrics } from './strategy-backtest';
import { type MomentumConfig } from './momentum';

export interface MomentumResearchCandidate {
  id: string;
  rebalanceEveryDays: number;
  momentum: MomentumConfig;
}

export interface ResearchWindowScore {
  start: number;
  end: number;
  days: number;
  momentum: StrategyMetrics;
  hold: StrategyMetrics;
  passive: StrategyMetrics;
  signal: StrategyMetrics;
  objective: number;
}

export interface MomentumResearchResult {
  candidate: MomentumResearchCandidate;
  windows: ResearchWindowScore[];
  avgObjective: number;
  avgReturnPct: number;
  avgMaxDrawdownPct: number;
  winRateVsHoldPct: number;
  winRateVsPassivePct: number;
  winRateVsSignalPct: number;
}

export interface MomentumResearchOptions {
  warmup: number;
  windowDays: number;
  stepDays: number;
  commissionPct?: number;
  evalSignal: SignalEvaluator;
}

function avg(ns: number[]): number {
  return ns.length === 0 ? 0 : ns.reduce((s, n) => s + n, 0) / ns.length;
}

function objective(m: StrategyMetrics): number {
  const sortino = m.sortino ?? 0;
  const calmar = m.calmar ?? 0;
  // Return and drawdown keep all-bear windows meaningful when ratio metrics are
  // degenerate. maxDrawdownPct is negative, so it naturally penalizes risk.
  return m.totalReturnPct + m.maxDrawdownPct + sortino + calmar;
}

function commonLength(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
): number {
  const lengths = baseTargets
    .map((t) => closesById[t.assetId]?.length ?? 0)
    .filter((n) => n > 0);
  return lengths.length === 0 ? 0 : Math.min(...lengths);
}

/**
 * Trim every series to the shared most-recent `L` days so a window index means
 * the SAME calendar day for every asset. (Without this, assets with longer
 * histories would contribute a different historical period to each window.)
 */
function alignTails(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  L: number,
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const t of baseTargets) {
    const series = closesById[t.assetId];
    if (series && series.length > 0) out[t.assetId] = series.slice(-L);
  }
  return out;
}

function sliceWindow(
  aligned: Record<string, number[]>,
  start: number,
  end: number,
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [id, series] of Object.entries(aligned)) out[id] = series.slice(start, end);
  return out;
}

/**
 * Evaluate momentum candidate configs on rolling windows. Results are sorted by
 * avgObjective descending. The caller decides whether a winner is good enough to
 * become a default; this function only measures.
 */
export function evaluateMomentumResearch(
  closesById: Record<string, number[]>,
  baseTargets: { assetId: string; weight: number }[],
  candidates: MomentumResearchCandidate[],
  opts: MomentumResearchOptions,
): MomentumResearchResult[] {
  const L = commonLength(closesById, baseTargets);
  const windowDays = Math.max(opts.warmup + 2, Math.floor(opts.windowDays));
  const stepDays = Math.max(1, Math.floor(opts.stepDays));
  if (L < windowDays || candidates.length === 0) return [];
  const aligned = alignTails(closesById, baseTargets, L);

  const starts: number[] = [];
  for (let start = 0; start + windowDays <= L; start += stepDays) starts.push(start);
  const lastStart = L - windowDays;
  if (starts[starts.length - 1] !== lastStart) starts.push(lastStart);

  const results = candidates.map((candidate): MomentumResearchResult => {
    const windows = starts.map((start): ResearchWindowScore => {
      const end = start + windowDays;
      const backtestOpts = {
        warmup: opts.warmup,
        rebalanceEveryDays: candidate.rebalanceEveryDays,
        momentum: candidate.momentum,
        evalSignal: opts.evalSignal,
        ...(opts.commissionPct !== undefined ? { commissionPct: opts.commissionPct } : {}),
      };
      const r = backtestStrategies(sliceWindow(aligned, start, end), baseTargets, backtestOpts);
      const score = objective(r.momentum.metrics);
      return {
        start,
        end,
        days: r.days,
        momentum: r.momentum.metrics,
        hold: r.hold.metrics,
        passive: r.passive.metrics,
        signal: r.signal.metrics,
        objective: score,
      };
    });

    const countWin = (pick: (w: ResearchWindowScore) => StrategyMetrics) =>
      windows.filter((w) => w.momentum.totalReturnPct > pick(w).totalReturnPct).length;

    return {
      candidate,
      windows,
      avgObjective: avg(windows.map((w) => w.objective)),
      avgReturnPct: avg(windows.map((w) => w.momentum.totalReturnPct)),
      avgMaxDrawdownPct: avg(windows.map((w) => w.momentum.maxDrawdownPct)),
      winRateVsHoldPct: (countWin((w) => w.hold) / windows.length) * 100,
      winRateVsPassivePct: (countWin((w) => w.passive) / windows.length) * 100,
      winRateVsSignalPct: (countWin((w) => w.signal) / windows.length) * 100,
    };
  });

  return results.sort((a, b) => b.avgObjective - a.avgObjective);
}
