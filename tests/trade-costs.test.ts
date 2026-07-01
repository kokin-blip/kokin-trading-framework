import { describe, expect, it } from 'vitest';
import {
  estimatePlanCosts,
  estimateTradeCost,
  estimateTurnoverCostUsd,
  totalTradeCostBps,
} from '../src/core/execution/trade-costs';

describe('estimateTradeCost', () => {
  it('estimates fee, spread, and slippage from basis-point settings', () => {
    const estimate = estimateTradeCost(
      { assetId: 'BTC', symbol: 'BTC', side: 'buy', amountUsd: 1000 },
      { feeBps: 50, spreadBps: 10, slippageBps: 5, minUsefulTradeUsd: 25 },
    );

    expect(estimate.feeUsd).toBeCloseTo(5, 6);
    expect(estimate.spreadUsd).toBeCloseTo(1, 6);
    expect(estimate.slippageUsd).toBeCloseTo(0.5, 6);
    expect(estimate.totalCostUsd).toBeCloseTo(6.5, 6);
    expect(estimate.totalCostPct).toBeCloseTo(0.65, 6);
    expect(estimate.warning).toBeNull();
  });

  it('flags trades below the useful-trade floor', () => {
    const estimate = estimateTradeCost(
      { assetId: 'ETH', symbol: 'ETH', side: 'sell', amountUsd: 10 },
      { feeBps: 50, spreadBps: 10, slippageBps: 5, minUsefulTradeUsd: 25 },
    );

    expect(estimate.warning).toContain('ETH');
    expect(estimate.warning).toContain('$25');
  });
});

describe('estimatePlanCosts', () => {
  it('sums costs and turnover across a plan', () => {
    const estimate = estimatePlanCosts(
      [
        { assetId: 'BTC', symbol: 'BTC', side: 'sell', amountUsd: 400 },
        { assetId: 'ETH', symbol: 'ETH', side: 'buy', amountUsd: 600 },
      ],
      { feeBps: 50, spreadBps: 10, slippageBps: 5, minUsefulTradeUsd: 25 },
    );

    expect(estimate.turnoverUsd).toBe(1000);
    expect(estimate.totalCostUsd).toBeCloseTo(6.5, 6);
    expect(estimate.costPctOfTurnover).toBeCloseTo(0.65, 6);
    expect(estimate.trades).toHaveLength(2);
    expect(estimate.warnings).toEqual([]);
  });

  it('handles empty plans without dividing by zero', () => {
    const estimate = estimatePlanCosts([]);

    expect(estimate.turnoverUsd).toBe(0);
    expect(estimate.totalCostUsd).toBe(0);
    expect(estimate.costPctOfTurnover).toBe(0);
    expect(estimate.warnings).toEqual([]);
  });
});

describe('turnover cost helpers', () => {
  it('estimates cost from turnover without per-asset trade rows', () => {
    const config = { feeBps: 50, spreadBps: 10, slippageBps: 5, minUsefulTradeUsd: 25 };

    expect(totalTradeCostBps(config)).toBe(65);
    expect(estimateTurnoverCostUsd(2000, config)).toBeCloseTo(13, 6);
  });
});
