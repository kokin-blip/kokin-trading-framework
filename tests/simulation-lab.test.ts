import { describe, expect, it } from 'vitest';
import { runSimulationLab } from '../src/core/execution/simulation-lab';
import type { SignalEvaluator } from '../src/core/execution/strategy-backtest';

function rising(start: number, step: number, days: number): number[] {
  return Array.from({ length: days }, (_, i) => start + i * step);
}

function falling(start: number, step: number, days: number): number[] {
  return Array.from({ length: days }, (_, i) => Math.max(1, start - i * step));
}

function sine(base: number, amp: number, days: number): number[] {
  return Array.from({ length: days }, (_, i) => base + Math.sin(i / 8) * amp);
}

const evalSignal: SignalEvaluator = (closes) => {
  const first = closes[0] ?? 0;
  const last = closes[closes.length - 1] ?? first;
  return {
    action: last > first ? 'accumulate' : last < first ? 'trim' : 'hold',
    rsi: null,
    regime: Math.abs(last / Math.max(1, first) - 1) > 0.15 ? 'volatile' : 'calm',
  };
};

describe('runSimulationLab', () => {
  it('runs deterministic stress checks without advancing real readiness', () => {
    const report = runSimulationLab(
      {
        BTC: rising(100, 2.5, 420),
        ETH: falling(220, 0.45, 420),
      },
      [
        { assetId: 'BTC', weight: 0.5 },
        { assetId: 'ETH', weight: 0.5 },
      ],
      {
        warmup: 30,
        rebalanceEveryDays: 14,
        costProfile: {
          preset: 'custom',
          makerFeeBps: 1,
          takerFeeBps: 1,
          spreadBps: 1,
          slippageBps: 1,
          minUsefulTradeUsd: 25,
          profitBufferMultiple: 2,
          preferredLiquidity: 'taker',
        },
        evalSignal,
      },
    );

    expect(report.days).toBeGreaterThan(300);
    expect(report.status).toMatch(/passes|fails/);
    expect(report.lookahead.status).toBe('pass');
    expect(report.costShocks.map((s) => s.multiplier)).toEqual([1, 2, 3]);
    expect(report.accountSizes.map((a) => a.accountUsd)).toEqual([100, 250, 500, 1000]);
    expect(report.scenarios.map((s) => s.kind).sort()).toEqual(['bear', 'bull', 'crash', 'sideways']);
    expect(report.metrics.frothcut.strategy).toBe('frothcut');
    expect(report.frothCut.metric.strategy).toBe('frothcut');
    expect(report.naturalMarketAudit.status).toMatch(/pass|warn|fail|insufficient_data/);
    expect(report.naturalMarketAudit.volatilityDeciles.length).toBeGreaterThan(0);
    expect(report.volatilityForecast.status).toBe('ok');
    expect(report.stressScenarios.map((s) => s.kind).sort()).toEqual([
      'correlation_spike',
      'funding_carry_drag',
      'heavy_tail_jump',
      'spread_slippage_widening',
      'stale_data_delay',
      'volatility_cluster',
    ]);
  });

  it('fails when no active strategy clears the base net-after-cost gate', () => {
    const report = runSimulationLab(
      {
        BTC: sine(100, 2, 260),
        ETH: sine(100, 2, 260),
      },
      [
        { assetId: 'BTC', weight: 0.5 },
        { assetId: 'ETH', weight: 0.5 },
      ],
      {
        warmup: 30,
        rebalanceEveryDays: 14,
        costProfile: {
          preset: 'custom',
          makerFeeBps: 100,
          takerFeeBps: 100,
          spreadBps: 50,
          slippageBps: 50,
          minUsefulTradeUsd: 25,
          profitBufferMultiple: 2,
          preferredLiquidity: 'taker',
        },
        evalSignal,
      },
    );

    expect(report.status).toBe('fails');
    expect(report.candidate).toBeNull();
    expect(report.summary).toContain('No active strategy');
  });

  it('models froth-cut as simulation-only house-money trimming and drawdown redeployment', () => {
    const report = runSimulationLab(
      {
        BTC: [
          ...rising(100, 2.6, 90),
          ...falling(335, 4.2, 45),
          ...rising(150, 1.4, 120),
        ],
      },
      [{ assetId: 'BTC', weight: 1 }],
      {
        warmup: 20,
        rebalanceEveryDays: 14,
        costProfile: {
          preset: 'custom',
          makerFeeBps: 1,
          takerFeeBps: 1,
          spreadBps: 1,
          slippageBps: 1,
          minUsefulTradeUsd: 5,
          profitBufferMultiple: 2,
          preferredLiquidity: 'taker',
        },
        evalSignal,
      },
    );

    expect(report.metrics.frothcut.strategy).toBe('frothcut');
    expect(report.frothCut.trimmedUsd).toBeGreaterThan(0);
    expect(report.frothCut.cutCount).toBeGreaterThan(0);
    expect(report.frothCut.redeployedUsd).toBeGreaterThan(0);
    expect(report.frothCut.redeployCount).toBeGreaterThan(0);
    expect(report.frothCut.costShocks.map((s) => s.multiplier)).toEqual([1, 2, 3]);
    const baseCostShock = report.frothCut.costShocks[0]!;
    const highCostShock = report.frothCut.costShocks[2]!;
    expect(highCostShock.annualCostDragPct).toBeGreaterThanOrEqual(baseCostShock.annualCostDragPct);
  });
});
