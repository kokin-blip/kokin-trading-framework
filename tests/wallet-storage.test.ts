import { describe, expect, it } from 'vitest';
import {
  openDatabase,
  upsertTrackedWallet,
  listTrackedWallets,
  removeTrackedWallet,
  insertWalletHit,
  getRecentWalletHits,
  type Db,
} from '../src/core/storage';
import type { TrackedWallet, WalletHit } from '../src/core/types/wallet';

function freshDb(): Db {
  return openDatabase(':memory:');
}

function wallet(over: Partial<TrackedWallet> = {}): TrackedWallet {
  return {
    address: 'Wa11et1111111111111111111111111111111111111',
    label: 'Ansem',
    category: 'influencer',
    twitter: 'blknoiz06',
    notes: null,
    addedAt: 1000,
    ...over,
  };
}

function hit(over: Partial<WalletHit> = {}): WalletHit {
  return {
    id: 'hit-1',
    address: 'Wa11et1111111111111111111111111111111111111',
    label: 'Ansem',
    mint: 'Mint1111111111111111111111111111111111111111',
    tokenName: 'Doge Killer',
    tokenSymbol: 'DOGEK',
    side: 'buy',
    amountSol: 12.5,
    tokenAmount: 1_000_000,
    marketCapSol: 80,
    txSignature: 'sig123',
    at: 2000,
    ...over,
  };
}

describe('tracked wallets storage', () => {
  it('inserts and lists tracked wallets, newest-added first', () => {
    const db = freshDb();
    upsertTrackedWallet(wallet({ address: 'A', label: 'First', addedAt: 1 }), db);
    upsertTrackedWallet(wallet({ address: 'B', label: 'Second', addedAt: 2 }), db);

    const list = listTrackedWallets(db);
    expect(list.map((w) => w.label)).toEqual(['Second', 'First']);
    expect(list[0]?.twitter).toBe('blknoiz06');
    db.close();
  });

  it('upsert refreshes label but preserves the original addedAt', () => {
    const db = freshDb();
    upsertTrackedWallet(wallet({ address: 'A', label: 'Old', addedAt: 100 }), db);
    upsertTrackedWallet(wallet({ address: 'A', label: 'New', addedAt: 999 }), db);

    const list = listTrackedWallets(db);
    expect(list).toHaveLength(1);
    expect(list[0]?.label).toBe('New');
    expect(list[0]?.addedAt).toBe(100);
    db.close();
  });

  it('removes a tracked wallet by address but keeps recorded hits', () => {
    const db = freshDb();
    upsertTrackedWallet(wallet({ address: 'A' }), db);
    insertWalletHit(hit({ id: 'h1', address: 'A' }), db);

    removeTrackedWallet('A', db);
    expect(listTrackedWallets(db)).toHaveLength(0);
    // Hits are history — they survive wallet removal.
    expect(getRecentWalletHits(db)).toHaveLength(1);
    db.close();
  });

  it('round-trips a wallet hit with all fields', () => {
    const db = freshDb();
    insertWalletHit(hit(), db);
    const [got] = getRecentWalletHits(db);
    expect(got).toEqual(hit());
    db.close();
  });

  it('inserting a hit is idempotent on id', () => {
    const db = freshDb();
    insertWalletHit(hit({ id: 'dupe' }), db);
    insertWalletHit(hit({ id: 'dupe', amountSol: 999 }), db);
    const hits = getRecentWalletHits(db);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.amountSol).toBe(12.5);
    db.close();
  });

  it('returns hits newest-first and honours the limit', () => {
    const db = freshDb();
    insertWalletHit(hit({ id: 'h1', at: 10 }), db);
    insertWalletHit(hit({ id: 'h2', at: 30 }), db);
    insertWalletHit(hit({ id: 'h3', at: 20 }), db);

    const all = getRecentWalletHits(db);
    expect(all.map((h) => h.id)).toEqual(['h2', 'h3', 'h1']);

    const limited = getRecentWalletHits(db, 2);
    expect(limited.map((h) => h.id)).toEqual(['h2', 'h3']);
    db.close();
  });

  it('preserves null optional fields on a sparse hit', () => {
    const db = freshDb();
    insertWalletHit(
      hit({
        id: 'sparse',
        tokenName: null,
        tokenSymbol: null,
        tokenAmount: null,
        marketCapSol: null,
        txSignature: null,
      }),
      db,
    );
    const [got] = getRecentWalletHits(db);
    expect(got?.tokenName).toBeNull();
    expect(got?.tokenAmount).toBeNull();
    expect(got?.marketCapSol).toBeNull();
    expect(got?.txSignature).toBeNull();
    db.close();
  });
});
