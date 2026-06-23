import { describe, expect, it, vi } from 'vitest';
import { createDexScreenerEnricher, type FetchLikeResponse } from '../src/core/ingestion';

const MINT = 'TokenMint1111111111111111111111111111111111';
const WSOL = 'So11111111111111111111111111111111111111112';
const USDC_QUOTE = 'UsdcQuote111111111111111111111111111111111';

function jsonResponse(body: unknown, ok = true, status = 200): FetchLikeResponse {
  return { ok, status, json: async () => body };
}

const samplePayload = {
  pairs: [
    // less-liquid SOL pair
    {
      baseToken: { address: MINT, name: 'Sample', symbol: 'SMPL' },
      quoteToken: { address: WSOL },
      priceNative: '0.001',
      liquidity: { usd: 100, quote: 5 },
    },
    // most-liquid SOL pair — should be picked
    {
      baseToken: { address: MINT, name: 'Sample', symbol: 'SMPL' },
      quoteToken: { address: WSOL },
      priceNative: '0.002',
      liquidity: { usd: 5000, quote: 250 },
    },
    // USDC-quoted pair — ignored in favor of a SOL-quoted one
    {
      baseToken: { address: MINT, name: 'Sample', symbol: 'SMPL' },
      quoteToken: { address: USDC_QUOTE },
      priceNative: '0.05',
      liquidity: { usd: 9999 },
    },
  ],
};

describe('DexScreener enricher', () => {
  it('reads metadata from the matched pair', async () => {
    const enricher = createDexScreenerEnricher({
      fetch: vi.fn(async () => jsonResponse(samplePayload)),
    });
    expect(await enricher.fetchMetadata!(MINT)).toEqual({ name: 'Sample', symbol: 'SMPL' });
  });

  it('reads SOL-denominated market data from the most-liquid SOL pair', async () => {
    const enricher = createDexScreenerEnricher({
      fetch: vi.fn(async () => jsonResponse(samplePayload)),
    });
    expect(await enricher.fetchMarketData!(MINT)).toEqual({
      priceSol: 0.002,
      marketCapSol: null,
      liquiditySol: 250,
    });
  });

  it('reads momentum (5m change, txns, volume) from the picked pair', async () => {
    const payload = {
      pairs: [
        {
          baseToken: { address: MINT, name: 'Sample', symbol: 'SMPL' },
          quoteToken: { address: WSOL },
          priceNative: '0.002',
          liquidity: { usd: 5000, quote: 250 },
          priceChange: { m5: 12.5, h1: -3.2 },
          txns: { m5: { buys: 40, sells: 12 } },
          volume: { m5: 8000 },
        },
      ],
    };
    const enricher = createDexScreenerEnricher({ fetch: vi.fn(async () => jsonResponse(payload)) });
    expect(await enricher.fetchMomentum!(MINT)).toEqual({
      priceChangePctM5: 12.5,
      priceChangePctH1: -3.2,
      buysM5: 40,
      sellsM5: 12,
      volumeM5Usd: 8000,
    });
  });

  it('returns null momentum fields when the activity data is absent', async () => {
    const enricher = createDexScreenerEnricher({ fetch: vi.fn(async () => jsonResponse(samplePayload)) });
    expect(await enricher.fetchMomentum!(MINT)).toEqual({
      priceChangePctM5: null,
      priceChangePctH1: null,
      buysM5: null,
      sellsM5: null,
      volumeM5Usd: null,
    });
  });

  it('dedupes concurrent loads into a single fetch', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(samplePayload));
    const enricher = createDexScreenerEnricher({ fetch: fetchFn });
    await Promise.all([enricher.fetchMetadata!(MINT), enricher.fetchMarketData!(MINT)]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('returns nulls on a non-ok response', async () => {
    const enricher = createDexScreenerEnricher({
      fetch: vi.fn(async () => jsonResponse({}, false, 502)),
    });
    expect(await enricher.fetchMarketData!(MINT)).toEqual({
      priceSol: null,
      marketCapSol: null,
      liquiditySol: null,
    });
  });

  it('returns nulls when fetch throws', async () => {
    const enricher = createDexScreenerEnricher({
      fetch: vi.fn(async () => {
        throw new Error('network');
      }),
    });
    expect(await enricher.fetchMetadata!(MINT)).toEqual({ name: null, symbol: null });
  });
});
