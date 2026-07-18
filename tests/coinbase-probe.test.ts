import { describe, expect, it, vi } from 'vitest';
import { authenticateCoinbase } from '../src/app/main/coinbase-probe';
import type { CoinbaseAuthDiagnostics } from '../src/app/ipc-types';
import type { HttpClient, HttpResult } from '../src/core/http';

const diagnostics: CoinbaseAuthDiagnostics = {
  algorithm: 'EdDSA',
  keyFormat: 'ed25519-raw-32',
  keyNameValid: true,
  clockOffsetMs: 5,
  permissionHttpStatus: null,
  accountsHttpStatus: null,
  traceId: null,
  appVersion: '0.2.4',
  appRevision: 'fixture',
  buildChannel: 'lab',
};

function httpWith(results: HttpResult<unknown>[]): HttpClient {
  return { getJson: vi.fn(async () => results.shift()!) } as unknown as HttpClient;
}

describe('Coinbase authenticated probe', () => {
  it('checks key_permissions before accounts and records both statuses', async () => {
    const http = httpWith([
      { ok: true, status: 200, data: { can_view: true, portfolio_uuid: 'portfolio-one' } },
      { ok: true, status: 200, data: { accounts: [] } },
    ]);
    const result = await authenticateCoinbase(http, diagnostics);
    expect(result).toEqual({
      ok: true,
      diagnostics: { ...diagnostics, permissionHttpStatus: 200, accountsHttpStatus: 200 },
      portfolioUuid: 'portfolio-one',
    });
    expect(vi.mocked(http.getJson).mock.calls.map(([url]) => url)).toEqual([
      'https://api.coinbase.com/api/v3/brokerage/key_permissions',
      'https://api.coinbase.com/api/v3/brokerage/accounts?limit=1',
    ]);
  });

  it('stops before accounts when View permission is absent', async () => {
    const http = httpWith([{ ok: true, status: 200, data: { can_view: false } }]);
    const result = await authenticateCoinbase(http, diagnostics);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorCode).toBe('missing_view_permission');
    expect(http.getJson).toHaveBeenCalledTimes(1);
  });

  it.each([{ can_trade: true }, { can_transfer: true }])(
    'rejects transaction-capable credentials before inactive-wallet automation',
    async (permission) => {
      const http = httpWith([
        { ok: true, status: 200, data: { can_view: true, ...permission } },
      ]);
      const result = await authenticateCoinbase(http, diagnostics);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errorCode).toBe('excess_permissions');
      expect(http.getJson).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [429, 'rate_limited'],
  ] as const)('classifies permission HTTP %i as %s', async (status, code) => {
    const result = await authenticateCoinbase(
      httpWith([{ ok: false, status, reason: 'http', retried: 0, traceId: 'safe-trace' }]),
      diagnostics,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorCode).toBe(code);
      expect(result.diagnostics.traceId).toBe('safe-trace');
    }
  });

  it.each(['timeout', 'network'] as const)(
    'classifies %s without checking accounts',
    async (reason) => {
      const result = await authenticateCoinbase(
        httpWith([{ ok: false, status: 0, reason, retried: 0 }]),
        diagnostics,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errorCode).toBe(reason);
    },
  );
});
