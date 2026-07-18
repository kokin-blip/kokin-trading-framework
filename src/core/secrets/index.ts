import { MAIN_WALLET_ID } from '../wallets';

/** Named secrets kokincrypto stores in the OS keychain. */
export type SecretKey = 'coinbase-credentials' | 'gemini-api-key' | 'coingecko-api-key';

export interface CoinbaseCredentials {
  keyName: string;
  privateKey: string;
}

/** Abstraction over keytar — injectable so tests use an in-memory fake. */
export interface SecretStore {
  get(key: SecretKey): Promise<string | null>;
  set(key: SecretKey, value: string): Promise<void>;
  delete(key: SecretKey): Promise<void>;
}

/** Result type for secret reads — never throws across layer boundaries. */
export type SecretResult = { found: true; value: string } | { found: false; reason: string };

/** New service name intentionally leaves the prompt-prone legacy entries untouched. */
export const KEYCHAIN_SERVICE = 'kokincrypto';

export function serializeCoinbaseCredentials(credentials: CoinbaseCredentials): string {
  return JSON.stringify(credentials);
}

export function parseCoinbaseCredentials(value: string): CoinbaseCredentials | null {
  try {
    const parsed = JSON.parse(value) as { keyName?: unknown; privateKey?: unknown };
    if (
      typeof parsed.keyName !== 'string' ||
      !parsed.keyName.trim() ||
      typeof parsed.privateKey !== 'string' ||
      !parsed.privateKey.trim()
    ) {
      return null;
    }
    return { keyName: parsed.keyName, privateKey: parsed.privateKey };
  } catch {
    return null;
  }
}

/**
 * The keytar account name for a secret, scoped to a wallet. The Main Wallet (null or
 * `MAIN_WALLET_ID`) uses the unsuffixed account name; every other wallet gets its own
 * `${key}:${walletId}` account under the same service.
 */
export function keytarAccountFor(walletId: string | null, key: SecretKey): string {
  return walletId && walletId !== MAIN_WALLET_ID ? `${key}:${walletId}` : key;
}

/**
 * Cache successful, missing, and failed reads for this process. Keychain permission errors
 * are deliberately cached too: automatic callers must not reopen the same macOS dialog over
 * and over. A successful set replaces the cached result; delete evicts it.
 */
export function createCachedSecretStore(
  store: SecretStore,
  getScope: () => string | null = () => null,
): SecretStore {
  const values = new Map<string, string | null>();
  const failures = new Map<string, unknown>();
  const inflight = new Map<string, Promise<string | null>>();
  const cacheKey = (key: SecretKey) => `${getScope() ?? MAIN_WALLET_ID}:${key}`;

  return {
    async get(key) {
      const id = cacheKey(key);
      if (values.has(id)) return values.get(id) ?? null;
      if (failures.has(id)) throw failures.get(id);
      const pending = inflight.get(id);
      if (pending) return pending;

      const read = store.get(key).then(
        (value) => {
          values.set(id, value);
          return value;
        },
        (error: unknown) => {
          failures.set(id, error);
          throw error;
        },
      );
      inflight.set(id, read);
      void read.finally(() => inflight.delete(id)).catch(() => undefined);
      return read;
    },
    async set(key, value) {
      const id = cacheKey(key);
      await store.set(key, value);
      failures.delete(id);
      values.set(id, value);
    },
    async delete(key) {
      const id = cacheKey(key);
      await store.delete(key);
      failures.delete(id);
      values.delete(id);
    },
  };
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

  const keytarStore: SecretStore = {
    async get(key) {
      const account = keytarAccountFor(getScope(), key);
      const k = await keytar();
      const value = await k.getPassword(KEYCHAIN_SERVICE, account);
      return value ?? null;
    },
    async set(key, value) {
      const account = keytarAccountFor(getScope(), key);
      const k = await keytar();
      await k.setPassword(KEYCHAIN_SERVICE, account, value);
    },
    async delete(key) {
      const account = keytarAccountFor(getScope(), key);
      const k = await keytar();
      await k.deletePassword(KEYCHAIN_SERVICE, account);
    },
  };
  return createCachedSecretStore(keytarStore, getScope);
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
