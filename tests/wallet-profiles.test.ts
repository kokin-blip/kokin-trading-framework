import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAIN_WALLET_ID,
  buildDefaultManifest,
  createWalletRecord,
  dbFilenameForWallet,
  findWalletWithCoinbaseIdentity,
  markWalletOpened,
  nextWalletColor,
  reorderManifest,
  removeWalletRecord,
  sanitizeWalletName,
  setWalletCoinbaseIdentity,
  updateWalletRecord,
  WALLET_COLORS,
  type WalletManifest,
} from '../src/core/wallets';
import { loadWalletManifest, saveWalletManifestAtomic } from '../src/core/wallets/store';

describe('sanitizeWalletName', () => {
  it('trims and collapses whitespace', () => {
    expect(sanitizeWalletName('  My   Wallet  ')).toBe('My Wallet');
  });

  it('falls back to a default for empty/non-string input', () => {
    expect(sanitizeWalletName('')).toBe('Wallet');
    expect(sanitizeWalletName('   ')).toBe('Wallet');
    expect(sanitizeWalletName(undefined)).toBe('Wallet');
    expect(sanitizeWalletName(42)).toBe('Wallet');
  });

  it('caps length at 40 chars', () => {
    const long = 'x'.repeat(80);
    expect(sanitizeWalletName(long).length).toBe(40);
  });
});

describe('nextWalletColor', () => {
  it('picks a color unused by any existing wallet', () => {
    const existing = [{ color: WALLET_COLORS[0]! } as never, { color: WALLET_COLORS[0]! } as never];
    const color = nextWalletColor(existing);
    expect(color).not.toBe(WALLET_COLORS[0]);
  });

  it('returns the first color when there are no wallets yet', () => {
    expect(nextWalletColor([])).toBe(WALLET_COLORS[0]);
  });
});

describe('dbFilenameForWallet', () => {
  it('is deterministic and namespaced by id', () => {
    expect(dbFilenameForWallet('abc-123')).toBe('wallet-abc-123.db');
  });
});

describe('buildDefaultManifest', () => {
  it('creates a single Main Wallet pointing at the legacy db filename', () => {
    const m = buildDefaultManifest('kokintrader.db');
    expect(m.wallets).toHaveLength(1);
    expect(m.wallets[0]).toMatchObject({
      id: MAIN_WALLET_ID,
      name: 'Main Wallet',
      dbFilename: 'kokintrader.db',
    });
    expect(m.activeWalletId).toBe(MAIN_WALLET_ID);
  });
});

describe('createWalletRecord / updateWalletRecord / removeWalletRecord', () => {
  it('creates a new wallet with its own db filename, distinct from Main Wallet', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest, record } = createWalletRecord(base, { name: 'Trading' });
    expect(manifest.wallets).toHaveLength(2);
    expect(record.name).toBe('Trading');
    expect(record.dbFilename).not.toBe('kokintrader.db');
    expect(record.id).not.toBe(MAIN_WALLET_ID);
  });

  it('update patches only the targeted wallet, never touches dbFilename', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest } = createWalletRecord(base, { name: 'Trading' });
    const second = manifest.wallets[1]!;
    const newColor = WALLET_COLORS[2]!;
    const updated = updateWalletRecord(manifest, second.id, { name: 'Renamed', color: newColor });
    const row = updated.wallets.find((w) => w.id === second.id)!;
    expect(row.name).toBe('Renamed');
    expect(row.color).toBe(newColor);
    expect(row.dbFilename).toBe(second.dbFilename);
    // Main Wallet untouched.
    expect(updated.wallets.find((w) => w.id === MAIN_WALLET_ID)!.name).toBe('Main Wallet');
  });

  it('remove drops only the targeted wallet', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest, record } = createWalletRecord(base, { name: 'Trading' });
    const after = removeWalletRecord(manifest, record.id);
    expect(after.wallets).toHaveLength(1);
    expect(after.wallets[0]!.id).toBe(MAIN_WALLET_ID);
  });
});

describe('Coinbase identity registry', () => {
  it('matches both the same key and a different key for the same portfolio', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest, record } = createWalletRecord(base, { name: 'Father' });
    const registered = setWalletCoinbaseIdentity(manifest, MAIN_WALLET_ID, {
      keyFingerprint: 'key-one',
      portfolioFingerprint: 'portfolio-one',
    });

    expect(
      findWalletWithCoinbaseIdentity(
        registered,
        { keyFingerprint: 'key-one', portfolioFingerprint: null },
        record.id,
      )?.name,
    ).toBe('Main Wallet');
    expect(
      findWalletWithCoinbaseIdentity(
        registered,
        { keyFingerprint: 'different-key', portfolioFingerprint: 'portfolio-one' },
        record.id,
      )?.name,
    ).toBe('Main Wallet');
  });

  it('allows the active wallet to replace its own key and clears identity on disconnect', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const registered = setWalletCoinbaseIdentity(base, MAIN_WALLET_ID, {
      keyFingerprint: 'key-one',
      portfolioFingerprint: 'portfolio-one',
    });
    expect(
      findWalletWithCoinbaseIdentity(
        registered,
        { keyFingerprint: 'key-one', portfolioFingerprint: 'portfolio-one' },
        MAIN_WALLET_ID,
      ),
    ).toBeNull();
    expect(
      setWalletCoinbaseIdentity(registered, MAIN_WALLET_ID, null).wallets[0],
    ).not.toHaveProperty('coinbaseKeyFingerprint');
  });
});

describe('markWalletOpened', () => {
  it('sets activeWalletId and bumps lastOpenedAt for the target wallet', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest, record } = createWalletRecord(base, { name: 'Trading' });
    const before = record.lastOpenedAt;
    const updated = markWalletOpened(manifest, record.id);
    expect(updated.activeWalletId).toBe(record.id);
    expect(updated.wallets.find((w) => w.id === record.id)!.lastOpenedAt).toBeGreaterThanOrEqual(
      before,
    );
  });
});

describe('reorderManifest', () => {
  it('reassigns order per the given id permutation', () => {
    const base = buildDefaultManifest('kokintrader.db');
    const { manifest } = createWalletRecord(base, { name: 'Trading' });
    const second = manifest.wallets[1]!;
    const reordered = reorderManifest(manifest, [second.id, MAIN_WALLET_ID]);
    expect(reordered.wallets.find((w) => w.id === second.id)!.order).toBe(0);
    expect(reordered.wallets.find((w) => w.id === MAIN_WALLET_ID)!.order).toBe(1);
  });

  it('throws on a non-permutation (missing or extra id)', () => {
    const base = buildDefaultManifest('kokintrader.db');
    expect(() => reorderManifest(base, [])).toThrow();
    expect(() => reorderManifest(base, [MAIN_WALLET_ID, 'nonexistent'])).toThrow();
  });
});

describe('loadWalletManifest / saveWalletManifestAtomic', () => {
  it('round-trips through a real temp directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kokincrypto-wallets-'));
    try {
      const path = join(dir, 'wallet-profiles.json');
      expect(loadWalletManifest(path)).toBeNull();

      const manifest = buildDefaultManifest('kokintrader.db');
      saveWalletManifestAtomic(path, manifest);
      const loaded = loadWalletManifest(path);
      expect(loaded).toEqual(manifest);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns null for a corrupt file instead of throwing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kokincrypto-wallets-'));
    try {
      const path = join(dir, 'wallet-profiles.json');
      saveWalletManifestAtomic(path, { garbage: true } as unknown as WalletManifest);
      // A shape without version/wallets should be rejected, not thrown.
      const loaded = loadWalletManifest(path);
      expect(loaded).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
