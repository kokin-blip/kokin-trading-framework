import { describe, expect, it } from 'vitest';
import { loadConfig, defaultConfig } from '../src/core/config';

describe('loadConfig', () => {
  it('returns the built-in defaults with no overrides', () => {
    const { config } = loadConfig({ env: {} });
    expect(config).toEqual(defaultConfig);
  });

  it('applies KOKINCRYPTO_* env overrides', () => {
    const { config } = loadConfig({
      env: {
        KOKINCRYPTO_BASE_CURRENCY: 'EUR',
        KOKINCRYPTO_COST_BASIS_METHOD: 'hifo',
        KOKINCRYPTO_REBALANCE_BAND_PCT: '8',
        KOKINCRYPTO_COINBASE_PRIMARY: 'false',
      },
    });
    expect(config.baseCurrency).toBe('EUR');
    expect(config.costBasisMethod).toBe('hifo');
    expect(config.rebalanceBandPct).toBe(8);
    expect(config.dataSource.coinbasePrimary).toBe(false);
    expect(config.dataSource.coinGeckoFallback).toBe(true); // untouched default
  });

  it('rejects an invalid cost-basis method', () => {
    expect(() => loadConfig({ env: { KOKINCRYPTO_COST_BASIS_METHOD: 'wma' } })).toThrow();
  });

  it('rejects a non-positive rebalance band', () => {
    expect(() => loadConfig({ env: { KOKINCRYPTO_REBALANCE_BAND_PCT: '0' } })).toThrow();
  });
});
