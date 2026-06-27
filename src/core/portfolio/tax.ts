/**
 * Tax summary — aggregates realized {@link Disposal}s into the headline numbers
 * a tax view shows: year-to-date vs all-time realized P&L, each split into
 * short- vs long-term. Pure (CLAUDE.md §2): disposals + a clock-value in, totals
 * out. The caller supplies `now` so the YTD boundary is deterministic/testable.
 */

import type { Disposal } from '../types';

export interface TaxSummary {
  /** Realized P&L for the current calendar year. */
  ytdRealizedUsd: number;
  /** Realized P&L across all recorded disposals. */
  allTimeRealizedUsd: number;
  /** All-time realized P&L from short-term (≤1y) disposals. */
  shortTermRealizedUsd: number;
  /** All-time realized P&L from long-term (>1y) disposals. */
  longTermRealizedUsd: number;
  /** YTD realized P&L from short-term disposals. */
  ytdShortTermUsd: number;
  /** YTD realized P&L from long-term disposals. */
  ytdLongTermUsd: number;
  /** Total disposals recorded. */
  disposalCount: number;
}

/** First millisecond of the calendar year containing `now` (local time). */
function startOfYear(now: number): number {
  return new Date(new Date(now).getFullYear(), 0, 1).getTime();
}

export function summarizeDisposals(disposals: Disposal[], now: number): TaxSummary {
  const yearStart = startOfYear(now);
  const s: TaxSummary = {
    ytdRealizedUsd: 0,
    allTimeRealizedUsd: 0,
    shortTermRealizedUsd: 0,
    longTermRealizedUsd: 0,
    ytdShortTermUsd: 0,
    ytdLongTermUsd: 0,
    disposalCount: disposals.length,
  };
  for (const d of disposals) {
    s.allTimeRealizedUsd += d.realizedPnlUsd;
    if (d.longTerm) s.longTermRealizedUsd += d.realizedPnlUsd;
    else s.shortTermRealizedUsd += d.realizedPnlUsd;
    if (d.disposedAt >= yearStart) {
      s.ytdRealizedUsd += d.realizedPnlUsd;
      if (d.longTerm) s.ytdLongTermUsd += d.realizedPnlUsd;
      else s.ytdShortTermUsd += d.realizedPnlUsd;
    }
  }
  return s;
}
