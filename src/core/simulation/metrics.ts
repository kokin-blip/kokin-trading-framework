/**
 * Risk-adjusted performance metrics for a paper-trading / backtest account.
 *
 * Total P&L alone is misleading — a fat number can hide a brutal drawdown or a
 * lucky win rate masking negative expectancy. These are the standard lenses for
 * comparing two strategies on the SAME engine: drawdown + downside-risk-adjusted
 * return (Sortino), return-per-drawdown (Calmar), and the trade-quality trio
 * (profit factor, expectancy, win rate). Pure functions of the equity curve and
 * the reconstructed closed trades — nothing is independently stored (CLAUDE.md §2).
 *
 * Note on annualization: paper timestamps are irregular and the two strategies
 * are sampled identically, so Sortino here is computed on the raw per-equity-point
 * return series (no annualization). It is a *relative* comparison between
 * strategies, not a number to compare against a 252-day benchmark.
 */

import type { EquityPoint, ClosedTrade, StrategyMetrics } from '../types/simulation';

export type { StrategyMetrics };

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Max peak-to-trough decline across an equity curve, as a positive percent. */
function maxDrawdownPct(curve: EquityPoint[]): number {
  let peak = -Infinity;
  let worst = 0;
  for (const { equitySol } of curve) {
    if (equitySol > peak) peak = equitySol;
    if (peak > 0) {
      const dd = ((peak - equitySol) / peak) * 100;
      if (dd > worst) worst = dd;
    }
  }
  return worst;
}

/** Per-point simple returns of the equity curve (guards non-positive equity). */
function equityReturns(curve: EquityPoint[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < curve.length; i++) {
    const prev = curve[i - 1]!.equitySol;
    if (prev > 0) out.push((curve[i]!.equitySol - prev) / prev);
  }
  return out;
}

/** Mean return ÷ downside deviation. Null without returns or any downside. */
function sortino(returns: number[]): number | null {
  if (returns.length < 2) return null;
  const downside = returns.map((r) => (r < 0 ? r : 0));
  const downsideDev = Math.sqrt(mean(downside.map((r) => r * r)));
  if (downsideDev === 0) return null; // no losing samples — ratio is undefined, not "perfect"
  return mean(returns) / downsideDev;
}

/**
 * Compute {@link StrategyMetrics} from an equity curve and the closed trades.
 * `totalReturnPct` is the account's total P&L as a percent of starting balance
 * (drives Calmar). Everything degrades to `null`/`0` when data is insufficient.
 */
export function computeStrategyMetrics(
  equityCurve: EquityPoint[],
  closed: ClosedTrade[],
  totalReturnPct: number,
): StrategyMetrics {
  const dd = maxDrawdownPct(equityCurve);

  const wins = closed.filter((c) => c.realizedPnlSol > 0);
  const losses = closed.filter((c) => c.realizedPnlSol < 0);
  const grossWin = wins.reduce((s, c) => s + c.realizedPnlSol, 0);
  const grossLoss = Math.abs(losses.reduce((s, c) => s + c.realizedPnlSol, 0));

  return {
    maxDrawdownPct: dd,
    sortino: sortino(equityReturns(equityCurve)),
    calmar: dd > 0 ? totalReturnPct / dd : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    expectancySol: closed.length > 0 ? mean(closed.map((c) => c.realizedPnlSol)) : null,
    winRatePct: closed.length > 0 ? (wins.length / closed.length) * 100 : null,
    avgWinSol: wins.length > 0 ? mean(wins.map((c) => c.realizedPnlSol)) : null,
    avgLossSol: losses.length > 0 ? mean(losses.map((c) => c.realizedPnlSol)) : null,
    closedTrades: closed.length,
  };
}
