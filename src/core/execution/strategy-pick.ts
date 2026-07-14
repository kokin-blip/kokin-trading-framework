/**
 * Auto strategy selection — "the app chooses for you". Pure (CLAUDE.md §2).
 *
 * Given the user's own strategy-backtest scoreboard (which already runs over
 * THEIR mix: saved targets → holdings → majors), pick which paper strategy the
 * auto-trader should run:
 *
 *  1. Not enough history → `passive` (the safe default; no fabricated conviction).
 *  2. Some track earned a positive Sortino → take the best risk-adjusted track,
 *     and among near-ties prefer the higher annualized return (the "needs to
 *     grow" tiebreak).
 *  3. All-bear window (no positive Sortino anywhere) → capital preservation:
 *     the track with the shallowest max drawdown.
 *
 * The pick is a *default*, not a promise — the scoreboard's DSR/walk-forward
 * verdicts stay the honest read, and LIVE remains hard-disabled regardless.
 */

import type { StrategyBacktestResult, StrategyMetrics } from './strategy-backtest';
import type { NetProfitabilityReport } from './realism';

/** A concrete runnable strategy (never 'auto' itself). */
export type ConcreteAutoStrategy = 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol';

export type StrategyPickBasis = 'risk_adjusted_growth' | 'preservation' | 'fallback' | 'stand_down';

export interface StrategyPick {
  strategy: ConcreteAutoStrategy;
  basis: StrategyPickBasis;
  /** Plain-English one-liner for the UI ("why this one"). */
  reason: string;
  /** Tradeable days the decision was based on (0 when fallback with no data). */
  sampleDays: number;
}

/** Below this many tradeable days the pick refuses to leave passive. */
export const MIN_PICK_DAYS = 120;

/** Sortino within this fraction of the leader counts as a near-tie. */
const NEAR_TIE_FRACTION = 0.9;

const ACTIVE_TRACKS: ConcreteAutoStrategy[] = [
  'passive',
  'signal',
  'momentum',
  'voltarget',
  'trendvol',
];

const SELECTABLE_ACTIVE_TRACKS: ConcreteAutoStrategy[] = ['signal', 'momentum', 'voltarget', 'trendvol'];

const LABEL: Record<ConcreteAutoStrategy, string> = {
  passive: 'Passive',
  signal: 'Signal',
  momentum: 'Momentum',
  voltarget: 'Vol-target',
  trendvol: 'Trend+Vol',
};

const FALLBACK: StrategyPick = {
  strategy: 'passive',
  basis: 'fallback',
  reason: 'Not enough backtest history on your mix yet — running Passive until the scoreboard has data.',
  sampleDays: 0,
};

function f1(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

export interface StrategyPickOptions {
  readiness?: Partial<Record<ConcreteAutoStrategy, NetProfitabilityReport>>;
}

/**
 * Pick the auto strategy from the user's scoreboard. `bt` may be null (no data
 * yet) — the pick then falls back to passive rather than guessing.
 */
export function pickAutoStrategy(bt: StrategyBacktestResult | null, opts: StrategyPickOptions = {}): StrategyPick {
  if (!bt || bt.days < MIN_PICK_DAYS) {
    return bt && bt.days > 0
      ? {
          ...FALLBACK,
          sampleDays: bt.days,
          reason: `Only ${bt.days}d of backtest history on your mix (need ${MIN_PICK_DAYS}+) — running Passive until there's enough to judge.`,
        }
      : FALLBACK;
  }

  if (opts.readiness) {
    const ready = SELECTABLE_ACTIVE_TRACKS.map((strategy) => ({
      strategy,
      report: opts.readiness?.[strategy],
      m: bt[strategy].metrics,
    })).filter((r): r is { strategy: ConcreteAutoStrategy; report: NetProfitabilityReport; m: StrategyMetrics } =>
      !!r.report && r.report.status !== 'not_ready' && r.report.netEdgeAfterCostsPct > 0,
    );
    if (ready.length > 0) {
      const pick = ready.reduce((a, b) => (b.report.netEdgeAfterCostsPct > a.report.netEdgeAfterCostsPct ? b : a));
      return {
        strategy: pick.strategy,
        basis: 'risk_adjusted_growth',
        reason: `${LABEL[pick.strategy]} is the best net-after-cost active track: ${f1(pick.report.netEdgeAfterCostsPct)} edge after fees/spread/slippage with walk-forward ${pick.report.walkForwardVerdict}.`,
        sampleDays: bt.days,
      };
    }
    return {
      strategy: 'passive',
      basis: 'stand_down',
      reason: `No active track clears the net-after-cost paper gate over ${bt.days}d — Auto is standing down to Passive until forward evidence improves.`,
      sampleDays: bt.days,
    };
  }

  const rated = ACTIVE_TRACKS.map((strategy) => ({ strategy, m: bt[strategy].metrics }));

  const withSortino = rated.filter(
    (r): r is { strategy: ConcreteAutoStrategy; m: StrategyMetrics & { sortino: number } } =>
      r.m.sortino !== null && Number.isFinite(r.m.sortino),
  );
  const positive = withSortino.filter((r) => r.m.sortino > 0);

  if (positive.length > 0) {
    const best = positive.reduce((a, b) => (b.m.sortino > a.m.sortino ? b : a));
    // Growth tiebreak: among near-ties on Sortino, take the higher annual return.
    const bar = best.m.sortino * NEAR_TIE_FRACTION;
    const pick = positive
      .filter((r) => r.m.sortino >= bar)
      .reduce((a, b) => (b.m.annualizedReturnPct > a.m.annualizedReturnPct ? b : a));
    return {
      strategy: pick.strategy,
      basis: 'risk_adjusted_growth',
      reason: `${LABEL[pick.strategy]} has the best risk-adjusted growth on your mix over ${bt.days}d: ${f1(pick.m.annualizedReturnPct)}/yr at ${f1(pick.m.maxDrawdownPct)} max drawdown (Sortino ${pick.m.sortino.toFixed(2)}).`,
      sampleDays: bt.days,
    };
  }

  // All-bear window: nothing grew — preserve capital with the shallowest drawdown.
  // Only tracks that actually traded the window (a real Sortino) are eligible; a
  // degenerate flat curve (null Sortino, zero drawdown) must not win by default.
  if (withSortino.length === 0) return { ...FALLBACK, sampleDays: bt.days };
  const safest = withSortino.reduce((a, b) => (b.m.maxDrawdownPct > a.m.maxDrawdownPct ? b : a));
  return {
    strategy: safest.strategy,
    basis: 'preservation',
    reason: `No strategy grew over this ${bt.days}d window — ${LABEL[safest.strategy]} preserved the most capital (${f1(safest.m.maxDrawdownPct)} max drawdown), so Auto is playing defense.`,
    sampleDays: bt.days,
  };
}
