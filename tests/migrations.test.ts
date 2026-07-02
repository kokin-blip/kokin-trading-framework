import { describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../src/core/storage';

function tableNames(db: Db): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

describe('schema migrations', () => {
  it('drops the inert memecoin tables but keeps the kokintrader ledger', () => {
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
    ]) {
      expect(tables.has(kept), `${kept} should exist`).toBe(true);
    }
    db.close();
  });
});
