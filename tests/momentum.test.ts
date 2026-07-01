import { describe, expect, it } from 'vitest';
import { momentumStat, momentumTargets } from '../src/core/execution/momentum';

function linear(start: number, step: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => start + step * i);
}

function compound(start: number, dailyReturn: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => start * (1 + dailyReturn) ** i);
}

function alternating(start: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => start + i + (i % 2 === 0 ? 12 : -12));
}

const base = [
  { assetId: 'BTC', weight: 0.5 },
  { assetId: 'ETH', weight: 0.5 },
];

describe('momentumStat', () => {
  it('returns null when history is shorter than the lookback', () => {
    expect(momentumStat('BTC', [100, 101], { lookbackDays: 5, volatilityDays: 3, maxRelativeTilt: 0.3, defensiveScale: 0.4, targetVolatilityPct: 55 })).toBeNull();
  });

  it('computes lookback return and annualized volatility', () => {
    const stat = momentumStat('BTC', linear(100, 1, 120));
    expect(stat).not.toBeNull();
    expect(stat!.returnPct).toBeGreaterThan(0);
    expect(stat!.volatilityPct).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(stat!.riskAdjustedMomentum)).toBe(true);
  });
});

describe('momentumTargets', () => {
  it('overweights the stronger positive-momentum asset', () => {
    const r = momentumTargets(base, {
      BTC: compound(100, 0.01, 140),
      ETH: compound(100, 0.001, 140),
    });
    const btc = r.targets.find((t) => t.assetId === 'BTC')!;
    const eth = r.targets.find((t) => t.assetId === 'ETH')!;
    expect(btc.weight).toBeGreaterThan(eth.weight);
    expect(r.cashWeight).toBeCloseTo(0, 5);
  });

  it('raises cash when every asset has negative absolute momentum', () => {
    const falling = linear(300, -1, 140);
    const r = momentumTargets(base, { BTC: falling, ETH: falling });
    expect(r.cashWeight).toBeGreaterThan(0.5);
    expect(r.targets.reduce((s, t) => s + t.weight, 0)).toBeLessThan(0.5);
  });

  it('scales down a high-volatility asset even when its return is positive', () => {
    const calm = linear(100, 1, 140);
    const choppy = alternating(100, 140);
    const r = momentumTargets(base, { BTC: calm, ETH: choppy }, { lookbackDays: 90, volatilityDays: 30, maxRelativeTilt: 0, defensiveScale: 1, targetVolatilityPct: 25 });
    const btc = r.targets.find((t) => t.assetId === 'BTC')!;
    const eth = r.targets.find((t) => t.assetId === 'ETH')!;
    expect(eth.weight).toBeLessThan(btc.weight);
    expect(r.cashWeight).toBeGreaterThan(0);
  });

  it('drops assets without enough history and reports their weight as zero', () => {
    const r = momentumTargets(base, { BTC: linear(100, 1, 140), ETH: [100, 101] });
    expect(r.targets.find((t) => t.assetId === 'BTC')!.weight).toBeGreaterThan(0);
    expect(r.targets.find((t) => t.assetId === 'ETH')!.weight).toBe(0);
  });
});
