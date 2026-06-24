import { describe, expect, it } from 'vitest';
import { computeStrategyMetrics } from '../src/core/simulation';
import type { EquityPoint, ClosedTrade } from '../src/core/types/simulation';

function curve(...equities: number[]): EquityPoint[] {
  return equities.map((equitySol, i) => ({ t: i, equitySol }));
}

/** A ClosedTrade where only realizedPnlSol matters to the metrics. */
function close(realizedPnlSol: number): ClosedTrade {
  return {
    accountId: 'a',
    mint: 'm',
    openedAt: 0,
    closedAt: 1,
    holdMs: 1,
    costSol: 1,
    proceedsSol: 1 + realizedPnlSol,
    feeSol: 0,
    realizedPnlSol,
    pnlPct: realizedPnlSol * 100,
    fullClose: true,
  };
}

describe('computeStrategyMetrics', () => {
  it('computes max drawdown from the equity curve peak-to-trough', () => {
    // 10 → 12 (peak) → 9 → 11 : worst dd = (12-9)/12 = 25%
    const m = computeStrategyMetrics(curve(10, 12, 9, 11), [], 10);
    expect(m.maxDrawdownPct).toBeCloseTo(25, 5);
  });

  it('derives profit factor, expectancy, win rate, avg win/loss from closes', () => {
    const closed = [close(3), close(1), close(-2)]; // wins 4, loss 2
    const m = computeStrategyMetrics([], closed, 0);
    expect(m.closedTrades).toBe(3);
    expect(m.profitFactor).toBeCloseTo(2, 5); // 4 / 2
    expect(m.winRatePct).toBeCloseTo((2 / 3) * 100, 5);
    expect(m.expectancySol).toBeCloseTo((3 + 1 - 2) / 3, 5);
    expect(m.avgWinSol).toBeCloseTo(2, 5); // (3+1)/2
    expect(m.avgLossSol).toBeCloseTo(-2, 5);
  });

  it('calmar = total return ÷ max drawdown, null when there was no drawdown', () => {
    const m1 = computeStrategyMetrics(curve(10, 12, 9), [], 20);
    // dd = (12-9)/12 = 25%; calmar = 20/25
    expect(m1.calmar).toBeCloseTo(20 / 25, 5);
    const m2 = computeStrategyMetrics(curve(10, 11, 12), [], 20); // monotonic up → no dd
    expect(m2.calmar).toBeNull();
    expect(m2.maxDrawdownPct).toBe(0);
  });

  it('profit factor is null without a losing close; Sortino null without downside', () => {
    const m = computeStrategyMetrics(curve(10, 11, 12), [close(1), close(2)], 20);
    expect(m.profitFactor).toBeNull(); // no losses
    expect(m.sortino).toBeNull(); // no negative returns in the curve
  });

  it('Sortino is finite and positive for an up-and-down curve that nets positive', () => {
    const m = computeStrategyMetrics(curve(10, 12, 11, 13), [], 30);
    expect(m.sortino).not.toBeNull();
    expect(m.sortino as number).toBeGreaterThan(0);
  });

  it('degrades to nulls/zeros with no data', () => {
    const m = computeStrategyMetrics([], [], 0);
    expect(m).toMatchObject({
      maxDrawdownPct: 0,
      sortino: null,
      calmar: null,
      profitFactor: null,
      expectancySol: null,
      winRatePct: null,
      closedTrades: 0,
    });
  });
});
