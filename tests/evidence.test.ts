import { describe, expect, it } from 'vitest';
import {
  evidenceFromBacktest,
  evidenceGateChecklist,
  EVIDENCE_MIN_SAMPLE_DAYS,
  type EvidenceSnapshot,
} from '../src/core/execution/evidence';
import { backtestStrategies } from '../src/core/execution/strategy-backtest';

function snap(over: Partial<EvidenceSnapshot> = {}): EvidenceSnapshot {
  return {
    dayMs: 0,
    leader: 'trendvol',
    dsr: 0.96,
    psr: 0.99,
    sigVerdict: 'significant',
    wfVerdict: 'adds_value',
    leaderSortino: 0.6,
    holdSortino: 0.2,
    passiveSortino: 0.1,
    sampleDays: 900,
    ...over,
  };
}

describe('evidenceGateChecklist', () => {
  it('all four checks met → allMet, sober summary', () => {
    const g = evidenceGateChecklist(snap());
    expect(g.items).toHaveLength(4);
    expect(g.items.every((i) => i.met)).toBe(true);
    expect(g.allMet).toBe(true);
    expect(g.summary).toContain('stays disabled');
  });

  it('fails significance below the 95% bar', () => {
    const g = evidenceGateChecklist(snap({ sigVerdict: 'inconclusive', dsr: 0.92 }));
    expect(g.allMet).toBe(false);
    const sig = g.items.find((i) => i.id === 'significance')!;
    expect(sig.met).toBe(false);
    expect(sig.detail).toContain('92%');
    expect(g.summary).toContain('3 of 4');
  });

  it('fails the benchmark check when the leader does not beat hold or passive', () => {
    const g1 = evidenceGateChecklist(snap({ leaderSortino: 0.15, holdSortino: 0.2 }));
    expect(g1.items.find((i) => i.id === 'beats_benchmarks')!.met).toBe(false);
    const g2 = evidenceGateChecklist(snap({ leaderSortino: null }));
    expect(g2.items.find((i) => i.id === 'beats_benchmarks')!.met).toBe(false);
  });

  it('fails the sample check under the floor', () => {
    const g = evidenceGateChecklist(snap({ sampleDays: EVIDENCE_MIN_SAMPLE_DAYS - 1 }));
    expect(g.items.find((i) => i.id === 'sample_size')!.met).toBe(false);
  });

  it('walk-forward must be adds_value, not merely matching', () => {
    const g = evidenceGateChecklist(snap({ wfVerdict: 'matches_passive' }));
    expect(g.items.find((i) => i.id === 'walk_forward')!.met).toBe(false);
  });
});

describe('evidenceFromBacktest', () => {
  it('maps a real scoreboard run into a snapshot with the leader Sortino', () => {
    const saw = Array.from({ length: 160 }, (_, i) => 100 + (i % 2 === 0 ? i * 0.5 : i * 0.5 - 2));
    const r = backtestStrategies(
      { BTC: saw, ETH: saw },
      [
        { assetId: 'BTC', weight: 0.5 },
        { assetId: 'ETH', weight: 0.5 },
      ],
      {
        warmup: 5,
        rebalanceEveryDays: 4,
        commissionPct: 0,
        evalSignal: () => ({ action: 'hold', rsi: 50, regime: 'calm' }),
      },
    );
    const s = evidenceFromBacktest(r, 123);
    expect(s.dayMs).toBe(123);
    expect(s.leader).toBe(r.significance.leader);
    expect(s.sampleDays).toBe(r.days);
    expect(['significant', 'inconclusive', 'no_edge', 'insufficient_data']).toContain(s.sigVerdict);
    // Leader Sortino must come from the named leader's track.
    if (s.leader === 'passive') expect(s.leaderSortino).toBe(r.passive.metrics.sortino);
  });
});
