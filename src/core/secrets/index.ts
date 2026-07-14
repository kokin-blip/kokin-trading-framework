import { MAIN_WALLET_ID } from '../wallets';

/** Named secrets kokincrypto stores in the OS keychain. */
export type SecretKey = 'coinbase-api-key' | 'coinbase-api-secret' | 'gemini-api-key';

/** Abstraction over keytar — injectable so tests use an in-memory fake. */
export interface SecretStore {
  get(key: SecretKey): Promise<string | null>;
  set(key: SecretKey, value: string): Promise<void>;
  delete(key: SecretKey): Promise<void>;
}

/** Result type for secret reads — never throws across layer boundaries. */
export type SecretResult = { found: true; value: string } | { found: false; reason: string };

// Keep the original keychain service so the app rename preserves existing keys.
const SERVICE = 'kokintrader';

/**
 * The keytar account name for a secret, scoped to a wallet. The Main Wallet (null or
 * `MAIN_WALLET_ID`) keeps the original unsuffixed account name so pre-existing keychain
 * entries (e.g. an already-connected Coinbase key) keep working untouched after this ships.
 * Every other wallet gets its own `${key}:${walletId}` account under the same service.
 */
export function keytarAccountFor(walletId: string | null, key: SecretKey): string {
  return walletId && walletId !== MAIN_WALLET_ID ? `${key}:${walletId}` : key;
}

/**
 * Production SecretStore backed by the OS keychain via keytar. `getScope` is read on every
 * call (not just at construction) so a single store instance can follow the app's active
 * wallet across a wallet switch without being recreated.
 */
export function createKeytarStore(getScope: () => string | null = () => null): SecretStore {
  // Dynamic import keeps keytar out of test bundles that use createMemoryStore.
  let _keytar: typeof import('keytar') | undefined;
  async function keytar() {
    if (!_keytar) {
      // keytar is CommonJS; bundlers (esbuild) expose its functions under `.default`.
      const mod = (await import('keytar')) as typeof import('keytar') & {
        default?: typeof import('keytar');
      };
      _keytar = mod.default ?? mod;
    }
    return _keytar;
  }

  return {
    async get(key) {
      const k = await keytar();
      const value = await k.getPassword(SERVICE, keytarAccountFor(getScope(), key));
      return value ?? null;
    },
    async set(key, value) {
      const k = await keytar();
      await k.setPassword(SERVICE, keytarAccountFor(getScope(), key), value);
    },
    async delete(key) {
      const k = await keytar();
      await k.deletePassword(SERVICE, keytarAccountFor(getScope(), key));
    },
  };
}

/** In-memory SecretStore for tests and CI. Never touches the OS keychain. */
export function createMemoryStore(seed?: Partial<Record<SecretKey, string>>): SecretStore {
  const store = new Map<SecretKey, string>(
    seed ? (Object.entries(seed) as [SecretKey, string][]) : [],
  );
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

/** Read a secret, returning a typed result instead of throwing. */
export async function readSecret(store: SecretStore, key: SecretKey): Promise<SecretResult> {
  try {
    const value = await store.get(key);
    if (value === null) return { found: false, reason: `'${key}' not found in secret store` };
    return { found: true, value };
  } catch (err) {
    return { found: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
