import { describe, expect, it } from 'vitest';
import { loadConfig, defaultConfig, DEFAULT_RPC_URL } from '../src/core/config';

// Phase 0.3 acceptance: config loads with sensible defaults; env overrides apply.
describe('loadConfig', () => {
  it('returns conservative defaults with no env or file', () => {
    const { config, warnings } = loadConfig({ env: {} });

    expect(config.paperTradingDefault).toBe(true);
    expect(config.rpcUrl).toBe(DEFAULT_RPC_URL);
    expect(config.tradeLimits.maxSolPerTrade).toBe(defaultConfig.tradeLimits.maxSolPerTrade);
    expect(config.databasePath).toBe(defaultConfig.databasePath);
    // Public RPC default must surface a warning (CLAUDE.md §3).
    expect(warnings.some((w) => w.includes('public Solana RPC'))).toBe(true);
  });

  it('overlays environment variables over defaults', () => {
    const { config, warnings } = loadConfig({
      env: {
        PUMPDECK_RPC_URL: 'https://example.helius-rpc.com/?api-key=test',
        PUMPDECK_MAX_SOL_PER_TRADE: '0.25',
        PUMPDECK_PAPER_TRADING: 'false',
      },
    });

    expect(config.rpcUrl).toContain('helius-rpc.com');
    expect(config.tradeLimits.maxSolPerTrade).toBe(0.25);
    expect(config.paperTradingDefault).toBe(false);
    // A real RPC means no public-RPC warning.
    expect(warnings.some((w) => w.includes('public Solana RPC'))).toBe(false);
  });

  it('rejects invalid configuration', () => {
    expect(() => loadConfig({ env: { PUMPDECK_RPC_URL: 'not-a-url' } })).toThrow();
    expect(() => loadConfig({ env: { PUMPDECK_MAX_SOL_PER_TRADE: '-1' } })).toThrow();
  });
});
