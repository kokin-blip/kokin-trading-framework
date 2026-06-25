import { describe, expect, it } from 'vitest';
import { computePortfolio } from '../src/core/portfolio';
import type { Holding } from '../src/core/storage';

function h(coinId: string, amount: number, avgCostUsd: number): Holding {
  return { coinId, symbol: coinId.toUpperCase(), name: coinId, amount, avgCostUsd, addedAt: 0 };
}

describe('computePortfolio', () => {
  it('values holdings, computes P&L, and allocation; sorts by value', () => {
    const p = computePortfolio(
      [h('bitcoin', 2, 50_000), h('solana', 100, 100)], // cost 100k + 10k
      { bitcoin: 60_000, solana: 150 }, // value 120k + 15k = 135k
    );
    expect(p.totalCostUsd).toBeCloseTo(110_000, 5);
    expect(p.totalValueUsd).toBeCloseTo(135_000, 5);
    expect(p.totalPnlUsd).toBeCloseTo(25_000, 5);
    expect(p.totalPnlPct).toBeCloseTo((25_000 / 110_000) * 100, 5);
    // Biggest position first.
    expect(p.rows[0]?.coinId).toBe('bitcoin');
    expect(p.rows[0]?.allocationPct).toBeCloseTo((120_000 / 135_000) * 100, 5);
    expect(p.rows[1]?.pnlUsd).toBeCloseTo(5_000, 5); // 15k − 10k
    expect(p.unpriced).toBe(0);
  });

  it('keeps unpriced holdings out of totals/allocation but still lists them', () => {
    const p = computePortfolio([h('bitcoin', 1, 40_000), h('obscure', 1000, 1)], {
      bitcoin: 50_000,
    });
    expect(p.totalValueUsd).toBeCloseTo(50_000, 5); // only BTC counted
    expect(p.unpriced).toBe(1);
    const ob = p.rows.find((r) => r.coinId === 'obscure');
    expect(ob?.valueUsd).toBeNull();
    expect(ob?.pnlUsd).toBeNull();
    expect(ob?.costUsd).toBeCloseTo(1000, 5); // cost still known
  });

  it('totalPnlPct is null with zero cost; empty book is all zeros', () => {
    expect(computePortfolio([h('x', 1, 0)], { x: 5 }).totalPnlPct).toBeNull();
    const empty = computePortfolio([], {});
    expect(empty).toMatchObject({ totalValueUsd: 0, totalCostUsd: 0, totalPnlUsd: 0, unpriced: 0 });
    expect(empty.rows).toEqual([]);
  });
});
