import { describe, expect, it } from 'vitest';
import { evaluateMomentumResearch, type MomentumResearchCandidate } from '../src/core/execution/research';
import { type SignalEvaluator } from '../src/core/execution/strategy-backtest';

const holdAll: SignalEvaluator = () => ({ action: 'hold', rsi: 50, regime: 'calm' });

const base = [
  { assetId: 'BTC', weight: 0.5 },
  { assetId: 'ETH', weight: 0.5 },
];

function falling(from: number, step: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from - i * step);
}

function rising(from: number, step: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from + i * step);
}

const cautious: MomentumResearchCandidate = {
  id: 'cautious',
  rebalanceEveryDays: 5,
  momentum: {
    lookbackDays: 20,
    volatilityDays: 10,
    maxRelativeTilt: 0.25,
    defensiveScale: 0.15,
    targetVolatilityPct: 200,
  },
};

const loose: MomentumResearchCandidate = {
  id: 'loose',
  rebalanceEveryDays: 5,
  momentum: {
    lookbackDays: 20,
    volatilityDays: 10,
    maxRelativeTilt: 0.25,
    defensiveScale: 0.85,
    targetVolatilityPct: 200,
  },
};

describe('evaluateMomentumResearch', () => {
  it('returns no results when the rolling window cannot be formed', () => {
    const r = evaluateMomentumResearch({ BTC: [1, 2, 3], ETH: [1, 2, 3] }, base, [cautious], {
      warmup: 20,
      windowDays: 40,
      stepDays: 10,
      commissionPct: 0,
      evalSignal: holdAll,
    });
    expect(r).toEqual([]);
  });

  it('ranks the candidate that raises more cash higher in a persistent downtrend', () => {
    const r = evaluateMomentumResearch(
      { BTC: falling(300, 1, 180), ETH: falling(200, 0.7, 180) },
      base,
      [loose, cautious],
      {
        warmup: 50,
        windowDays: 110,
        stepDays: 35,
        commissionPct: 0,
        evalSignal: holdAll,
      },
    );
    expect(r).toHaveLength(2);
    expect(r[0]!.candidate.id).toBe('cautious');
    expect(r[0]!.avgReturnPct).toBeGreaterThan(r[1]!.avgReturnPct);
    expect(r[0]!.avgMaxDrawdownPct).toBeGreaterThan(r[1]!.avgMaxDrawdownPct);
  });

  it('reports benchmark win rates across multiple windows', () => {
    const r = evaluateMomentumResearch(
      { BTC: rising(100, 2, 180), ETH: rising(100, 0.2, 180) },
      base,
      [cautious],
      {
        warmup: 50,
        windowDays: 110,
        stepDays: 35,
        commissionPct: 0,
        evalSignal: holdAll,
      },
    );
    expect(r[0]!.windows.length).toBeGreaterThan(1);
    expect(r[0]!.winRateVsPassivePct).toBeGreaterThanOrEqual(0);
    expect(r[0]!.winRateVsPassivePct).toBeLessThanOrEqual(100);
  });
});
