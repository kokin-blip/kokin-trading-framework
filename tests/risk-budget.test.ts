import { describe, expect, it } from 'vitest';
import {
  alignReturns,
  correlation,
  covariance,
  dailyReturns,
  hrpWeights,
  inverseVolWeights,
  quasiDiag,
  riskBudgetWeights,
  singleLinkage,
} from '../src/core/portfolio/risk-budget';

/** Deterministic PRNG so the synthetic return series are stable across runs. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('dailyReturns', () => {
  it('computes simple returns and drops nothing weird', () => {
    expect(dailyReturns([100, 110, 99])).toEqual([expect.closeTo(0.1, 5), expect.closeTo(-0.1, 5)]);
  });
  it('guards non-positive/NaN prices as 0 return', () => {
    expect(dailyReturns([0, 100])).toEqual([0]);
  });
});

describe('covariance / correlation', () => {
  it('perfectly correlated series → corr 1; scaled copy still 1', () => {
    const a = [0.01, -0.02, 0.03, -0.01, 0.02];
    const b = a.map((x) => x * 3);
    const corr = correlation(covariance([a, b]));
    expect(corr[0]![1]!).toBeCloseTo(1, 6);
  });
  it('negated series → corr -1', () => {
    const a = [0.01, -0.02, 0.03, -0.01, 0.02];
    const b = a.map((x) => -x);
    const corr = correlation(covariance([a, b]));
    expect(corr[0]![1]!).toBeCloseTo(-1, 6);
  });
});

describe('inverseVolWeights', () => {
  it('gives the calmer asset more weight, roughly in inverse-vol proportion', () => {
    const rand = rng(7);
    const T = 250;
    const calm = Array.from({ length: T }, () => (rand() - 0.5) * 0.01);
    const wild = Array.from({ length: T }, () => (rand() - 0.5) * 0.04); // ~4x vol
    const w = inverseVolWeights([calm, wild]);
    expect(sum(w)).toBeCloseTo(1, 6);
    expect(w[0]!).toBeGreaterThan(w[1]!);
    expect(w[0]! / w[1]!).toBeGreaterThan(2.5); // calm carries ~4x the wild asset
  });
});

describe('singleLinkage / quasiDiag', () => {
  it('orders two obvious clusters contiguously', () => {
    // 0,1 close; 2,3 close; the two pairs far apart.
    const d = [
      [0, 0.1, 1, 1],
      [0.1, 0, 1, 1],
      [1, 1, 0, 0.1],
      [1, 1, 0.1, 0],
    ];
    const order = quasiDiag(singleLinkage(d), 4);
    expect([...order].sort()).toEqual([0, 1, 2, 3]); // permutation of all leaves
    // the two tight pairs stay adjacent
    const pos = new Map(order.map((v, i) => [v, i]));
    expect(Math.abs(pos.get(0)! - pos.get(1)!)).toBe(1);
    expect(Math.abs(pos.get(2)! - pos.get(3)!)).toBe(1);
  });
});

describe('hrpWeights — correlation awareness', () => {
  it('down-weights a redundant correlated pair vs. an independent asset', () => {
    const rand = rng(42);
    const T = 300;
    const f = Array.from({ length: T }, () => (rand() - 0.5) * 0.04);
    const g = Array.from({ length: T }, () => (rand() - 0.5) * 0.04);
    const a0 = f.slice();
    const a1 = f.map((x) => x + (rand() - 0.5) * 0.002); // ≈ a0 (corr ~1)
    const a2 = g.slice(); // independent, similar vol

    const w = hrpWeights([a0, a1, a2]);
    expect(sum(w)).toBeCloseTo(1, 6);
    expect(w.every((x) => x >= 0 && x <= 1)).toBe(true);

    // The independent asset should carry more than either twin, and the twins'
    // combined weight should be comparable to the single independent asset (~0.5).
    expect(w[2]!).toBeGreaterThan(w[0]!);
    expect(w[2]!).toBeGreaterThan(w[1]!);
    expect(w[2]!).toBeGreaterThan(0.4);

    // ...and HRP puts MORE on the independent asset than naive inverse-vol would,
    // because inverse-vol ignores the redundancy of the correlated twins.
    const iv = inverseVolWeights([a0, a1, a2]);
    expect(w[2]!).toBeGreaterThan(iv[2]!);
  });

  it('single asset → full weight', () => {
    expect(hrpWeights([[0.01, 0.02, -0.01]])).toEqual([1]);
  });
});

describe('riskBudgetWeights (closes → weights)', () => {
  const walk = (seed: number, n: number, scale: number): number[] => {
    const rand = rng(seed);
    let p = 100;
    const closes = [p];
    for (let i = 0; i < n; i++) {
      p *= 1 + (rand() - 0.5) * scale;
      closes.push(p);
    }
    return closes;
  };

  it('returns normalized weights from close series', () => {
    const w = riskBudgetWeights([walk(1, 120, 0.02), walk(2, 120, 0.06)], 'inverse_vol');
    expect(w).not.toBeNull();
    expect(sum(w!)).toBeCloseTo(1, 6);
    expect(w![0]!).toBeGreaterThan(w![1]!); // calmer walk gets more
  });

  it('returns null with too little overlapping history (falls back)', () => {
    expect(riskBudgetWeights([walk(1, 10, 0.02), walk(2, 10, 0.02)], 'hrp', 30)).toBeNull();
  });

  it('returns null with fewer than two assets', () => {
    expect(riskBudgetWeights([walk(1, 120, 0.02)], 'hrp')).toBeNull();
  });

  it('hrp over close series is a valid simplex', () => {
    const w = riskBudgetWeights([walk(1, 200, 0.03), walk(2, 200, 0.03), walk(3, 200, 0.05)], 'hrp');
    expect(w).not.toBeNull();
    expect(sum(w!)).toBeCloseTo(1, 6);
    expect(w!.every((x) => x >= 0)).toBe(true);
  });
});

describe('alignReturns', () => {
  it('null when an asset is too short', () => {
    const long = Array.from({ length: 60 }, (_, i) => 100 + i);
    const short = [100, 101, 102];
    expect(alignReturns([long, short], 30)).toBeNull();
  });
});
