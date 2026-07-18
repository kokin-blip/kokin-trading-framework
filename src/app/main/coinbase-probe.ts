import type { HttpClient } from '../../core/http';
import { COINBASE_API_HOST } from '../../core/market';
import type { CoinbaseAuthDiagnostics } from '../ipc-types';
import { coinbaseProbeFailure, type CoinbaseProbeResult } from './coinbase-connect';

/** Authenticate permissions first, then prove the key can actually read accounts. */
export async function authenticateCoinbase(
  http: HttpClient,
  base: CoinbaseAuthDiagnostics,
): Promise<CoinbaseProbeResult> {
  const permissions = await http.getJson<{
    can_view?: boolean;
    can_trade?: boolean;
    can_transfer?: boolean;
    portfolio_uuid?: string;
  }>(
    `https://${COINBASE_API_HOST}/api/v3/brokerage/key_permissions`,
  );
  let diagnostics: CoinbaseAuthDiagnostics = {
    ...base,
    permissionHttpStatus: permissions.status || null,
    traceId: permissions.ok ? null : (permissions.traceId ?? null),
  };
  const permissionFailure = coinbaseProbeFailure(permissions);
  if (permissionFailure) return { ok: false, ...permissionFailure, diagnostics };
  if (!permissions.ok) {
    return {
      ok: false,
      error: 'Coinbase permissions response was invalid.',
      errorCode: 'http',
      diagnostics,
    };
  }
  if (permissions.data.can_view !== true) {
    return {
      ok: false,
      error:
        'This Coinbase key does not have View permission. Enable View or create a View-only Advanced Trade key.',
      errorCode: 'missing_view_permission',
      diagnostics,
    };
  }
  if (permissions.data.can_trade === true || permissions.data.can_transfer === true) {
    return {
      ok: false,
      error:
        'This Coinbase key has Trade or Transfer permission. Kokin accepts View-only keys so background family-wallet features cannot inherit transaction authority.',
      errorCode: 'excess_permissions',
      diagnostics,
    };
  }

  const accounts = await http.getJson(
    `https://${COINBASE_API_HOST}/api/v3/brokerage/accounts?limit=1`,
  );
  diagnostics = {
    ...diagnostics,
    accountsHttpStatus: accounts.status || null,
    traceId: accounts.ok ? diagnostics.traceId : (accounts.traceId ?? diagnostics.traceId),
  };
  const accountFailure = coinbaseProbeFailure(accounts);
  return accountFailure
    ? { ok: false, ...accountFailure, diagnostics }
    : {
        ok: true,
        diagnostics,
        portfolioUuid:
          typeof permissions.data.portfolio_uuid === 'string' &&
          permissions.data.portfolio_uuid.trim()
            ? permissions.data.portfolio_uuid.trim()
            : null,
      };
}
