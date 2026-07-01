/**
 * Portfolio performance over time — pure (CLAUDE.md §2) summary of a series of
 * point-in-time {@link PortfolioSnapshot}s. The app records one snapshot per day
 * (the live value + cost basis + cumulative realized P&L of the lot ledger), so
 * this history is **forward-only**: it begins the first time the app valued the
 * portfolio and grows from there. We never fabricate history we didn't observe.
 *
 * The headline numbers separate market growth from contributions: a portfolio's
 * value rising because the user *added money* is not a return, so we subtract the
 * change in cost basis (net flows) to surface the part the market actually moved.
 */

/** One observed point: the portfolio's value/cost/realized P&L at a moment. */
export interface PortfolioSnapshot {
  /** Unix ms (the app keys these to the start of each day). */
  at: number;
  /** Live market value of open holdings. */
  valueUsd: number;
  /** Cost basis of the open holdings at that moment. */
  costUsd: number;
  /** Cumulative all-time realized P&L from disposals, at that moment. */
  realizedPnlUsd: number;
}

/** The performance summary derived from a snapshot series. */
export interface PerformanceSummary {
  /** The series, oldest-first (for charting). */
  series: PortfolioSnapshot[];
  /** When the first snapshot was taken, or null when there are none. */
  since: number | null;
  /** Latest market value, or null when empty. */
  latestValueUsd: number | null;
  /** Value change first→last over the window. */
  periodChangeUsd: number;
  /** {@link periodChangeUsd} as a percent of the first value, or null. */
  periodChangePct: number | null;
  /** Net cost added/removed over the window (contributions, not return). */
  netFlowUsd: number;
  /** Value change minus net flows — the part the market actually moved. */
  growthUsd: number;
  /** Latest total P&L: unrealized (value − cost) + cumulative realized. */
  totalPnlUsd: number | null;
  /** Worst peak-to-trough drop in value over the window, as a percent (≤ 0). */
  maxDrawdownPct: number;
  /** Best single-step value gain over the window, percent (≥ 0). */
  bestDayPct: number;
  /** Worst single-step value drop over the window, percent (≤ 0). */
  worstDayPct: number;
  /**
   * Time-weighted return over the window, percent. Chains per-step returns with
   * each step's net flow removed, so contributions don't inflate it. Null when
   * fewer than two snapshots.
   */
  timeWeightedReturnPct: number | null;
}

/** A canonical day-start key (UTC midnight) for the given moment. */
export function dayKey(at: number): number {
  return Math.floor(at / 86_400_000) * 86_400_000;
}

const EMPTY: PerformanceSummary = {
  series: [],
  since: null,
  latestValueUsd: null,
  periodChangeUsd: 0,
  periodChangePct: null,
  netFlowUsd: 0,
  growthUsd: 0,
  totalPnlUsd: null,
  maxDrawdownPct: 0,
  bestDayPct: 0,
  worstDayPct: 0,
  timeWeightedReturnPct: null,
};

/**
 * Summarize a snapshot series. Snapshots may arrive in any order; they're sorted
 * oldest-first. Degrades cleanly for 0 or 1 points.
 */
export function summarizePerformance(snapshots: PortfolioSnapshot[]): PerformanceSummary {
  if (snapshots.length === 0) return { ...EMPTY };
  const series = [...snapshots].sort((a, b) => a.at - b.at);
  const first = series[0]!;
  const last = series[series.length - 1]!;

  const periodChangeUsd = last.valueUsd - first.valueUsd;
  const periodChangePct = first.valueUsd > 0 ? (periodChangeUsd / first.valueUsd) * 100 : null;
  const netFlowUsd = last.costUsd - first.costUsd;
  const totalPnlUsd = last.valueUsd - last.costUsd + last.realizedPnlUsd;

  // Peak-to-trough drawdown + best/worst single-step move + chained TWR.
  let peak = first.valueUsd;
  let maxDrawdownPct = 0;
  let bestDayPct = 0;
  let worstDayPct = 0;
  let twrFactor = 1;
  let haveTwr = false;
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1]!;
    const cur = series[i]!;
    if (cur.valueUsd > peak) peak = cur.valueUsd;
    if (peak > 0) {
      const dd = ((cur.valueUsd - peak) / peak) * 100;
      if (dd < maxDrawdownPct) maxDrawdownPct = dd;
    }
    if (prev.valueUsd > 0) {
      const stepPct = ((cur.valueUsd - prev.valueUsd) / prev.valueUsd) * 100;
      if (stepPct > bestDayPct) bestDayPct = stepPct;
      if (stepPct < worstDayPct) worstDayPct = stepPct;
      // Flow-adjusted step return: strip the contribution made this step.
      const flow = cur.costUsd - prev.costUsd;
      twrFactor *= (cur.valueUsd - flow) / prev.valueUsd;
      haveTwr = true;
    }
  }

  return {
    series,
    since: first.at,
    latestValueUsd: last.valueUsd,
    periodChangeUsd,
    periodChangePct,
    netFlowUsd,
    growthUsd: periodChangeUsd - netFlowUsd,
    totalPnlUsd,
    maxDrawdownPct,
    bestDayPct,
    worstDayPct,
    timeWeightedReturnPct: haveTwr ? (twrFactor - 1) * 100 : null,
  };
}
