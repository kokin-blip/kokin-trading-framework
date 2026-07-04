/**
 * Evidence tracker — the visible path to the LIVE gate. Pure (CLAUDE.md §2).
 *
 * CLAUDE.md §6: LIVE trading only earns *consideration* when a signal-driven
 * paper track beats buy-and-hold AND passive on risk-adjusted return over a
 * meaningful out-of-sample sample, and the lead survives the multiple-testing
 * bar. This module turns that sentence into a concrete, honest checklist and a
 * daily trail (is DSR trending toward 95%, or not?), so "when could I trust
 * this with real money" is a progress readout instead of a mystery.
 *
 * Meeting the checklist does NOT unlock anything: live execution remains
 * hard-disabled and would be a separate, deliberate, explicitly-authorized
 * build. This is a measuring stick, not a key.
 */

import type { StrategyBacktestResult } from './strategy-backtest';

/** One day's honest read of the evidence, derived from the scoreboard. */
export interface EvidenceSnapshot {
  /** Day-start timestamp, ms (one row per day). */
  dayMs: number;
  /** Leading active strategy by per-day Sharpe. */
  leader: string;
  /** Deflated Sharpe: P(leader beats the field's search luck), 0–1. */
  dsr: number | null;
  /** Probabilistic Sharpe vs 0, 0–1. */
  psr: number | null;
  sigVerdict: 'significant' | 'inconclusive' | 'no_edge' | 'insufficient_data';
  wfVerdict: 'adds_value' | 'matches_passive' | 'lags_passive' | 'insufficient_data';
  leaderSortino: number | null;
  holdSortino: number | null;
  passiveSortino: number | null;
  /** Tradeable days the scoreboard judged. */
  sampleDays: number;
}

export interface EvidenceGateItem {
  id: 'significance' | 'walk_forward' | 'beats_benchmarks' | 'sample_size';
  label: string;
  met: boolean;
  /** Plain-English state, e.g. "DSR 92% — needs ≥95%". */
  detail: string;
}

export interface EvidenceGateStatus {
  items: EvidenceGateItem[];
  /** True only when every item is met. */
  allMet: boolean;
  /** The honest headline for the card. */
  summary: string;
}

/** Sample floor for a "meaningful" out-of-sample window (§6), in tradeable days. */
export const EVIDENCE_MIN_SAMPLE_DAYS = 365;

const TRACK_SORTINO = (r: StrategyBacktestResult, name: string): number | null => {
  if (name === 'passive' || name === 'signal' || name === 'momentum' || name === 'voltarget' || name === 'trendvol') {
    return r[name].metrics.sortino;
  }
  return null;
};

/** Map a scoreboard run to the day's evidence snapshot (pure). */
export function evidenceFromBacktest(r: StrategyBacktestResult, dayMs: number): EvidenceSnapshot {
  return {
    dayMs,
    leader: r.significance.leader,
    dsr: r.significance.dsr,
    psr: r.significance.psr,
    sigVerdict: r.significance.verdict,
    wfVerdict: r.walkForward.verdict,
    leaderSortino: TRACK_SORTINO(r, r.significance.leader),
    holdSortino: r.hold.metrics.sortino,
    passiveSortino: r.passive.metrics.sortino,
    sampleDays: r.days,
  };
}

const pct = (x: number | null): string =>
  x === null || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`;
const f2 = (x: number | null): string =>
  x === null || !Number.isFinite(x) ? '—' : x.toFixed(2);

/** Evaluate the LIVE-gate checklist for one snapshot (pure). */
export function evidenceGateChecklist(s: EvidenceSnapshot): EvidenceGateStatus {
  const sigMet = s.sigVerdict === 'significant';
  const wfMet = s.wfVerdict === 'adds_value';
  const beatsHold =
    s.leaderSortino !== null && (s.holdSortino === null || s.leaderSortino > s.holdSortino);
  const beatsPassive =
    s.leaderSortino !== null && (s.passiveSortino === null || s.leaderSortino > s.passiveSortino);
  const benchMet = beatsHold && beatsPassive;
  const sampleMet = s.sampleDays >= EVIDENCE_MIN_SAMPLE_DAYS;

  const items: EvidenceGateItem[] = [
    {
      id: 'significance',
      label: 'Lead survives the luck test (DSR ≥ 95%)',
      met: sigMet,
      detail: sigMet
        ? `DSR ${pct(s.dsr)} — "${s.leader}" is unlikely to be just the luckiest track raced.`
        : `DSR ${pct(s.dsr)} (PSR ${pct(s.psr)}) — needs ≥95% before the lead counts as more than search luck.`,
    },
    {
      id: 'walk_forward',
      label: 'Adds value out-of-sample (walk-forward)',
      met: wfMet,
      detail: wfMet
        ? 'Picking the leader-so-far beat holding and passive across the held-out folds.'
        : 'Adaptive selection has not beaten the passive benchmarks out-of-sample yet.',
    },
    {
      id: 'beats_benchmarks',
      label: 'Leader beats buy-and-hold AND passive on Sortino',
      met: benchMet,
      detail: `${s.leader} ${f2(s.leaderSortino)} vs hold ${f2(s.holdSortino)} / passive ${f2(s.passiveSortino)}.`,
    },
    {
      id: 'sample_size',
      label: `Meaningful sample (≥ ${EVIDENCE_MIN_SAMPLE_DAYS} tradeable days)`,
      met: sampleMet,
      detail: `${s.sampleDays} days judged so far.`,
    },
  ];

  const metCount = items.filter((i) => i.met).length;
  const allMet = metCount === items.length;
  const summary = allMet
    ? 'The evidence bar is met — that still only earns a conversation. LIVE execution stays disabled and would be a separate, deliberate build.'
    : `${metCount} of ${items.length} evidence checks met. Every check must hold before live trading is even a conversation — and paper results never guarantee live ones.`;
  return { items, allMet, summary };
}
