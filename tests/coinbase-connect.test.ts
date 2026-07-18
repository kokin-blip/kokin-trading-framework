import { describe, expect, it, vi } from 'vitest';
import {
  coinbaseProbeFailure,
  connectAndSyncCoinbase,
  type CoinbaseConnectDependencies,
} from '../src/app/main/coinbase-connect';
import type { CoinbaseAuthDiagnostics, CoinbaseStatus, PortfolioView } from '../src/app/ipc-types';

const portfolio = { holdings: [] } as unknown as PortfolioView;
const disconnected: CoinbaseStatus = {
  connected: false,
  state: 'disconnected',
  verifiedAt: null,
  lastAuthError: null,
};
const verified: CoinbaseStatus = {
  connected: true,
  state: 'verified',
  verifiedAt: 1,
  lastAuthError: null,
};
const diagnostics: CoinbaseAuthDiagnostics = {
  algorithm: 'EdDSA',
  keyFormat: 'ed25519-raw-32',
  keyNameValid: true,
  clockOffsetMs: 12,
  permissionHttpStatus: 200,
  accountsHttpStatus: 200,
  traceId: null,
  appVersion: '0.2.4',
  appRevision: 'fixture',
  buildChannel: 'lab',
};

function dependencies(
  overrides: Partial<CoinbaseConnectDependencies> = {},
): CoinbaseConnectDependencies {
  let status = disconnected;
  return {
    status: vi.fn(async () => status),
    portfolio: vi.fn(async () => portfolio),
    diagnostics: vi.fn(() => diagnostics),
    validate: vi.fn(async () => ({
      ok: true as const,
      diagnostics,
      portfolioUuid: 'portfolio-one',
    })),
    save: vi.fn(async () => {
      status = verified;
    }),
    sync: vi.fn(async () => ({
      imported: 2,
      error: null,
      errorCode: null,
      diagnostics,
      portfolio,
    })),
    ...overrides,
  };
}

const privateKey = Buffer.alloc(32, 7).toString('base64');
const input = { key: ' organizations/abc/apiKeys/xyz ', secret: ` ${privateKey} ` };

describe('connectAndSyncCoinbase', () => {
  it('probes, saves, and imports canonical credentials', async () => {
    const deps = dependencies();
    const result = await connectAndSyncCoinbase(input, deps);
    const credentials = { keyName: 'organizations/abc/apiKeys/xyz', privateKey };
    expect(deps.validate).toHaveBeenCalledWith(credentials, {
      algorithm: 'EdDSA',
      keyFormat: 'ed25519-raw-32',
    });
    expect(deps.save).toHaveBeenCalledWith(credentials, diagnostics, 'portfolio-one');
    expect(deps.sync).toHaveBeenCalledWith(credentials, diagnostics);
    expect(result.status).toEqual(verified);
    expect(result.error).toBeNull();
  });

  it('accepts an empty authenticated account', async () => {
    const deps = dependencies({
      sync: vi.fn(async () => ({
        imported: 0,
        error: null,
        errorCode: null,
        diagnostics,
        portfolio,
      })),
    });
    expect((await connectAndSyncCoinbase(input, deps)).imported).toBe(0);
  });

  it('preserves credentials and portfolio after Coinbase rejects authentication', async () => {
    const save = vi.fn(async () => undefined);
    const sync = vi.fn();
    const deps = dependencies({
      validate: vi.fn(async () => ({
        ok: false as const,
        error: 'Coinbase rejected authentication.',
        errorCode: 'unauthorized' as const,
        diagnostics: { ...diagnostics, permissionHttpStatus: 401, traceId: 'safe-trace' },
      })),
      save,
      sync,
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(save).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(result.status).toEqual(disconnected);
    expect(result.errorCode).toBe('unauthorized');
    expect(result.portfolio).toBe(portfolio);
  });

  it('accepts an opaque key identifier used by earlier builds', async () => {
    const deps = dependencies();
    const result = await connectAndSyncCoinbase(
      { key: 'previous-dev-key', secret: privateKey },
      deps,
    );
    expect(deps.validate).toHaveBeenCalled();
    expect(result.error).toBeNull();
  });

  it('rejects non-identifiers and invalid local key material before network or storage', async () => {
    for (const bad of [
      { key: '{"name":"key"}', secret: privateKey },
      { key: 'organizations/abc/apiKeys/xyz', secret: 'not-a-private-key' },
    ]) {
      const deps = dependencies();
      const result = await connectAndSyncCoinbase(bad, deps);
      expect(deps.validate).not.toHaveBeenCalled();
      expect(deps.save).not.toHaveBeenCalled();
      expect(result.errorCode).toMatch(/^invalid_/);
    }
  });

  it('does not sync when Keychain storage fails', async () => {
    const sync = vi.fn();
    const deps = dependencies({
      save: vi.fn(async () => {
        throw new Error('Keychain is locked');
      }),
      sync,
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(sync).not.toHaveBeenCalled();
    expect(result.errorCode).toBe('keychain');
    expect(result.error).toContain('Keychain is locked');
  });

  it('keeps a verified connection when import fails after authentication', async () => {
    const deps = dependencies({
      status: vi.fn(async () => verified),
      sync: vi.fn(async () => ({
        imported: 0,
        error: 'fills endpoint unavailable',
        errorCode: 'sync' as const,
        diagnostics,
        portfolio,
      })),
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(result.status).toEqual(verified);
    expect(result.errorCode).toBe('sync');
    expect(result.portfolio).toBe(portfolio);
  });

  it('keeps diagnostics secret-safe', async () => {
    const result = await connectAndSyncCoinbase(input, dependencies());
    const serialized = JSON.stringify(result.diagnostics);
    expect(serialized).not.toContain(input.key.trim());
    expect(serialized).not.toContain(privateKey);
    expect(serialized).not.toContain('Bearer');
  });
});

describe('coinbaseProbeFailure', () => {
  it.each([
    [{ ok: false as const, status: 0, reason: 'network' as const, retried: 3 }, 'network'],
    [{ ok: false as const, status: 0, reason: 'timeout' as const, retried: 0 }, 'timeout'],
    [{ ok: false as const, status: 401, reason: 'http' as const, retried: 0 }, 'unauthorized'],
    [{ ok: false as const, status: 403, reason: 'http' as const, retried: 0 }, 'forbidden'],
    [{ ok: false as const, status: 429, reason: 'http' as const, retried: 0 }, 'rate_limited'],
  ])('maps %j to %s', (failure, code) => {
    expect(coinbaseProbeFailure(failure)?.errorCode).toBe(code);
  });

  it('returns no error for a successful probe', () => {
    expect(coinbaseProbeFailure({ ok: true, status: 200, data: {} })).toBeNull();
  });
});
