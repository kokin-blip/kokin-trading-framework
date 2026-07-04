import { describe, expect, it } from 'vitest';
import { runMetaLabelStudy } from '../src/core/execution/ml-meta-label';
import { FEATURE_NAMES } from '../src/core/execution/ml-features';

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

/** A deterministic pseudo-random walk of `n` daily closes. */
function walk(seed: number, n: number, vol = 0.03): number[] {
  const rand = rng(seed);
  let p = 100;
  const out = [p];
  for (let i = 0; i < n; i++) {
    p *= 1 + (rand() - 0.5) * vol;
    out.push(p);
  }
  return out;
}

describe('runMetaLabelStudy', () => {
  it('reports insufficient_data on a short series', () => {
    const r = runMetaLabelStudy(walk(1, 70));
    expect(r.verdict).toBe('insufficient_data');
    expect(r.samples).toBeLessThan(60);
  });

  it('produces a well-formed, honest readout on a longer series', () => {
    const r = runMetaLabelStudy(walk(7, 400));
    expect(['edge', 'no_edge']).toContain(r.verdict);
    expect(r.samples).toBeGreaterThanOrEqual(60);
    expect(r.folds).toBeGreaterThan(0);
    expect(r.baseRatePct).toBeGreaterThanOrEqual(0);
    expect(r.baseRatePct).toBeLessThanOrEqual(100);
    if (r.aucOos !== null) {
      expect(r.aucOos).toBeGreaterThanOrEqual(0);
      expect(r.aucOos).toBeLessThanOrEqual(1);
    }
    expect(r.weights.map((w) => w.name)).toEqual([...FEATURE_NAMES]);
  });

  it('is deterministic (same closes → same result)', () => {
    const closes = walk(42, 300);
    expect(runMetaLabelStudy(closes)).toEqual(runMetaLabelStudy(closes));
  });

  it('a pure random walk shows no reliable out-of-sample edge', () => {
    // No structure to learn → the pipeline should not claim an edge.
    const r = runMetaLabelStudy(walk(99, 500));
    expect(r.verdict).toBe('no_edge');
  });
});
