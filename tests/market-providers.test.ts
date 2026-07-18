import { describe, expect, it } from 'vitest';
import {
  fetchFearGreed,
  classify,
  fetchCoinbaseSpot,
  fetchCoinbaseDailyCloses,
  fetchCoinbaseDailyHistory,
  fetchCoinbaseCandles,
  fetchCoinGeckoOhlc,
  coinbaseProduct,
} from '../src/core/market';
import type { CoinMeta } from '../src/core/market';
import type { HttpClient, HttpResult } from '../src/core/http';

/** An HttpClient whose every call returns the same payload (or a failure). */
function httpReturning(payload: unknown, ok = true): HttpClient {
  return {
    getJson<T>(): Promise<HttpResult<T>> {
      return Promise.resolve(
        ok
          ? ({ ok: true, data: payload as T, status: 200 } as HttpResult<T>)
          : ({ ok: false, status: 429, reason: 'http', retried: 3 } as HttpResult<T>),
      );
    },
  };
}

/** An HttpClient that dispatches on the request URL (for per-product Coinbase calls). */
function httpByUrl(map: (url: string) => unknown | null): HttpClient {
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      const payload = map(url);
      return Promise.resolve(
        payload === null
          ? ({ ok: false, status: 404, reason: 'http', retried: 0 } as HttpResult<T>)
          : ({ ok: true, data: payload as T, status: 200 } as HttpResult<T>),
      );
    },
  };
}

