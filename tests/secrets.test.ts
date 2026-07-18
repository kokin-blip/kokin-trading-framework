import { describe, expect, it } from 'vitest';
import {
  createCachedSecretStore,
  createMemoryStore,
  KEYCHAIN_SERVICE,
  keytarAccountFor,
  parseCoinbaseCredentials,
  readSecret,
  serializeCoinbaseCredentials,
  type SecretStore,
} from '../src/core/secrets';
import { MAIN_WALLET_ID } from '../src/core/wallets';

describe('createMemoryStore', () => {
  it('set → get → found', async () => {
    const store = createMemoryStore();
    await store.set('coinbase-credentials', '{"keyName":"key","privateKey":"secret"}');
    const result = await readSecret(store, 'coinbase-credentials');
    expect(result).toEqual({ found: true, value: '{"keyName":"key","privateKey":"secret"}' });
  });

  it('get before set → found: false', async () => {
    const store = createMemoryStore();
    const result = await readSecret(store, 'coinbase-credentials');
    expect(result.found).toBe(false);
  });

  it('delete → get → found: false', async () => {
    const store = createMemoryStore({ 'coinbase-credentials': '{"keyName":"key","privateKey":"secret"}' });
    await store.delete('coinbase-credentials');
    const result = await readSecret(store, 'coinbase-credentials');
    expect(result.found).toBe(false);
  });

  it('seed initializes values', async () => {
    const store = createMemoryStore({ 'gemini-api-key': 'gk_123' });
    expect(await store.get('gemini-api-key')).toBe('gk_123');
  });

  it('stores the app-wide CoinGecko key under its own account name', async () => {
    const store = createMemoryStore();
    await store.set('coingecko-api-key', 'cg-pro');
    expect(await store.get('coingecko-api-key')).toBe('cg-pro');
    expect(keytarAccountFor(null, 'coingecko-api-key')).toBe('coingecko-api-key');
  });

  it('readSecret returns found:false when store.get throws, reason is error message', async () => {
    const store = createMemoryStore();
    // Simulate keychain daemon unavailable — error message should NOT include any secret value.
    store.get = async () => { throw new Error('Keychain is locked'); };
    const result = await readSecret(store, 'coinbase-credentials');
    expect(result.found).toBe(false);
    if (!result.found) {
      expect(result.reason).toContain('Keychain is locked');
    }
  });
});

describe('keytarAccountFor', () => {
  it('uses the new service and an unsuffixed account for the Main Wallet (or no scope)', () => {
    expect(KEYCHAIN_SERVICE).toBe('kokincrypto');
    expect(keytarAccountFor(null, 'coinbase-credentials')).toBe('coinbase-credentials');
    expect(keytarAccountFor(MAIN_WALLET_ID, 'coinbase-credentials')).toBe('coinbase-credentials');
  });

  it('suffixes the account name with the wallet id for every other wallet', () => {
    expect(keytarAccountFor('abc123', 'coinbase-credentials')).toBe('coinbase-credentials:abc123');
    expect(keytarAccountFor('abc123', 'gemini-api-key')).toBe('gemini-api-key:abc123');
  });
});

describe('Coinbase credential record', () => {
  it('round-trips a key name and private key', () => {
    const credentials = { keyName: 'organizations/abc/apiKeys/xyz', privateKey: '-----BEGIN PRIVATE KEY-----' };
    expect(parseCoinbaseCredentials(serializeCoinbaseCredentials(credentials))).toEqual(credentials);
  });

  it.each(['not json', '{}', '{"keyName":"","privateKey":"secret"}', '{"keyName":"key"}'])(
    'rejects malformed stored credentials: %s',
    (value) => expect(parseCoinbaseCredentials(value)).toBeNull(),
  );
});

describe('createCachedSecretStore', () => {
  function countingStore() {
    const values = new Map<string, string>();
    let reads = 0;
    const store: SecretStore = {
      async get(key) {
        reads += 1;
        await Promise.resolve();
        return values.get(key) ?? null;
      },
      async set(key, value) {
        values.set(key, value);
      },
      async delete(key) {
        values.delete(key);
      },
    };
    return { store, values, reads: () => reads };
  }

  it('returns a newly-set value without reading the backend', async () => {
    const raw = countingStore();
    const store = createCachedSecretStore(raw.store);
    await store.set('gemini-api-key', 'gk_123');
    expect(await store.get('gemini-api-key')).toBe('gk_123');
    expect(raw.reads()).toBe(0);
  });

  it('deduplicates concurrent reads', async () => {
    const raw = countingStore();
    raw.values.set('gemini-api-key', 'gk_123');
    const store = createCachedSecretStore(raw.store);
    expect(await Promise.all([store.get('gemini-api-key'), store.get('gemini-api-key')])).toEqual([
      'gk_123',
      'gk_123',
    ]);
    expect(raw.reads()).toBe(1);
  });

  it('keeps cached values isolated by wallet scope', async () => {
    let wallet = MAIN_WALLET_ID;
    const raw = countingStore();
    raw.values.set('gemini-api-key', 'main-key');
    const store = createCachedSecretStore(raw.store, () => wallet);
    expect(await store.get('gemini-api-key')).toBe('main-key');
    raw.values.set('gemini-api-key', 'other-key');
    wallet = 'other';
    expect(await store.get('gemini-api-key')).toBe('other-key');
    wallet = MAIN_WALLET_ID;
    expect(await store.get('gemini-api-key')).toBe('main-key');
    expect(raw.reads()).toBe(2);
  });

  it('evicts a cached value after delete', async () => {
    const raw = countingStore();
    const store = createCachedSecretStore(raw.store);
    await store.set('gemini-api-key', 'gk_123');
    await store.delete('gemini-api-key');
    expect(await store.get('gemini-api-key')).toBeNull();
    expect(raw.reads()).toBe(1);
  });

  it('caches backend failures for the session', async () => {
    let reads = 0;
    const raw: SecretStore = {
      async get() {
        reads += 1;
        throw new Error('User denied Keychain access');
      },
      async set() {},
      async delete() {},
    };
    const store = createCachedSecretStore(raw);
    await expect(store.get('gemini-api-key')).rejects.toThrow('User denied');
    await expect(store.get('gemini-api-key')).rejects.toThrow('User denied');
    expect(reads).toBe(1);
  });

  it('a successful set clears a cached failure', async () => {
    let fail = true;
    const raw: SecretStore = {
      async get() {
        if (fail) throw new Error('locked');
        return 'backend';
      },
      async set() {
        fail = false;
      },
      async delete() {},
    };
    const store = createCachedSecretStore(raw);
    await expect(store.get('gemini-api-key')).rejects.toThrow('locked');
    await store.set('gemini-api-key', 'replacement');
    expect(await store.get('gemini-api-key')).toBe('replacement');
  });
});
