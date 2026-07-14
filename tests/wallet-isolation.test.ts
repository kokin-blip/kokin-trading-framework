import { describe, expect, it } from 'vitest';
import { getSetting, insertDisposals, listDisposals, listTaxLots, openDatabase, setSetting, upsertTaxLot } from '../src/core/storage';
import type { AssetRef, Disposal, TaxLot } from '../src/core/types';

// Proves the multi-wallet isolation model at its actual boundary: each wallet is a
// separate SQLite file/connection (openDatabase(':memory:') here stands in for that —
// two in-memory connections are exactly as isolated from each other as two files are).
// No wallet_id column exists anywhere on purpose; isolation comes entirely from which
// db handle a call is made against.

function asset(id: string): AssetRef {
  return { id, symbol: id, name: `${id} coin`, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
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
    costBasisUsd: 80,
    realizedPnlUsd: 20,
    longTerm: false,
    method: 'fifo',
    disposedAt: Date.now(),
    source: 'manual',
  };
}

describe('wallet isolation (two independently-opened db files)', () => {
  it('a lot added to wallet A never appears in wallet B', () => {
    const dbA = openDatabase(':memory:');
    const dbB = openDatabase(':memory:');

    upsertTaxLot(lot('1', 'BTC', 1, 50_000, Date.now()), dbA);

    expect(listTaxLots(dbA)).toHaveLength(1);
    expect(listTaxLots(dbB)).toHaveLength(0);
  });

  it('a disposal recorded in wallet A never appears in wallet B', () => {
    const dbA = openDatabase(':memory:');
    const dbB = openDatabase(':memory:');

    insertDisposals([disposal('1', 'ETH')], dbA);

    expect(listDisposals(dbA)).toHaveLength(1);
    expect(listDisposals(dbB)).toHaveLength(0);
  });

  it('app_settings (paper wallet, user settings, etc.) are isolated per wallet db', () => {
    const dbA = openDatabase(':memory:');
    const dbB = openDatabase(':memory:');

    setSetting('paper_wallet', JSON.stringify([{ asset: asset('SOL'), quantity: 5 }]), dbA);

    expect(getSetting('paper_wallet', dbA)).not.toBeNull();
    expect(getSetting('paper_wallet', dbB)).toBeNull();
  });
});
