import { describe, expect, it } from 'vitest';
import { SEED_WATCHLIST, sanitizeWatchEntry } from '../src/core/market/watchlist';

describe('SEED_WATCHLIST', () => {
  it('ships only flagged-unverified, sourced seed entries', () => {
    expect(SEED_WATCHLIST.length).toBeGreaterThan(0);
    for (const e of SEED_WATCHLIST) {
      expect(e.seed).toBe(true);
      expect(e.verified).toBe(false); // we never assert attributions as confirmed
      expect(e.sourceUrl).toBeTruthy(); // every seed must be cited
      expect(['bitcoin', 'ethereum', 'solana']).toContain(e.chain);
    }
  });
});

describe('sanitizeWatchEntry', () => {
  it('detects the chain from the address and defaults category to other', () => {
    const e = sanitizeWatchEntry({ label: 'Test', address: '0x94845333028B1204Fbe14E1278Fd4Adde46B22ce' }, 'id1');
    expect(e).toMatchObject({ id: 'id1', chain: 'ethereum', category: 'other', seed: false, verified: false });
  });

  it('honors an explicit chain + category + trims fields', () => {
    const e = sanitizeWatchEntry(
      { label: '  Senator X  ', category: 'politician', address: 'bc1qexampleaddressxxxxxxxxxxxxxxxxxxxxxx', chain: 'bitcoin', sourceUrl: 'https://example.com' },
      'id2',
    );
    expect(e).toMatchObject({ label: 'Senator X', category: 'politician', chain: 'bitcoin', sourceUrl: 'https://example.com' });
  });

  it('rejects empty / unclassifiable addresses', () => {
    expect(sanitizeWatchEntry({ label: 'x', address: '' }, 'id3')).toBeNull();
    expect(sanitizeWatchEntry({ label: 'x', address: 'not-an-address!!' }, 'id4')).toBeNull();
  });
});
