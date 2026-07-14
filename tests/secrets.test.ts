import { describe, expect, it } from 'vitest';
import { createMemoryStore, keytarAccountFor, readSecret } from '../src/core/secrets';
import { MAIN_WALLET_ID } from '../src/core/wallets';

describe('createMemoryStore', () => {
  it('set → get → found', async () => {
    const store = createMemoryStore();
    await store.set('coinbase-api-key', 'organizations/abc/apiKeys/xyz');
    const result = await readSecret(store, 'coinbase-api-key');
    expect(result).toEqual({ found: true, value: 'organizations/abc/apiKeys/xyz' });
  });

  it('get before set → found: false', async () => {
    const store = createMemoryStore();
    const result = await readSecret(store, 'coinbase-api-key');
    expect(result.found).toBe(false);
  });

  it('delete → get → found: false', async () => {
    const store = createMemoryStore({ 'coinbase-api-key': 'organizations/abc/apiKeys/xyz' });
    await store.delete('coinbase-api-key');
    const result = await readSecret(store, 'coinbase-api-key');
    expect(result.found).toBe(false);
  });

  it('seed initializes values', async () => {
    const store = createMemoryStore({ 'gemini-api-key': 'gk_123' });
    expect(await store.get('gemini-api-key')).toBe('gk_123');
  });

  it('readSecret returns found:false when store.get throws, reason is error message', async () => {
    const store = createMemoryStore();
    // Simulate keychain daemon unavailable — error message should NOT include any secret value.
    store.get = async () => { throw new Error('Keychain is locked'); };
    const result = await readSecret(store, 'coinbase-api-secret');
    expect(result.found).toBe(false);
    if (!result.found) {
      expect(result.reason).toContain('Keychain is locked');
    }
  });
});

describe('keytarAccountFor', () => {
  it('keeps the unsuffixed account name for the Main Wallet (or no scope) — preserves existing keys', () => {
    expect(keytarAccountFor(null, 'coinbase-api-key')).toBe('coinbase-api-key');
    expect(keytarAccountFor(MAIN_WALLET_ID, 'coinbase-api-key')).toBe('coinbase-api-key');
  });

  it('suffixes the account name with the wallet id for every other wallet', () => {
    expect(keytarAccountFor('abc123', 'coinbase-api-key')).toBe('coinbase-api-key:abc123');
    expect(keytarAccountFor('abc123', 'gemini-api-key')).toBe('gemini-api-key:abc123');
  });
});
