import type {
  CoinbaseConnectInput,
  CoinbaseConnectResult,
  CoinbaseStatus,
  CoinbaseSyncResult,
  PortfolioView,
} from '../ipc-types';
import type { CoinbaseCredentials } from '../../core/secrets';

export interface CoinbaseConnectDependencies {
  status(): Promise<CoinbaseStatus>;
  portfolio(): Promise<PortfolioView>;
  validate(credentials: CoinbaseCredentials): Promise<string | null>;
  save(credentials: CoinbaseCredentials): Promise<void>;
  sync(credentials: CoinbaseCredentials): Promise<CoinbaseSyncResult>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function failed(
  error: string,
  dependencies: CoinbaseConnectDependencies,
): Promise<CoinbaseConnectResult> {
  return {
    status: await dependencies.status(),
    imported: 0,
    error,
    portfolio: await dependencies.portfolio(),
  };
}

/** Validate first so a rejected replacement never overwrites a working connection. */
export async function connectAndSyncCoinbase(
  input: CoinbaseConnectInput,
  dependencies: CoinbaseConnectDependencies,
): Promise<CoinbaseConnectResult> {
  const credentials: CoinbaseCredentials = {
    keyName: typeof input?.key === 'string' ? input.key.trim() : '',
    privateKey: typeof input?.secret === 'string' ? input.secret.trim() : '',
  };
  if (!credentials.keyName || !credentials.privateKey) {
    return failed('Enter both the Coinbase API key name and private key.', dependencies);
  }

  let validationError: string | null;
  try {
    validationError = await dependencies.validate(credentials);
  } catch (error) {
    return failed(`Coinbase validation failed: ${errorMessage(error)}`, dependencies);
  }
  if (validationError) return failed(validationError, dependencies);

  try {
    await dependencies.save(credentials);
  } catch (error) {
    return failed(`Could not save Coinbase credentials: ${errorMessage(error)}`, dependencies);
  }

  try {
    const sync = await dependencies.sync(credentials);
    return { status: { connected: true }, ...sync };
  } catch (error) {
    return {
      status: { connected: true },
      imported: 0,
      error: `Coinbase sync failed: ${errorMessage(error)}`,
      portfolio: await dependencies.portfolio(),
    };
  }
}
