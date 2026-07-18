import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { backtestStrategies } from '../src/core/execution/strategy-backtest';

interface GoldenFixture {
  closes: Record<string, number[]>;
  targets: { assetId: string; weight: number }[];
  warmup: number;
  rebalanceEveryDays: number;
  trialCount: number;
  expected: Record<string, number>;
}

describe('golden backtest fixture', () => {
  it('keeps execution timing, costs, turnover, and significance reproducible', () => {
    const fixture = JSON.parse(
      readFileSync(join(process.cwd(), 'tests/fixtures/golden-backtest-v2.json'), 'utf8'),
    ) as GoldenFixture;
    const opens = Object.fromEntries(
      Object.entries(fixture.closes).map(([assetId, closes], assetIndex) => [
        assetId,
        closes.map((value, day) =>
          value * (assetIndex === 0 ? (day % 2 ? 1.002 : 0.998) : day % 2 ? 0.997 : 1.003),
        ),
      ]),
    );
    const result = backtestStrategies(fixture.closes, fixture.targets, {
      warmup: fixture.warmup,
      rebalanceEveryDays: fixture.rebalanceEveryDays,
      executionPricesById: opens,
      trialCount: fixture.trialCount,
      evalSignal: (closes) => ({
        action: closes.length % 4 === 0 ? 'accumulate' : 'hold',
        rsi: 45,
        regime: 'calm',
      }),
    });
    expect(result.days).toBe(fixture.expected.days);
    expect(result.hold.metrics.totalReturnPct).toBeCloseTo(
      fixture.expected.holdReturnPct!,
      10,
    );
    expect(result.passive.metrics.totalReturnPct).toBeCloseTo(
      fixture.expected.passiveReturnPct!,
      10,
    );
    expect(result.passive.costs.turnoverUsd).toBeCloseTo(
      fixture.expected.passiveTurnoverUsd!,
      8,
    );
    expect(result.passive.costs.totalCostUsd).toBeCloseTo(
      fixture.expected.passiveCostUsd!,
      8,
    );
    expect(result.significance.dsr).toBeCloseTo(fixture.expected.dsr!, 10);
    expect(result.significance.trials).toBe(fixture.expected.trials);
    expect(result.passive.equity[0]!.value).toBeCloseTo(
      fixture.expected.firstPassiveValue!,
      8,
    );
    expect(result.passive.equity.at(-1)!.value).toBeCloseTo(
      fixture.expected.lastPassiveValue!,
      8,
    );
  });
});
