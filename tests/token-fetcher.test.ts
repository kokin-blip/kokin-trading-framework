import { describe, expect, it, vi } from 'vitest';
import { fetchTokenSnapshot, type TokenEnricher } from '../src/core/ingestion';
import type { MintInfo, RpcClient } from '../src/core/rpc';

const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** A fake RpcClient whose getMintInfo returns canned data (or throws). */
function rpcStub(mint: Partial<MintInfo> | Error): RpcClient {
  return {
    connection: undefined,
    getAccountInfo: vi.fn(),
    getTokenHolders: vi.fn(async () => []),
    getMintInfo: vi.fn(async (): Promise<MintInfo> => {
      if (mint instanceof Error) throw mint;
      return {
        mint: MINT,
        decimals: 6,
        supply: '0',
        mintAuthority: null,
        freezeAuthority: null,
        isInitialized: true,
        tokenProgram: 'token',
        riskyExtensions: [],
        ...mint,
      };
    }),
  } as unknown as RpcClient;
}

describe('fetchTokenSnapshot', () => {
  it('assembles on-chain facts and off-chain enrichment into a TokenSnapshot', async () => {
    const enricher: TokenEnricher = {
      fetchMetadata: vi.fn(async () => ({ name: 'USD Coin', symbol: 'USDC' })),
      fetchMarketData: vi.fn(async () => ({
        priceSol: 0.005,
        marketCapSol: 1000,
        liquiditySol: 250,
      })),
      fetchCreation: vi.fn(async () => ({ deployerWallet: 'Dep111', createdAt: 111 })),
    };

    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub({ supply: '1000000', mintAuthority: null, freezeAuthority: 'Frz999' }),
      enricher,
      now: () => 999,
    });

    expect(snap).toEqual({
      mint: MINT,
      name: 'USD Coin',
      symbol: 'USDC',
      createdAt: 111,
      observedAt: 999,
      priceSol: 0.005,
      marketCapSol: 1000,
      liquiditySol: 250,
      totalSupply: '1000000',
      deployerWallet: 'Dep111',
      mintAuthority: null,
      freezeAuthority: 'Frz999',
      tokenProgram: 'token',
      riskyExtensions: [],
      source: 'rpc',
    });
  });

  it('fills missing fields with null/empty when no enricher is provided', async () => {
    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub({ supply: '42', mintAuthority: 'MintAuth', freezeAuthority: null }),
      now: () => 5,
    });

    expect(snap.totalSupply).toBe('42');
    expect(snap.mintAuthority).toBe('MintAuth');
    expect(snap.name).toBe('');
    expect(snap.symbol).toBe('');
    expect(snap.priceSol).toBeNull();
    expect(snap.deployerWallet).toBeNull();
    expect(snap.createdAt).toBe(0);
    expect(snap.source).toBe('rpc');
  });

  it('does not crash when the RPC read fails — degrades to safe defaults', async () => {
    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub(new Error('rpc down')),
      now: () => 7,
    });

    expect(snap.totalSupply).toBe('0');
    expect(snap.mintAuthority).toBeNull();
    expect(snap.freezeAuthority).toBeNull();
    expect(snap.observedAt).toBe(7);
  });

  it('survives an enricher method that throws', async () => {
    const enricher: TokenEnricher = {
      fetchMarketData: vi.fn(async () => {
        throw new Error('provider 500');
      }),
    };

    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub({ supply: '1' }),
      enricher,
      now: () => 1,
    });

    expect(snap.priceSol).toBeNull();
    expect(snap.totalSupply).toBe('1');
  });

  it('falls back to the seed when the enricher resolves nothing (new-token launch)', async () => {
    // Brand-new pump.fun mint: no DexScreener pair yet, so the enricher returns
    // null/empty for everything. The launch-time seed should fill the gaps.
    const enricher: TokenEnricher = {
      fetchMetadata: vi.fn(async () => ({ name: null, symbol: null })),
      fetchMarketData: vi.fn(async () => ({ priceSol: null, marketCapSol: null, liquiditySol: null })),
    };

    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub({ supply: '1' }),
      enricher,
      seed: {
        name: 'Seeded Coin',
        symbol: 'SEED',
        priceSol: 0.001,
        marketCapSol: 42,
        liquiditySol: 30,
        deployerWallet: 'SeedDeployer',
        createdAt: 555,
      },
      now: () => 1,
    });

    expect(snap.name).toBe('Seeded Coin');
    expect(snap.symbol).toBe('SEED');
    expect(snap.priceSol).toBe(0.001);
    expect(snap.marketCapSol).toBe(42);
    expect(snap.liquiditySol).toBe(30);
    expect(snap.deployerWallet).toBe('SeedDeployer');
    expect(snap.createdAt).toBe(555);
  });

  it('prefers live enricher data over the seed when both are present', async () => {
    const enricher: TokenEnricher = {
      fetchMetadata: vi.fn(async () => ({ name: 'Real Name', symbol: 'REAL' })),
      fetchMarketData: vi.fn(async () => ({ priceSol: 0.5, marketCapSol: 9000, liquiditySol: 800 })),
    };

    const snap = await fetchTokenSnapshot(MINT, {
      rpc: rpcStub({ supply: '1' }),
      enricher,
      seed: { name: 'Stale', symbol: 'OLD', priceSol: 0.001, marketCapSol: 1, liquiditySol: 1 },
      now: () => 1,
    });

    expect(snap.name).toBe('Real Name');
    expect(snap.priceSol).toBe(0.5);
    expect(snap.liquiditySol).toBe(800);
  });
});
