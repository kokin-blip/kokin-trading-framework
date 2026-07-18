import { describe, expect, it } from 'vitest';
import { runResearchMatrix } from '../src/core/execution/multi-cycle-research';
import type { SignalEvaluator } from '../src/core/execution/strategy-backtest';
import type {
  GlobalMarketPoint,
  HistoricalMarketPoint,
} from '../src/core/market/coingecko-research';

const DAY = 86_400;
const evalSignal: SignalEvaluator = (closes) => ({
  action: closes.at(-1)! >= closes[Math.max(0, closes.length - 30)]! ? 'accumulate' : 'exit',
  rsi: null,
  regime: 'calm',
});

function history(
  assetId: string,
  startDay: number,
  days: number,
  drift: number,
): HistoricalMarketPoint[] {
  return Array.from({ length: days }, (_, i) => {
    const close = 100 * Math.exp(drift * i + Math.sin(i / 19) * 0.03);
    return {
      assetId,
      dayS: (startDay + i) * DAY,
      open: close * 0.99,
      high: close * 1.03,
      low: close * 0.97,
      close,
      marketCapUsd: close * 1_000_000,
      volume24hUsd: close * (60_000 + (i % 30) * 500),
      source: 'coingecko',
      fetchedAt: 1,
    };
  });
}

function globalHistory(days: number): GlobalMarketPoint[] {
  return Array.from({ length: days }, (_, i) => ({
    dayS: i * DAY,
    marketCapUsd: 1_000_000_000 * Math.exp(0.0005 * i + Math.sin(i / 70) * 0.1),
    volume24hUsd: 100_000_000,
    source: 'coingecko',
    fetchedAt: 1,
  }));
}

describe('multi-cycle research matrix', () => {
  const input = {
    id: 'run-1',
    createdAt: 1,
    appRevision: 'test',
    config: {
      cohort: 'both' as const,
      rebalanceEveryDays: 14,
      warmupDays: 200,
      holdoutFraction: 0.2,
      seed: 7,
    },
    histories: {
      bitcoin: history('bitcoin', 0, 1_200, 0.0007),
      ethereum: history('ethereum', 250, 950, 0.0009),
      solana: history('solana', 700, 500, 0.001),
    },
    globalHistory: globalHistory(1_200),
    portfolioTargets: [
      { assetId: 'ethereum', weight: 0.6 },
      { assetId: 'solana', weight: 0.4 },
    ],
    evalSignal,
  };

  it('preserves BTC full history, aligns ragged cohorts, locks a holdout, and runs all ablations', async () => {
    const result = await runResearchMatrix(input);
    expect(result.status).toBe('completed');
    expect(result.evidenceOnly).toBe(true);
    expect(result.cohorts.map((cohort) => cohort.id)).toEqual([
      'long_cycle_btc',
      'long_cycle_btc_eth',
      'portfolio',
    ]);
    expect(result.cohorts[0]!.alignedDays).toBe(1_200);
    expect(result.cohorts[1]!.alignedDays).toBe(950);
    expect(result.cohorts[2]!.alignedDays).toBe(500);
    for (const cohort of result.cohorts) {
      expect(cohort.holdoutDays).toBeGreaterThan(0);
      expect(cohort.experiments.map((experiment) => experiment.featureSet)).toEqual([
        'baseline',
        'liquidity',
        'global_regime',
        'ohlc_stress',
        'combined',
      ]);
      expect(
        cohort.experiments.every((experiment) => experiment.holdout.days <= cohort.holdoutDays),
      ).toBe(true);
    }
  });

  it('is deterministic across bounded local workers and stops cleanly when cancelled', async () => {
    const first = await runResearchMatrix(input);
    const second = await runResearchMatrix({ ...input, id: 'run-2' });
    expect(second.cohorts).toEqual(first.cohorts);
    const cancelled = await runResearchMatrix({
      ...input,
      id: 'cancelled',
      isCancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cohorts).toEqual([]);
  });
});
