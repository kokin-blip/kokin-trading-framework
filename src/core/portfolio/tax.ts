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

/** The calendar years (descending) that have at least one disposal. */
export function disposalYears(disposals: Disposal[]): number[] {
  const years = new Set<number>();
  for (const d of disposals) years.add(new Date(d.disposedAt).getFullYear());
  return [...years].sort((a, b) => b - a);
}

/** RFC-4180-safe CSV cell: quote when it contains a comma, quote, or newline. */
function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Render disposals to a CSV the user can hand to an accountant or import. Filters
 * to a calendar `year` when given. Columns mirror what a gains report needs:
 * asset, quantity, date sold, proceeds, cost basis, gain/loss, term, method.
 * Rows are oldest-first within the file. Pure so it's testable without the disk.
 */
export function disposalsToCsv(disposals: Disposal[], year?: number): string {
  const rows = disposals
    .filter((d) => year === undefined || new Date(d.disposedAt).getFullYear() === year)
    .sort((a, b) => a.disposedAt - b.disposedAt);
  const header = [
    'Asset',
    'Symbol',
    'Quantity',
    'Date Sold',
    'Proceeds (USD)',
    'Cost Basis (USD)',
    'Gain/Loss (USD)',
    'Term',
    'Method',
    'Source',
  ];
  const lines = [header.join(',')];
  for (const d of rows) {
    lines.push(
      [
        csvCell(d.asset.name),
        csvCell(d.asset.symbol),
        csvCell(d.quantity),
        csvCell(new Date(d.disposedAt).toISOString().slice(0, 10)),
        csvCell(d.proceedsUsd.toFixed(2)),
        csvCell(d.costBasisUsd.toFixed(2)),
        csvCell(d.realizedPnlUsd.toFixed(2)),
        csvCell(d.longTerm ? 'Long' : 'Short'),
        csvCell(d.method),
        csvCell(d.source),
      ].join(','),
    );
  }
  return lines.join('\n');
}
