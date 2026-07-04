import { describe, expect, it } from 'vitest';
import { FEATURE_NAMES, FEATURE_WARMUP, featureRow, rsi } from '../src/core/execution/ml-features';
import { labelSeries, tripleBarrierLabel } from '../src/core/execution/ml-labeling';
import { purgedKFold, type Span } from '../src/core/execution/ml-purged-cv';
import { predictProba, trainLogistic } from '../src/core/execution/ml-logistic';

/** Oscillating series (±`amp`) so realized vol is non-zero, length n. */
function osc(base: number, amp: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => base + (i % 2 === 0 ? amp : -amp));
}

describe('ml-features', () => {
  it('returns null before warmup and a full row after', () => {
    const closes = osc(100, 1, 80);
    expect(featureRow(closes, FEATURE_WARMUP - 1)).toBeNull();
    const row = featureRow(closes, 70);
    expect(row).not.toBeNull();
    expect(row!).toHaveLength(FEATURE_NAMES.length);
    expect(row!.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('is look-ahead-free: a future change does not alter a past row', () => {
    const a = osc(100, 1, 80);
    const b = a.slice();
    b[75] = 999; // mutate the future
    expect(featureRow(a, 70)).toEqual(featureRow(b, 70));
  });

  it('RSI is 100 for a monotonic rise', () => {
    const rising = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(rising, 20, 14)).toBe(100);
  });
});

describe('ml-labeling (triple barrier)', () => {
  it('labels a sharp rally as a win at the profit barrier', () => {
    const closes = [...osc(100, 1, 25), 130]; // small vol then +30% jump
    const s = tripleBarrierLabel(closes, 24);
    expect(s).not.toBeNull();
    expect(s!.label).toBe(1);
    expect(s!.exitIdx).toBe(25);
  });

  it('labels a sharp drop as a loss at the stop barrier', () => {
    const closes = [...osc(100, 1, 25), 70]; // −30% jump
    const s = tripleBarrierLabel(closes, 24);
    expect(s!.label).toBe(0);
    expect(s!.exitIdx).toBe(25);
  });

  it('labelSeries yields spans with exitIdx ≥ entryIdx', () => {
    const closes = osc(100, 2, 120);
    const spans = labelSeries(closes, FEATURE_WARMUP);
    expect(spans.length).toBeGreaterThan(0);
    expect(spans.every((s) => s.exitIdx >= s.entryIdx)).toBe(true);
  });
});

describe('ml-purged-cv', () => {
  it('purges overlapping spans and embargoes the following sample', () => {
    // 10 samples, each spanning 3 days [i, i+2] → neighbors overlap.
    const spans: Span[] = Array.from({ length: 10 }, (_, i) => ({ entryIdx: i, exitIdx: i + 2 }));
    const folds = purgedKFold(spans, 2, 0.02);
    expect(folds).toHaveLength(2);
    const f0 = folds[0]!;
    expect(f0.testIdx).toEqual([0, 1, 2, 3, 4]);
    // Test window = [0,6]; samples 5,6 overlap → purged; sample 7 → embargoed.
    expect(f0.trainIdx).not.toContain(5);
    expect(f0.trainIdx).not.toContain(6);
    expect(f0.trainIdx).not.toContain(7);
    expect(f0.trainIdx).toContain(8);
    expect(f0.trainIdx).toContain(9);
  });

  it('test folds partition all samples in time order', () => {
    const spans: Span[] = Array.from({ length: 12 }, (_, i) => ({ entryIdx: i, exitIdx: i }));
    const folds = purgedKFold(spans, 3);
    const allTest = folds.flatMap((f) => f.testIdx).sort((a, b) => a - b);
    expect(allTest).toEqual([...Array(12).keys()]);
  });
});

describe('ml-logistic', () => {
  it('learns a separable pattern', () => {
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 60; i++) {
      X.push([1 + Math.random() * 0.1]); // class 1: feature ~1
      y.push(1);
      X.push([-1 - Math.random() * 0.1]); // class 0: feature ~−1
      y.push(0);
    }
    const model = trainLogistic(X, y);
    expect(predictProba(model, [1])).toBeGreaterThan(0.5);
    expect(predictProba(model, [-1])).toBeLessThan(0.5);
  });

  it('falls back to the base rate when only one class is present', () => {
    const model = trainLogistic([[0.5], [0.2], [0.9]], [1, 1, 1]);
    expect(predictProba(model, [0.4])).toBeGreaterThan(0.9); // ~all-positive
  });
});
