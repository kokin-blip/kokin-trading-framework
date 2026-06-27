import { describe, expect, it } from 'vitest';
import { createMemoryStore, readSecret } from '../src/core/secrets';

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
