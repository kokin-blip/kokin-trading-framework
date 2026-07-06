import { describe, expect, it } from 'vitest';
import {
  createCoinbasePriceSource,
  createCoinGeckoPriceSource,
  withFallback,
  createCoinbaseAssetCatalog,
  createManualAccountSource,
  type AssetRegistry,
} from '../src/core/market/adapters';
import type { AssetRef, PriceSource } from '../src/core/types';
import type { HttpClient, HttpResult } from '../src/core/http';

/** HttpClient that maps a URL → payload (substring match); unmatched = failure. */
function httpByUrl(routes: { match: string; payload: unknown }[]): HttpClient {
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      const hit = routes.find((r) => url.includes(r.match));
      return Promise.resolve(
        hit
          ? ({ ok: true, data: hit.payload as T, status: 200 } as HttpResult<T>)
          : ({ ok: false, status: 404, reason: 'http', retried: 0 } as HttpResult<T>),
      );
    },
  };
}

function asset(id: string, coingeckoId: string | null = null): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId };
}

describe('createCoinbasePriceSource', () => {
  it('prices via /stats using the ${id}-USD convention, omitting failures', async () => {
    const http = httpByUrl([
      { match: '/products/BTC-USD/stats', payload: { last: '65000.50' } },
      { match: '/products/ETH-USD/stats', payload: { last: '3200' } },
      // SOL-USD intentionally unmapped → omitted
    ]);
    const src = createCoinbasePriceSource(http);
    const prices = await src.spot(['BTC', 'ETH', 'SOL']);
    expect(prices).toEqual({ BTC: 65000.5, ETH: 3200 });
  });

  it('maps candles newest-first → oldest-first with ms timestamps', async () => {
    const http = httpByUrl([
      {
        match: '/products/BTC-USD/candles',
        // [time(s), low, high, open, close, volume], newest-first
        payload: [
          [200, 1, 4, 2, 3, 10],
          [100, 1, 2, 1, 2, 5],
        ],
      },
    ]);
    const candles = await createCoinbasePriceSource(http).candles!('BTC', '1d');
    expect(candles.map((c) => c.time)).toEqual([100_000, 200_000]);
    expect(candles[0]).toMatchObject({ open: 1, high: 2, low: 1, close: 2, volume: 5 });
  });
});

describe('createCoinGeckoPriceSource (fallback)', () => {
  it('prices via simple/price using coingeckoId, skipping assets without one', async () => {
    const registry: AssetRegistry = { BTC: asset('BTC', 'bitcoin'), SOL: asset('SOL', null) };
    const http = httpByUrl([{ match: '/simple/price', payload: { bitcoin: { usd: 64000 } } }]);
    const prices = await createCoinGeckoPriceSource(http, registry).spot(['BTC', 'SOL']);
    expect(prices).toEqual({ BTC: 64000 }); // SOL has no geckoId
  });

  it('returns {} when no asset has a coingeckoId (no call needed)', async () => {
    const http = httpByUrl([]);
    const prices = await createCoinGeckoPriceSource(http, { BTC: asset('BTC', null) }).spot(['BTC']);
    expect(prices).toEqual({});
  });
});

describe('withFallback', () => {
  it('keeps primary prices and fills only the gaps from the fallback', async () => {
    const primary: PriceSource = { name: 'p', spot: async () => ({ BTC: 65000 }) };
    const fallback: PriceSource = { name: 'f', spot: async () => ({ BTC: 1, ETH: 3200 }) };
    const merged = await withFallback(primary, fallback).spot(['BTC', 'ETH']);
    expect(merged).toEqual({ BTC: 65000, ETH: 3200 }); // primary BTC wins, fallback fills ETH
  });

  it('skips the fallback entirely when the primary covers everything', async () => {
    let called = false;
    const primary: PriceSource = { name: 'p', spot: async () => ({ BTC: 65000 }) };
    const fallback: PriceSource = {
      name: 'f',
      spot: async () => {
        called = true;
        return {};
      },
    };
    await withFallback(primary, fallback).spot(['BTC']);
    expect(called).toBe(false);
  });
});

describe('createCoinbaseAssetCatalog', () => {
  const products = [
    { id: 'BTC-USD', base_currency: 'BTC', quote_currency: 'USD', status: 'online', trading_disabled: false },
    { id: 'ETH-USD', base_currency: 'ETH', quote_currency: 'USD', status: 'online', trading_disabled: false },
    { id: 'AAVE-USD', base_currency: 'AAVE', quote_currency: 'USD', status: 'online', trading_disabled: false },
    { id: 'OLD-USD', base_currency: 'OLD', quote_currency: 'USD', status: 'delisted', trading_disabled: true },
    { id: 'BTC-EUR', base_currency: 'BTC', quote_currency: 'EUR', status: 'online', trading_disabled: false },
  ];
  const currencies = [
    { id: 'BTC', name: 'Bitcoin' },
    { id: 'ETH', name: 'Ethereum' },
  ];
  const http = () => httpByUrl([
    { match: '/products', payload: products },
    { match: '/currencies', payload: currencies },
  ]);

  it('builds USD/online AssetRefs joined with currency names', async () => {
    const cat = createCoinbaseAssetCatalog(http());
    const page = await cat.page(0, 50);
    expect(page.map((a) => a.symbol)).toEqual(['AAVE', 'BTC', 'ETH']); // sorted; OLD + EUR excluded
    const btc = page.find((a) => a.id === 'BTC')!;
    expect(btc).toMatchObject({ name: 'Bitcoin', coinbaseProductId: 'BTC-USD', coingeckoId: null });
    expect(page.find((a) => a.id === 'AAVE')!.name).toBe('AAVE'); // no currency name → falls back to symbol
  });

  it('ranks search by exact symbol > prefix > substring', async () => {
    const cat = createCoinbaseAssetCatalog(http());
    const hits = await cat.search('a');
    expect(hits[0]!.symbol).toBe('AAVE'); // prefix match ranks above substring
  });

  it('paginates', async () => {
    const cat = createCoinbaseAssetCatalog(http());
    expect((await cat.page(1, 1)).map((a) => a.symbol)).toEqual(['BTC']);
  });

  it('degrades to an empty catalog when products fail', async () => {
    const cat = createCoinbaseAssetCatalog(httpByUrl([]));
    expect(await cat.page(0, 50)).toEqual([]);
  });

  it('re-fetches after a transient failure instead of caching the empty universe', async () => {
    let routes: { match: string; payload: unknown }[] = []; // start offline
    const flaky: HttpClient = {
      getJson<T>(url: string): Promise<HttpResult<T>> {
        const hit = routes.find((r) => url.includes(r.match));
        return Promise.resolve(
          hit
            ? ({ ok: true, data: hit.payload as T, status: 200 } as HttpResult<T>)
            : ({ ok: false, status: 503, reason: 'http', retried: 0 } as HttpResult<T>),
        );
      },
    };
    const cat = createCoinbaseAssetCatalog(flaky);
    expect(await cat.page(0, 50)).toEqual([]); // outage → empty, not memoized
    routes = [
      { match: '/products', payload: products },
      { match: '/currencies', payload: currencies },
    ];
    expect((await cat.page(0, 50)).map((a) => a.symbol)).toEqual(['AAVE', 'BTC', 'ETH']); // heals
  });
});

describe('createManualAccountSource', () => {
  it('is a manual no-op source', async () => {
    const src = createManualAccountSource();
    expect(src.kind).toBe('manual');
    expect(await src.syncLots()).toEqual([]);
  });
});
