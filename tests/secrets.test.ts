import { describe, expect, it } from 'vitest';
import { createMemoryStore, readSecret } from '../src/core/secrets';
import { loadConfigAsync } from '../src/core/config';

describe('createMemoryStore', () => {
  it('set → get → found', async () => {
    const store = createMemoryStore();
    await store.set('rpc-url', 'https://example.com');
    const result = await readSecret(store, 'rpc-url');
    expect(result).toEqual({ found: true, value: 'https://example.com' });
  });

  it('get before set → found: false', async () => {
    const store = createMemoryStore();
    const result = await readSecret(store, 'rpc-url');
    expect(result.found).toBe(false);
  });

  it('delete → get → found: false', async () => {
    const store = createMemoryStore({ 'rpc-url': 'https://example.com' });
    await store.delete('rpc-url');
    const result = await readSecret(store, 'rpc-url');
    expect(result.found).toBe(false);
  });

  it('seed initializes values', async () => {
    const store = createMemoryStore({ 'pumpportal-key': 'pk_123' });
    expect(await store.get('pumpportal-key')).toBe('pk_123');
  });

  it('readSecret returns found:false when store.get throws, reason is error message', async () => {
    const store = createMemoryStore();
    // Simulate keychain daemon unavailable — error message should NOT include any secret value.
    store.get = async () => { throw new Error('Keychain is locked'); };
    const result = await readSecret(store, 'wallet-private-key');
    expect(result.found).toBe(false);
    if (!result.found) {
      expect(result.reason).toContain('Keychain is locked');
    }
  });
});

describe('loadConfigAsync with secretStore', () => {
  it('keychain rpc-url wins over env var', async () => {
    const store = createMemoryStore({ 'rpc-url': 'https://keychain.rpc.com' });
    const { config } = await loadConfigAsync({
      env: { PUMPDECK_RPC_URL: 'https://env.rpc.com' },
      secretStore: store,
    });
    expect(config.rpcUrl).toBe('https://keychain.rpc.com');
  });

  it('falls back to env var when no keychain entry', async () => {
    const store = createMemoryStore();
    const { config } = await loadConfigAsync({
      env: { PUMPDECK_RPC_URL: 'https://env.rpc.com' },
      secretStore: store,
    });
    expect(config.rpcUrl).toBe('https://env.rpc.com');
  });

  it('falls back to default when neither keychain nor env is set', async () => {
    const store = createMemoryStore();
    const { config, warnings } = await loadConfigAsync({ env: {}, secretStore: store });
    expect(config.rpcUrl).toContain('mainnet-beta.solana.com');
    expect(warnings.some((w) => w.includes('public Solana RPC'))).toBe(true);
  });

  it('no public-RPC warning when keychain provides a non-default URL', async () => {
    const store = createMemoryStore({ 'rpc-url': 'https://paid-rpc.io' });
    const { warnings } = await loadConfigAsync({ env: {}, secretStore: store });
    expect(warnings.every((w) => !w.includes('public Solana RPC'))).toBe(true);
  });

  it('nudge warning when using env var instead of keychain', async () => {
    const store = createMemoryStore();
    const { warnings } = await loadConfigAsync({
      env: { PUMPDECK_RPC_URL: 'https://env.rpc.com' },
      secretStore: store,
    });
    expect(warnings.some((w) => w.includes('pnpm cli setup'))).toBe(true);
  });
});
