import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  openDatabase,
  upsertTaxLot,
  saveTaxLots,
  listTaxLots,
  updateLotRemaining,
  deleteTaxLot,
  insertDisposal,
  insertDisposals,
  deleteDisposalsBySource,
  listDisposals,
  getAllocationPolicy,
  saveAllocationPolicy,
  type Db,
} from '../src/core/storage';
import type { AssetRef, Disposal, TaxLot } from '../src/core/types';

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}
function lot(id: string, assetId: string, qty: number, costUsd: number, acquiredAt: number): TaxLot {
  return { id, asset: asset(assetId), quantity: qty, remaining: qty, costUsd, acquiredAt, source: 'manual', externalId: null };
}
function disposal(id: string, assetId: string): Disposal {
  return {
    id,
    asset: asset(assetId),
    quantity: 1,
    proceedsUsd: 100,
    costBasisUsd: 60,
    realizedPnlUsd: 40,
    longTerm: true,
    disposedAt: 1_000,
    method: 'fifo',
    source: 'manual',
  };
}

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
});
afterEach(() => {
  db.close();
});

describe('tax_lots CRUD', () => {
  it('upserts and lists lots, updating only remaining on conflict', () => {
    upsertTaxLot(lot('a', 'BTC', 2, 20_000, 100), db);
    upsertTaxLot({ ...lot('a', 'BTC', 2, 20_000, 100), remaining: 1 }, db); // same id → remaining only
    const lots = listTaxLots(db);
    expect(lots).toHaveLength(1);
    expect(lots[0]!.remaining).toBe(1);
    expect(lots[0]!.quantity).toBe(2); // acquisition facts unchanged
    expect(lots[0]!.asset.coinbaseProductId).toBe('BTC-USD');
  });

  it('filters open lots and supports remaining-update + delete', () => {
    saveTaxLots([lot('a', 'BTC', 1, 10_000, 100), lot('b', 'ETH', 1, 2_000, 200)], db);
    updateLotRemaining('a', 0, db);
    expect(listTaxLots(db, true).map((l) => l.id)).toEqual(['b']); // only open
    expect(listTaxLots(db)).toHaveLength(2); // all
    deleteTaxLot('a', db);
    expect(listTaxLots(db)).toHaveLength(1);
  });
});

describe('disposals', () => {
  it('records disposals (idempotent on id) and scopes by asset', () => {
    insertDisposals([disposal('d1', 'BTC'), disposal('d2', 'ETH')], db);
    insertDisposal(disposal('d1', 'BTC'), db); // duplicate id ignored
    expect(listDisposals(db)).toHaveLength(2);
    const btc = listDisposals(db, 'BTC');
    expect(btc).toHaveLength(1);
    expect(btc[0]!).toMatchObject({ realizedPnlUsd: 40, longTerm: true, method: 'fifo' });
  });

  it('round-trips source and deletes only matching-source disposals', () => {
    insertDisposals(
      [
        { ...disposal('m1', 'BTC'), source: 'manual' },
        { ...disposal('c1', 'ETH'), source: 'coinbase' },
        { ...disposal('c2', 'SOL'), source: 'coinbase' },
      ],
      db,
    );
    expect(listDisposals(db).map((d) => d.source).sort()).toEqual(['coinbase', 'coinbase', 'manual']);
    deleteDisposalsBySource('coinbase', db);
    const left = listDisposals(db);
    expect(left).toHaveLength(1);
    expect(left[0]!.source).toBe('manual');
  });
});

describe('allocation policy', () => {
  it('defaults to empty targets at the default band when unset', () => {
    const p = getAllocationPolicy(db);
    expect(p.targets).toEqual([]);
    expect(p.rebalanceBandPct).toBe(5);
  });

  it('round-trips targets + band, replacing wholesale', () => {
    saveAllocationPolicy(
      { targets: [{ assetId: 'BTC', weight: 0.6 }, { assetId: 'ETH', weight: 0.4 }], rebalanceBandPct: 7 },
      db,
    );
    let p = getAllocationPolicy(db);
    expect(p.rebalanceBandPct).toBe(7);
    expect(p.targets).toHaveLength(2);
    expect(p.targets[0]).toEqual({ assetId: 'BTC', weight: 0.6 }); // weight DESC

    saveAllocationPolicy({ targets: [{ assetId: 'SOL', weight: 1 }], rebalanceBandPct: 3 }, db);
    p = getAllocationPolicy(db);
    expect(p.targets).toEqual([{ assetId: 'SOL', weight: 1 }]); // replaced, not merged
    expect(p.rebalanceBandPct).toBe(3);
  });
});
