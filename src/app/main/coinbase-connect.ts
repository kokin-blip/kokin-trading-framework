import type {
  CoinbaseAuthDiagnostics,
  CoinbaseAuthErrorCode,
  CoinbaseConnectInput,
  CoinbaseConnectResult,
  CoinbaseKeyAlgorithm,
  CoinbaseKeyFormat,
  CoinbaseStatus,
  CoinbaseSyncResult,
  PortfolioView,
} from '../ipc-types';
import type { CoinbaseCredentials } from '../../core/secrets';
import { validateCoinbaseCredentials } from '../../core/market/coinbase-auth';
import type { HttpResult } from '../../core/http';

export type CoinbaseProbeResult =
  | { ok: true; diagnostics: CoinbaseAuthDiagnostics; portfolioUuid: string | null }
  | {
      ok: false;
      error: string;
      errorCode: CoinbaseAuthErrorCode;
      diagnostics: CoinbaseAuthDiagnostics;
    };

export interface CoinbaseConnectDependencies {
  status(): Promise<CoinbaseStatus>;
  portfolio(): Promise<PortfolioView>;
  diagnostics(
    algorithm: CoinbaseKeyAlgorithm | null,
    keyFormat: CoinbaseKeyFormat | null,
    keyNameValid: boolean,
  ): CoinbaseAuthDiagnostics;
  validate(
    credentials: CoinbaseCredentials,
    metadata: { algorithm: CoinbaseKeyAlgorithm; keyFormat: CoinbaseKeyFormat },
  ): Promise<CoinbaseProbeResult>;
  save(
    credentials: CoinbaseCredentials,
    diagnostics: CoinbaseAuthDiagnostics,
    portfolioUuid: string | null,
  ): Promise<void>;
  sync(
    credentials: CoinbaseCredentials,
    diagnostics: CoinbaseAuthDiagnostics,
  ): Promise<CoinbaseSyncResult>;
}

export function coinbaseProbeFailure(probe: HttpResult<unknown>): {
  error: string;
  errorCode: CoinbaseAuthErrorCode;
} | null {
  if (probe.ok) return null;
  if (probe.reason === 'timeout') {
    return {
      error:
        'Coinbase did not respond in time. Check your connection, VPN, or firewall and try again.',
      errorCode: 'timeout',
    };
  }
  if (probe.status === 0) {
    return {
      error:
        'Could not reach Coinbase from this Mac. Check your connection, VPN, or firewall and try again.',
      errorCode: 'network',
    };
  }
  if (probe.status === 401) {
    return {
      error:
        'Coinbase rejected authentication. Confirm the API key identifier and private key are a matching pair, verify the key is active and intended for Advanced Trade, check its IP allowlist, or regenerate a View-only key.',
      errorCode: 'unauthorized',
    };
  }
  if (probe.status === 403) {
    return {
      error:
        'Coinbase denied this request. Confirm this is an active Coinbase App / Advanced Trade key with View permission and an allowed IP address.',
      errorCode: 'forbidden',
    };
  }
  if (probe.status === 429) {
    return {
      error: 'Coinbase is rate-limiting requests. Wait a moment and try again.',
      errorCode: 'rate_limited',
    };
  }
  return { error: `Coinbase request failed (HTTP ${probe.status}).`, errorCode: 'http' };
}

/** Backward-compatible string helper used outside the typed connection flow. */
export function coinbaseProbeError(probe: HttpResult<unknown>): string | null {
  return coinbaseProbeFailure(probe)?.error ?? null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function failed(
  error: string,
  errorCode: CoinbaseAuthErrorCode,
  diagnostics: CoinbaseAuthDiagnostics,
  dependencies: CoinbaseConnectDependencies,
): Promise<CoinbaseConnectResult> {
  return {
    status: await dependencies.status(),
    imported: 0,
    error,
    errorCode,
    diagnostics,
    portfolio: await dependencies.portfolio(),
  };
}

/** Validate and authenticate before replacing an existing credential or portfolio. */
export async function connectAndSyncCoinbase(
  input: CoinbaseConnectInput,
  dependencies: CoinbaseConnectDependencies,
): Promise<CoinbaseConnectResult> {
  const parsed = validateCoinbaseCredentials({
    keyName: typeof input?.key === 'string' ? input.key.trim() : '',
    privateKey: typeof input?.secret === 'string' ? input.secret.trim() : '',
  });
  if (!parsed.ok) {
    return failed(
      parsed.error,
      parsed.code,
      dependencies.diagnostics(null, null, parsed.code !== 'invalid_key_name'),
      dependencies,
    );
  }
  const credentials: CoinbaseCredentials = parsed.credentials;
  const metadata = { algorithm: parsed.algorithm, keyFormat: parsed.keyFormat };

  let validation: CoinbaseProbeResult;
  try {
    validation = await dependencies.validate(credentials, metadata);
  } catch (error) {
    const diagnostics = dependencies.diagnostics(parsed.algorithm, parsed.keyFormat, true);
    return failed(
      `Coinbase validation failed: ${errorMessage(error)}`,
      'http',
      diagnostics,
      dependencies,
    );
  }
  if (!validation.ok) {
    return failed(validation.error, validation.errorCode, validation.diagnostics, dependencies);
  }

  try {
    await dependencies.save(credentials, validation.diagnostics, validation.portfolioUuid);
  } catch (error) {
    return failed(
      `Could not save Coinbase credentials: ${errorMessage(error)}`,
      'keychain',
      validation.diagnostics,
      dependencies,
    );
  }

  try {
    const sync = await dependencies.sync(credentials, validation.diagnostics);
    return { status: await dependencies.status(), ...sync };
  } catch (error) {
    return {
      status: await dependencies.status(),
      imported: 0,
      error: `Coinbase sync failed: ${errorMessage(error)}`,
      errorCode: 'sync',
      diagnostics: validation.diagnostics,
      portfolio: await dependencies.portfolio(),
    };
  }
}
