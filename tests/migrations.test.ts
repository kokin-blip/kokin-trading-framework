import { describe, expect, it } from 'vitest';
import {
  openDatabase,
  upsertDailyCloses,
  listDailyCloses,
  latestDailyCloseTime,
  type Db,
} from '../src/core/storage';

function tableNames(db: Db): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

describe('schema migrations', () => {
  it('drops the inert memecoin tables but keeps the kokincrypto ledger', () => {
    const db = openDatabase(':memory:');
    const tables = tableNames(db);

    for (const dead of [
      'tokens',
      'deployers',
      'trades',
      'risk_reports',
      'token_history',
      'signals',
      'sim_accounts',
      'sim_positions',
      'sim_equity',
      'tracked_wallets',
      'wallet_hits',
    ]) {
      expect(tables.has(dead), `${dead} should be dropped`).toBe(false);
    }

    for (const kept of [
      'app_settings',
      'tax_lots',
      'disposals',
      'allocation_targets',
      'portfolio_snapshots',
      'user_disclaimer_acceptances',
      'daily_closes',
    ]) {
      expect(tables.has(kept), `${kept} should exist`).toBe(true);
    }
    db.close();
  });
});

describe('daily_closes cache', () => {
  const DAY = 86_400;

  it('round-trips closes oldest-first and reports the latest cached time', () => {
    const db = openDatabase(':memory:');
    expect(latestDailyCloseTime('bitcoin', db)).toBeNull();
    expect(listDailyCloses('bitcoin', db)).toEqual([]);

    upsertDailyCloses(
      'bitcoin',
      [
        { timeS: 2 * DAY, close: 20 },
        { timeS: 1 * DAY, close: 10 },
      ],
      db,
    );
    upsertDailyCloses('ethereum', [{ timeS: 3 * DAY, close: 99 }], db);

    expect(listDailyCloses('bitcoin', db)).toEqual([
      { timeS: 1 * DAY, close: 10 },
      { timeS: 2 * DAY, close: 20 },
    ]);
    expect(latestDailyCloseTime('bitcoin', db)).toBe(2 * DAY);
    db.close();
  });

  it('upserting an overlapping window overwrites instead of duplicating', () => {
    const db = openDatabase(':memory:');
    upsertDailyCloses('bitcoin', [{ timeS: DAY, close: 10 }], db);
    // The delta fetch re-covers the last cached day: the partial close finalizes.
    upsertDailyCloses(
      'bitcoin',
      [
        { timeS: DAY, close: 11 },
        { timeS: 2 * DAY, close: 12 },
      ],
      db,
    );
    expect(listDailyCloses('bitcoin', db)).toEqual([
      { timeS: DAY, close: 11 },
      { timeS: 2 * DAY, close: 12 },
    ]);
    db.close();
  });
});
