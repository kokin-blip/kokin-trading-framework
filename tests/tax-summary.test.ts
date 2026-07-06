import { describe, expect, it } from 'vitest';
import { summarizeDisposals } from '../src/core/portfolio/tax';
import type { AssetRef, Disposal } from '../src/core/types';

// A fixed "now" inside 2026 so the YTD boundary is deterministic.
const NOW = new Date('2026-06-15T00:00:00Z').getTime();
const THIS_YEAR = new Date('2026-03-01T00:00:00Z').getTime();
const LAST_YEAR = new Date('2025-08-01T00:00:00Z').getTime();

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}

function disposal(
  id: string,
  realizedPnlUsd: number,
  longTerm: boolean,
  disposedAt: number,
): Disposal {
  return {
    id,
    asset: asset('BTC'),
    quantity: 1,
    proceedsUsd: 100 + realizedPnlUsd,
    costBasisUsd: 100,
    realizedPnlUsd,
    longTerm,
    disposedAt,
    method: 'fifo',
    source: 'manual',
  };
}

describe('summarizeDisposals', () => {
  it('returns all-zero totals for an empty ledger', () => {
    const s = summarizeDisposals([], NOW);
    expect(s).toEqual({
      ytdRealizedUsd: 0,
      allTimeRealizedUsd: 0,
      shortTermRealizedUsd: 0,
      longTermRealizedUsd: 0,
      ytdShortTermUsd: 0,
      ytdLongTermUsd: 0,
      disposalCount: 0,
    });
  });

  it('splits realized P&L by holding-period class and YTD boundary', () => {
    const s = summarizeDisposals(
      [
        disposal('a', 500, false, THIS_YEAR), // YTD, short
        disposal('b', 300, true, THIS_YEAR), // YTD, long
        disposal('c', -200, false, LAST_YEAR), // prior year, short
      ],
      NOW,
    );
    expect(s.disposalCount).toBe(3);
    expect(s.allTimeRealizedUsd).toBe(600); // 500 + 300 - 200
    expect(s.shortTermRealizedUsd).toBe(300); // 500 - 200
    expect(s.longTermRealizedUsd).toBe(300);
    expect(s.ytdRealizedUsd).toBe(800); // 500 + 300, last-year excluded
    expect(s.ytdShortTermUsd).toBe(500);
    expect(s.ytdLongTermUsd).toBe(300);
  });

  it('counts a disposal exactly at the year start as YTD', () => {
    const yearStart = new Date(2026, 0, 1).getTime();
    const s = summarizeDisposals([disposal('d', 100, false, yearStart)], NOW);
    expect(s.ytdRealizedUsd).toBe(100);
  });
});
