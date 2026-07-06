import { describe, expect, it } from 'vitest';
import {
  rotationTargets,
  backtestRotation,
  DEFAULT_ROTATION_CONFIG,
  type RotationConfig,
} from '../src/core/execution/rotation';

const cfg = (over: Partial<RotationConfig> = {}): RotationConfig => ({
  ...DEFAULT_ROTATION_CONFIG,
  topN: 2,
  lookbackDays: 10,
  volatilityDays: 5,
  holdBufferMultiple: 1,
  ...over,
});

function compound(start: number, dailyReturn: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => start * (1 + dailyReturn) ** i);
}

const NO_COST = { feeBps: 0, spreadBps: 0, slippageBps: 0, minUsefulTradeUsd: 0 };

describe('rotationTargets', () => {
  it('selects the strongest risk-adjusted assets and skips negatives', () => {
    const r = rotationTargets(
      {
        UP_BIG: compound(100, 0.02, 30),
        UP_SMALL: compound(100, 0.005, 30),
        DOWN: compound(100, -0.01, 30),
      },
      cfg(),
    );
    expect(r.eligible).toBe(3);
    expect(r.picks.map((p) => p.assetId)).toEqual(['UP_BIG', 'UP_SMALL']);
    expect(r.picks.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 6);
  });

  it('goes fully to cash in an all-down universe (absolute filter)', () => {
    const r = rotationTargets(
      { A: compound(100, -0.01, 30), B: compound(100, -0.02, 30) },
      cfg(),
    );
    expect(r.picks).toHaveLength(0);
    expect(r.cashWeight).toBe(1);
  });

  it('without the absolute filter, still ranks and holds the least bad', () => {
    const r = rotationTargets(
      { A: compound(100, -0.001, 30), B: compound(100, -0.02, 30) },
      cfg({ absoluteFilter: false, topN: 1 }),
    );
    expect(r.picks.map((p) => p.assetId)).toEqual(['A']);
  });

  it('excludes assets with insufficient history (no survivorship shortcut)', () => {
    const r = rotationTargets(
      { OLD: compound(100, 0.01, 30), YOUNG: compound(100, 0.05, 5) },
      cfg({ topN: 2 }),
    );
    expect(r.eligible).toBe(1);
    expect(r.picks.map((p) => p.assetId)).toEqual(['OLD']);
  });

  it('hold buffer keeps an incumbent that slipped just below the cut', () => {
    // B edges A on rank, C is behind both. With topN 1 and buffer ×2, incumbent
    // A (rank 2 ≤ buffer 2) keeps its seat; without the buffer, B takes over.
    // A shared noise pattern gives all three a comparable, NON-degenerate vol so
    // the risk-adjusted ranking follows return (smooth series rank on fp dust).
    const noisy = (r: number) =>
      compound(100, r, 30).map((v, i) => v * (1 + (i % 2 === 0 ? 0.02 : -0.02)));
    const closes = {
      A: noisy(0.01),
      B: noisy(0.012),
      C: noisy(0.002),
    };
    const withBuffer = rotationTargets(closes, cfg({ topN: 1, holdBufferMultiple: 2 }), ['A']);
    expect(withBuffer.picks.map((p) => p.assetId)).toEqual(['A']);
    const noBuffer = rotationTargets(closes, cfg({ topN: 1, holdBufferMultiple: 1 }), ['A']);
    expect(noBuffer.picks.map((p) => p.assetId)).toEqual(['B']);
    // An incumbent that collapsed out of the buffer is still evicted.
    const collapsed = rotationTargets(closes, cfg({ topN: 1, holdBufferMultiple: 2 }), ['C']);
    expect(collapsed.picks.map((p) => p.assetId)).toEqual(['B']);
  });

  it('inverse-vol weighting gives the calmer pick more weight', () => {
    const calm = compound(100, 0.01, 30);
    const wild = compound(100, 0.01, 30).map((v, i) => v * (1 + (i % 2 === 0 ? 0.05 : -0.045)));
    const r = rotationTargets({ CALM: calm, WILD: wild }, cfg({ weighting: 'inverse_vol' }));
    const calmW = r.picks.find((p) => p.assetId === 'CALM')?.weight ?? 0;
    const wildW = r.picks.find((p) => p.assetId === 'WILD')?.weight ?? 0;
    expect(calmW).toBeGreaterThan(wildW);
  });
});

describe('backtestRotation', () => {
  it('rotates into the trending asset and beats equal-weight over a mixed tape', () => {
    const n = 120;
    const closes = {
      TREND: compound(100, 0.01, n),
      FLAT: Array.from({ length: n }, () => 100),
      DOWN: compound(100, -0.008, n),
    };
    const r = backtestRotation(closes, {
      rebalanceEveryDays: 5,
      warmup: 15,
      config: cfg({ topN: 1 }),
      tradeCosts: NO_COST,
    });
    expect(r.days).toBe(n - 15);
    expect(r.rotation.totalReturnPct).toBeGreaterThan(r.equalWeight.totalReturnPct);
    expect(r.trail.at(-1)!.picks).toEqual(['TREND']);
  });

  it('handles ragged series: a young listing joins only once eligible', () => {
    const closes = {
      OLD: compound(100, 0.002, 120),
      // Young rocket: only 40 days of history, listed later.
      YOUNG: compound(10, 0.03, 40),
    };
    const r = backtestRotation(closes, {
      rebalanceEveryDays: 5,
      warmup: 15,
      config: cfg({ topN: 1, lookbackDays: 10 }),
      tradeCosts: NO_COST,
    });
    // Early picks can only be OLD; YOUNG appears in the trail later.
    const firstPicks = r.trail[0]!.picks;
    expect(firstPicks).toEqual(['OLD']);
    const youngEver = r.trail.some((t) => t.picks.includes('YOUNG'));
    expect(youngEver).toBe(true);
    expect(r.universe).toBe(2);
  });

  it('goes defensive (cash) in an all-bear universe and cushions vs the anchor', () => {
    const closes = {
      A: compound(100, -0.01, 120),
      B: compound(100, -0.012, 120),
    };
    const r = backtestRotation(closes, {
      rebalanceEveryDays: 5,
      warmup: 15,
      config: cfg({ topN: 2 }),
      tradeCosts: NO_COST,
    });
    expect(r.rotation.totalReturnPct).toBeGreaterThan(r.holdAnchor.totalReturnPct);
    expect(r.rotation.maxDrawdownPct).toBeGreaterThan(r.holdAnchor.maxDrawdownPct);
  });

  it('charges trading costs against the curve', () => {
    const closes = { A: compound(100, 0.01, 100), B: compound(100, 0.009, 100) };
    const base = { rebalanceEveryDays: 5, warmup: 15, config: cfg({ topN: 2 }) };
    const free = backtestRotation(closes, { ...base, tradeCosts: NO_COST });
    const costly = backtestRotation(closes, {
      ...base,
      tradeCosts: { feeBps: 60, spreadBps: 10, slippageBps: 15, minUsefulTradeUsd: 25 },
    });
    expect(costly.rotation.totalCostUsd).toBeGreaterThan(0);
    expect(costly.rotation.totalReturnPct).toBeLessThan(free.rotation.totalReturnPct);
  });

  it('degrades cleanly on an empty universe', () => {
    const r = backtestRotation({}, { rebalanceEveryDays: 5, warmup: 15 });
    expect(r.days).toBe(0);
    expect(r.equity).toEqual([]);
  });
});
