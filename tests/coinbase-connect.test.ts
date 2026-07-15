import { describe, expect, it, vi } from 'vitest';
import { connectAndSyncCoinbase, type CoinbaseConnectDependencies } from '../src/app/main/coinbase-connect';
import type { PortfolioView } from '../src/app/ipc-types';

const portfolio = { holdings: [] } as unknown as PortfolioView;

function dependencies(overrides: Partial<CoinbaseConnectDependencies> = {}): CoinbaseConnectDependencies {
  return {
    status: vi.fn(async () => ({ connected: false })),
    portfolio: vi.fn(async () => portfolio),
    validate: vi.fn(async () => null),
    save: vi.fn(async () => undefined),
    sync: vi.fn(async () => ({ imported: 2, error: null, portfolio })),
    ...overrides,
  };
}

const input = { key: ' organizations/abc/apiKeys/xyz ', secret: ' private-key ' };

describe('connectAndSyncCoinbase', () => {
  it('validates, saves, and imports with trimmed credentials', async () => {
    const deps = dependencies();
    const result = await connectAndSyncCoinbase(input, deps);
    const credentials = { keyName: 'organizations/abc/apiKeys/xyz', privateKey: 'private-key' };
    expect(deps.validate).toHaveBeenCalledWith(credentials);
    expect(deps.save).toHaveBeenCalledWith(credentials);
    expect(deps.sync).toHaveBeenCalledWith(credentials);
    expect(result).toEqual({ status: { connected: true }, imported: 2, error: null, portfolio });
  });

  it('accepts a valid empty Coinbase account', async () => {
    const deps = dependencies({
      sync: vi.fn(async () => ({ imported: 0, error: null, portfolio })),
    });
    await expect(connectAndSyncCoinbase(input, deps)).resolves.toEqual({
      status: { connected: true },
      imported: 0,
      error: null,
      portfolio,
    });
  });

  it('does not replace credentials or sync after a 401 rejection', async () => {
    const save = vi.fn(async () => undefined);
    const sync = vi.fn(async () => ({ imported: 9, error: null, portfolio }));
    const deps = dependencies({
      validate: vi.fn(async () => 'Coinbase request failed (invalid or non-read key?)'),
      save,
      sync,
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(save).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(result.status.connected).toBe(false);
    expect(result.error).toContain('invalid or non-read key');
    expect(result.portfolio).toBe(portfolio);
  });

  it('does not sync when the Keychain write fails', async () => {
    const sync = vi.fn(async () => ({ imported: 9, error: null, portfolio }));
    const deps = dependencies({
      save: vi.fn(async () => {
        throw new Error('Keychain is locked');
      }),
      sync,
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(sync).not.toHaveBeenCalled();
    expect(result.status.connected).toBe(false);
    expect(result.error).toContain('Keychain is locked');
  });

  it('keeps the connection and existing portfolio when import fails after authentication', async () => {
    const deps = dependencies({
      sync: vi.fn(async () => ({ imported: 0, error: 'fills endpoint unavailable', portfolio })),
    });
    const result = await connectAndSyncCoinbase(input, deps);
    expect(result.status.connected).toBe(true);
    expect(result.imported).toBe(0);
    expect(result.error).toBe('fills endpoint unavailable');
    expect(result.portfolio).toBe(portfolio);
  });
});