const BTC: CoinMeta = { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' };
const SOL: CoinMeta = { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' };
const BNB: CoinMeta = { id: 'binancecoin', symbol: 'BNB', name: 'BNB', kind: 'major' };

describe('fetchFearGreed', () => {
  it('maps the alternative.me shape into a clamped reading', async () => {
    const fg = await fetchFearGreed(
      httpReturning({
        data: [{ value: '72', value_classification: 'Greed', timestamp: '1700000000' }],
      }),
    );
    expect(fg).toEqual({ value: 72, classification: 'Greed', updatedAt: 1700000000 * 1000 });
  });

  it('returns null for an out-of-range or malformed value', async () => {
    expect(await fetchFearGreed(httpReturning({ data: [{ value: 'abc' }] }))).toBeNull();
    expect(await fetchFearGreed(httpReturning({ data: [{ value: '150' }] }))).toBeNull();
    expect(await fetchFearGreed(httpReturning({ data: [] }))).toBeNull();
  });

  it('returns null on a failed request (degrade-safe)', async () => {
    expect(await fetchFearGreed(httpReturning(null, false))).toBeNull();
  });

  it('classify() buckets match alternative.me bands', () => {
    expect(classify(10)).toBe('Extreme Fear');
    expect(classify(30)).toBe('Fear');
    expect(classify(50)).toBe('Neutral');
    expect(classify(60)).toBe('Greed');
    expect(classify(90)).toBe('Extreme Greed');
  });
});

describe('coinbaseProduct', () => {
  it('maps known catalog ids to USD products', () => {
    expect(coinbaseProduct(BTC)).toBe('BTC-USD');
    expect(coinbaseProduct(SOL)).toBe('SOL-USD');
  });

  it('has no mapping for coins not listed on Coinbase (e.g. BNB)', () => {
    expect(coinbaseProduct(BNB)).toBeNull();
  });

  it('best-effort maps a custom coin by symbol', () => {
    expect(coinbaseProduct({ id: 'aave', symbol: 'AAVE', name: 'Aave', kind: 'custom' })).toBe(
      'AAVE-USD',
    );
  });
});

describe('fetchCoinbaseSpot', () => {
  it('builds MajorCoins from /stats, computing 24h change from open vs last', async () => {
    const coins = await fetchCoinbaseSpot(
      httpByUrl((url) => {
        if (url.includes('BTC-USD')) return { open: '60000', last: '66000' };
        if (url.includes('SOL-USD')) return { open: '100', last: '90' };
        return null;
      }),
      [BTC, SOL, BNB], // BNB has no product → skipped, no request
    );
    const btc = coins.find((c) => c.symbol === 'BTC');
    const sol = coins.find((c) => c.symbol === 'SOL');
    expect(btc).toMatchObject({ id: 'bitcoin', priceUsd: 66000 });
    expect(btc?.change24hPct).toBeCloseTo(10, 5);
    expect(sol?.change24hPct).toBeCloseTo(-10, 5);
    expect(coins.find((c) => c.symbol === 'BNB')).toBeUndefined();
  });

  it('omits a coin whose request fails or lacks a usable price', async () => {
    const coins = await fetchCoinbaseSpot(
      httpByUrl((url) => (url.includes('BTC-USD') ? { last: 'NaN' } : null)),
      [BTC, SOL],
    );
    expect(coins).toEqual([]);
  });
});

describe('fetchCoinbaseDailyCloses', () => {
  it('reverses newest-first candles into oldest-first closes (index 4)', async () => {
    // Each candle: [time, low, high, open, close, volume], newest-first.
    const closes = await fetchCoinbaseDailyCloses(
      httpReturning([
        [3, 0, 0, 0, 30, 0],
        [2, 0, 0, 0, 20, 0],
        [1, 0, 0, 0, 10, 0],
      ]),
      BTC,
    );
    expect(closes).toEqual([10, 20, 30]);
  });

  it('returns [] for an unmappable coin without a request', async () => {
    let called = false;
    const http: HttpClient = {
      getJson<T>(): Promise<HttpResult<T>> {
        called = true;
        return Promise.resolve({ ok: true, data: [] as T, status: 200 } as HttpResult<T>);
      },
    };
    expect(await fetchCoinbaseDailyCloses(http, BNB)).toEqual([]);
    expect(called).toBe(false);
  });

  it('returns [] on a failed request (degrade-safe)', async () => {
    expect(await fetchCoinbaseDailyCloses(httpReturning(null, false), BTC)).toEqual([]);
  });
});

describe('fetchCoinbaseDailyHistory', () => {
  const DAY = 86_400;
  /** Serve daily candles for [genesisS, nowS) from the start/end query params. */
  function candleServer(genesisS: number, closeAt: (timeS: number) => number): HttpClient {
    return {
      getJson<T>(url: string): Promise<HttpResult<T>> {
        const u = new URL(url);
        const startS = Math.floor(Date.parse(u.searchParams.get('start')!) / 1000);
        const endS = Math.floor(Date.parse(u.searchParams.get('end')!) / 1000);
        const rows: number[][] = [];
        for (let t = endS - DAY; t >= Math.max(startS, genesisS); t -= DAY) {
          const close = closeAt(t);
          rows.push([t, close * 0.9, close * 1.1, close, close, 1]); // newest-first
        }
        return Promise.resolve({ ok: true, data: rows as T, status: 200 } as HttpResult<T>);
      },
    };
  }

  it('pages past the 300-candle cap and returns oldest-first closes', async () => {
    const nowS = 1_000_000 * DAY;
    const genesis = nowS - 800 * DAY;
    const hist = await fetchCoinbaseDailyHistory(candleServer(genesis, (t) => t / DAY), BTC, {
      maxDays: 700,
      nowS,
    });
    expect(hist.length).toBe(700);
    expect(hist[0]!.timeS).toBe(nowS - 700 * DAY);
    expect(hist[hist.length - 1]!.timeS).toBe(nowS - DAY);
    // Strictly ascending, no duplicates across page boundaries.
    for (let i = 1; i < hist.length; i++) expect(hist[i]!.timeS).toBeGreaterThan(hist[i - 1]!.timeS);
  });

  it('stops at the product launch when maxDays reaches past it', async () => {
    const nowS = 1_000_000 * DAY;
    const genesis = nowS - 450 * DAY;
    const hist = await fetchCoinbaseDailyHistory(candleServer(genesis, () => 10), BTC, {
      maxDays: 2000,
      nowS,
    });
    expect(hist.length).toBe(450);
    expect(hist[0]!.timeS).toBe(genesis);
  });

  it('fetches only the tail after sinceTimeS', async () => {
    const nowS = 1_000_000 * DAY;
    const since = nowS - 10 * DAY;
    let calls = 0;
    const base = candleServer(nowS - 3000 * DAY, () => 5);
    const counting: HttpClient = {
      getJson<T>(url: string): Promise<HttpResult<T>> {
        calls += 1;
        return base.getJson<T>(url);
      },
    };
    const hist = await fetchCoinbaseDailyHistory(counting, BTC, { maxDays: 2000, sinceTimeS: since, nowS });
    expect(hist.length).toBe(9); // strictly after `since`
    expect(hist[0]!.timeS).toBe(since + DAY);
    expect(calls).toBe(1);
  });

  it('returns [] for an unmappable coin and rejects provider failure without partial promotion', async () => {
    expect(await fetchCoinbaseDailyHistory(httpReturning([]), BNB, { maxDays: 100 })).toEqual([]);
    await expect(
      fetchCoinbaseDailyHistory(httpReturning(null, false), BTC, { maxDays: 100 }),
    ).rejects.toThrow('cached history was left unchanged');
    await expect(
      fetchCoinbaseDailyHistory(httpReturning([['bad']]), BTC, {
        maxDays: 100,
        nowS: 1_000_000,
      }),
    ).rejects.toThrow('malformed candle row');
  });
});

describe('OHLC candle providers', () => {
  it('fetchCoinbaseCandles maps + sorts oldest-first with volume', async () => {
    // Coinbase rows are [time(s), low, high, open, close, volume], newest-first.
    const candles = await fetchCoinbaseCandles(
      httpReturning([
        [200, 9, 12, 10, 11, 5],
        [100, 8, 11, 9, 10, 4],
      ]),
      BTC,
      3600,
    );
    expect(candles.map((c) => c.t)).toEqual([100_000, 200_000]); // sorted oldest-first, ms
    expect(candles[0]).toMatchObject({ o: 9, h: 11, l: 8, c: 10, v: 4 });
  });

  it('fetchCoinbaseCandles returns [] for a coin with no Coinbase product', async () => {
    let called = false;
    const http = {
      getJson<T>(): Promise<HttpResult<T>> {
        called = true;
        return Promise.resolve({ ok: true, data: [] as T, status: 200 } as HttpResult<T>);
      },
    };
    expect(await fetchCoinbaseCandles(http, BNB, 3600)).toEqual([]);
    expect(called).toBe(false);
  });

  it('fetchCoinGeckoOhlc maps [t,o,h,l,c] rows with zero volume', async () => {
    const candles = await fetchCoinGeckoOhlc(
      httpReturning([
        [100, 9, 11, 8, 10],
        [200, 10, 13, 9, 12],
      ]),
      'bitcoin',
      7,
    );
    expect(candles).toHaveLength(2);
    expect(candles[1]).toMatchObject({ t: 200, o: 10, h: 13, l: 9, c: 12, v: 0 });
  });

  it('both candle sources degrade to [] on failure', async () => {
    expect(await fetchCoinbaseCandles(httpReturning(null, false), BTC, 3600)).toEqual([]);
    expect(await fetchCoinGeckoOhlc(httpReturning(null, false), 'bitcoin', 7)).toEqual([]);
  });
});

describe('market discovery providers', () => {
  it('fetchMarkets maps the CoinGecko markets shape, dropping rows without a price', async () => {
    const { fetchMarkets } = await import('../src/core/market');
    const rows = await fetchMarkets(
      httpReturning([
        {
          id: 'bitcoin',
          symbol: 'btc',
          name: 'Bitcoin',
          image: 'x',
          current_price: 65000,
          market_cap: 1.3e12,
          market_cap_rank: 1,
          total_volume: 2e10,
          price_change_percentage_24h: 2.5,
          price_change_percentage_7d_in_currency: -3.1,
          circulating_supply: 19e6,
          ath: 99000,
          ath_change_percentage: -34,
        },
        { id: 'noprice', symbol: 'np', name: 'NoPrice' }, // dropped
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'bitcoin',
      symbol: 'BTC',
      priceUsd: 65000,
      change7dPct: -3.1,
      rank: 1,
    });
  });

  it('fetchTrending maps the trending board; both degrade to [] on failure', async () => {
    const { fetchMarkets, fetchTrending } = await import('../src/core/market');
    const t = await fetchTrending(
      httpReturning({
        coins: [
          { item: { id: 'sui', symbol: 'sui', name: 'Sui', market_cap_rank: 12, thumb: 'u' } },
        ],
      }),
    );
    expect(t).toEqual([{ id: 'sui', symbol: 'SUI', name: 'Sui', rank: 12, thumb: 'u' }]);
    expect(await fetchMarkets(httpReturning(null, false))).toEqual([]);
    expect(await fetchTrending(httpReturning(null, false))).toEqual([]);
  });

  it('fetchCoinbaseMarkets keeps online -USD spot pairs, drops USDC dupes/disabled, dedupes', async () => {
    const { fetchCoinbaseMarkets } = await import('../src/core/market');
    const rows = await fetchCoinbaseMarkets(
      httpReturning({
        products: [
          { product_id: 'BTC-USDC', base_display_symbol: 'BTC', base_name: 'Bitcoin', price: '60000', status: 'online', price_percentage_change_24h: '-0.7', approximate_quote_24h_volume: '6e8' }, // dropped: not -USD
          { product_id: 'BTC-USD', base_display_symbol: 'BTC', base_name: 'Bitcoin', price: '59999', status: 'online', price_percentage_change_24h: '-0.72', approximate_quote_24h_volume: '6.1e8' },
          { product_id: 'BTC-USD', base_display_symbol: 'BTC', base_name: 'Bitcoin', price: '59000', status: 'online' }, // dropped: dup symbol
          { product_id: 'SOL-USD', base_display_symbol: 'SOL', base_name: 'Solana', price: '150', status: 'online', approximate_quote_24h_volume: '2e8' },
          { product_id: 'FOO-USD', base_display_symbol: 'FOO', base_name: 'Foo', price: '1', status: 'online', is_disabled: true }, // dropped: disabled
          { product_id: 'BAR-USD', base_display_symbol: 'BAR', base_name: 'Bar', price: '0', status: 'online' }, // dropped: no price
        ],
      }),
    );
    expect(rows.map((r) => r.symbol)).toEqual(['BTC', 'SOL']);
    expect(rows[0]).toMatchObject({ id: 'BTC', symbol: 'BTC', name: 'Bitcoin', priceUsd: 59999, change24hPct: -0.72, marketCap: null });
    expect(await fetchCoinbaseMarkets(httpReturning(null, false))).toEqual([]);
  });

  it('mergeMarkets uses Coinbase price + CoinGecko metadata/id, ranks by mcap', async () => {
    const { mergeMarkets } = await import('../src/core/market');
    const cb = [
      { id: 'SOL', symbol: 'SOL', name: 'Solana', image: null, priceUsd: 150, marketCap: null, rank: null, volume24h: 2e8, change24hPct: 1.2, change7dPct: null, circulatingSupply: null, athUsd: null, athChangePct: null },
      { id: 'BTC', symbol: 'BTC', name: 'Bitcoin', image: null, priceUsd: 59999, marketCap: null, rank: null, volume24h: 6e8, change24hPct: -0.7, change7dPct: null, circulatingSupply: null, athUsd: null, athChangePct: null },
      { id: 'ZZZ', symbol: 'ZZZ', name: 'Zed', image: null, priceUsd: 3, marketCap: null, rank: null, volume24h: 5e5, change24hPct: 9, change7dPct: null, circulatingSupply: null, athUsd: null, athChangePct: null },
    ];
    const cg = [
      { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', image: 'btc.png', priceUsd: 60100, marketCap: 1.3e12, rank: 1, volume24h: 9e9, change24hPct: -0.6, change7dPct: -3, circulatingSupply: 19e6, athUsd: 99000, athChangePct: -39 },
      { id: 'solana', symbol: 'SOL', name: 'Solana', image: 'sol.png', priceUsd: 151, marketCap: 7e10, rank: 5, volume24h: 3e9, change24hPct: 1.1, change7dPct: 4, circulatingSupply: 4e8, athUsd: 260, athChangePct: -42 },
    ];
    const out = mergeMarkets(cb, cg);
    expect(out.map((r) => r.id)).toEqual(['bitcoin', 'solana', 'ZZZ']); // mcap desc, cap-less ZZZ last
    expect(out[0]).toMatchObject({ id: 'bitcoin', priceUsd: 59999, marketCap: 1.3e12, image: 'btc.png', change7dPct: -3 });
    expect(out[2]).toMatchObject({ id: 'ZZZ', symbol: 'ZZZ', marketCap: null, image: null }); // Coinbase-only coin survives
  });

  it('does not auto-join ambiguous cross-provider symbols', async () => {
    const { mergeMarkets } = await import('../src/core/market');
    const base = {
      name: 'Collision',
      image: null,
      priceUsd: 1,
      marketCap: null,
      rank: null,
      volume24h: null,
      change24hPct: null,
      change7dPct: null,
      circulatingSupply: null,
      athUsd: null,
      athChangePct: null,
    };
    const [row] = mergeMarkets(
      [{ ...base, id: 'ABC', symbol: 'ABC', productId: 'ABC-USD' }],
      [
        { ...base, id: 'alpha-abc', symbol: 'ABC', marketCap: 100 },
        { ...base, id: 'another-abc', symbol: 'ABC', marketCap: 90 },
      ],
    );
    expect(row).toMatchObject({ id: 'ABC', productId: 'ABC-USD', marketCap: null });
  });
});
