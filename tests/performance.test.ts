import { describe, expect, it } from 'vitest';
import { summarizePerformance, dayKey, type PortfolioSnapshot } from '../src/core/portfolio/performance';
import {
  openDatabase,
  upsertPortfolioSnapshot,
  listPortfolioSnapshots,
  type Db,
} from '../src/core/storage';

const DAY = 86_400_000;

function snap(at: number, valueUsd: number, costUsd: number, realizedPnlUsd = 0): PortfolioSnapshot {
  return { at, valueUsd, costUsd, realizedPnlUsd };
}

describe('summarizePerformance', () => {
  it('returns a zeroed summary for an empty series', () => {
    const s = summarizePerformance([]);
    expect(s.since).toBeNull();
    expect(s.latestValueUsd).toBeNull();
    expect(s.timeWeightedReturnPct).toBeNull();
    expect(s.series).toEqual([]);
  });

  it('handles a single snapshot (no return yet)', () => {
    const s = summarizePerformance([snap(DAY, 1000, 800)]);
    expect(s.since).toBe(DAY);
    expect(s.latestValueUsd).toBe(1000);
    expect(s.periodChangeUsd).toBe(0);
    expect(s.timeWeightedReturnPct).toBeNull();
    expect(s.totalPnlUsd).toBe(200); // value − cost + realized
  });

  it('sorts out-of-order input oldest-first', () => {
    const s = summarizePerformance([snap(3 * DAY, 1200, 800), snap(DAY, 1000, 800)]);
    expect(s.series.map((p) => p.at)).toEqual([DAY, 3 * DAY]);
    expect(s.since).toBe(DAY);
  });

  it('computes period change and percent over the window', () => {
    const s = summarizePerformance([snap(DAY, 1000, 800), snap(2 * DAY, 1100, 800)]);
    expect(s.periodChangeUsd).toBe(100);
    expect(s.periodChangePct).toBeCloseTo(10, 5);
    expect(s.netFlowUsd).toBe(0);
    expect(s.growthUsd).toBe(100);
  });

  it('separates contributions (net flow) from market growth', () => {
    // Value rose 1000→1600 but cost rose 800→1300 — $500 of that was new money.
    const s = summarizePerformance([snap(DAY, 1000, 800), snap(2 * DAY, 1600, 1300)]);
    expect(s.periodChangeUsd).toBe(600);
    expect(s.netFlowUsd).toBe(500);
    expect(s.growthUsd).toBe(100); // only $100 is actual growth
  });

  it('strips flows from the time-weighted return', () => {
    // Day1: 1000 (cost 1000). Day2: deposit 1000 → value 2000, cost 2000 (0% move).
    // Day3: value 2200, cost 2000 (+10% on 2000). TWR ≈ +10%, not +120%.
    const s = summarizePerformance([
      snap(DAY, 1000, 1000),
      snap(2 * DAY, 2000, 2000),
      snap(3 * DAY, 2200, 2000),
    ]);
    expect(s.timeWeightedReturnPct).toBeCloseTo(10, 4);
  });

  it('tracks max drawdown and best/worst step', () => {
    const s = summarizePerformance([
      snap(DAY, 1000, 1000),
      snap(2 * DAY, 1200, 1000), // +20% (best)
      snap(3 * DAY, 900, 1000), // -25% step (worst), peak was 1200 → -25% DD
    ]);
    expect(s.bestDayPct).toBeCloseTo(20, 5);
    expect(s.worstDayPct).toBeCloseTo(-25, 5);
    expect(s.maxDrawdownPct).toBeCloseTo(-25, 5);
  });
});

describe('dayKey', () => {
  it('normalizes any moment to its UTC day-start', () => {
    const noon = Date.UTC(2026, 5, 30, 12, 34, 56);
    expect(dayKey(noon)).toBe(Date.UTC(2026, 5, 30, 0, 0, 0));
  });
});

describe('portfolio_snapshots storage', () => {
  function freshDb(): Db {
    return openDatabase(':memory:');
  }

  it('round-trips a snapshot, keyed to the day-start', () => {
    const db = freshDb();
    const noon = Date.UTC(2026, 5, 30, 12, 0, 0);
    upsertPortfolioSnapshot(snap(noon, 1000, 800, 50), db);
    const rows = listPortfolioSnapshots(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.at).toBe(dayKey(noon));
    expect(rows[0]!.valueUsd).toBe(1000);
    expect(rows[0]!.realizedPnlUsd).toBe(50);
    db.close();
  });

  it('upserts within a day (last write wins, one row per day)', () => {
    const db = freshDb();
    const morning = Date.UTC(2026, 5, 30, 9, 0, 0);
    const evening = Date.UTC(2026, 5, 30, 21, 0, 0);
    upsertPortfolioSnapshot(snap(morning, 1000, 800), db);
    upsertPortfolioSnapshot(snap(evening, 1100, 800), db);
    const rows = listPortfolioSnapshots(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.valueUsd).toBe(1100);
    db.close();
  });

  it('filters by sinceMs', () => {
    const db = freshDb();
    upsertPortfolioSnapshot(snap(1 * DAY, 100, 100), db);
    upsertPortfolioSnapshot(snap(10 * DAY, 200, 100), db);
    expect(listPortfolioSnapshots(db, 5 * DAY)).toHaveLength(1);
    db.close();
  });
});
