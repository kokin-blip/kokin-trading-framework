import { describe, expect, it } from 'vitest';
import {
  fetchMajorCoins,
  searchCoins,
  isLongTermEligible,
  COIN_CATALOG,
  MAJOR_COINS,
} from '../src/core/market';
import type { HttpClient, HttpResult } from '../src/core/http';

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

describe('fetchMajorCoins', () => {
  it('maps the CoinGecko simple/price shape into MajorCoin rows', async () => {
    const coins = await fetchMajorCoins(
      httpReturning({
        bitcoin: { usd: 65000, usd_24h_change: 2.5 },
        ethereum: { usd: 3200, usd_24h_change: -1.1 },
        solana: { usd: 150, usd_24h_change: 4.2 },
        binancecoin: { usd: 600, usd_24h_change: 0.3 },
        ripple: { usd: 0.52, usd_24h_change: -0.4 },
        dogecoin: { usd: 0.12, usd_24h_change: 8.0 },
      }),
    );
    expect(coins).toHaveLength(6);
    const btc = coins.find((c) => c.symbol === 'BTC');
    expect(btc).toMatchObject({ name: 'Bitcoin', priceUsd: 65000, change24hPct: 2.5 });
    // Order preserved (BTC first, DOGE last).
    expect(coins[0]?.symbol).toBe('BTC');
    expect(coins[5]?.symbol).toBe('DOGE');
  });

  it('omits coins missing a usable price; null 24h change degrades to null', async () => {
    const coins = await fetchMajorCoins(
      httpReturning({
        bitcoin: { usd: 65000 }, // no 24h change
        ethereum: {}, // no price → dropped
        solana: { usd: 150, usd_24h_change: 4.2 },
      }),
    );
    expect(coins.map((c) => c.symbol)).toEqual(['BTC', 'SOL']);
    expect(coins.find((c) => c.symbol === 'BTC')?.change24hPct).toBeNull();
  });

  it('returns an empty list when the request fails (degrade-safe)', async () => {
    const coins = await fetchMajorCoins(httpReturning(null, false));
    expect(coins).toEqual([]);
  });

  it('honours a custom coin set instead of the defaults', async () => {
    const coins = await fetchMajorCoins(
      httpReturning({ solana: { usd: 150, usd_24h_change: 4.2 } }),
      [{ id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' }],
    );
    expect(coins.map((c) => c.symbol)).toEqual(['SOL']);
  });

  it('short-circuits an empty coin set without a request', async () => {
    let called = false;
    const http: HttpClient = {
      getJson<T>(): Promise<HttpResult<T>> {
        called = true;
        return Promise.resolve({ ok: true, data: {} as T, status: 200 } as HttpResult<T>);
      },
    };
    expect(await fetchMajorCoins(http, [])).toEqual([]);
    expect(called).toBe(false);
  });
});

describe('coin classification', () => {
  it('every catalog entry has a known kind', () => {
    for (const c of COIN_CATALOG) {
      expect(['major', 'meme', 'custom']).toContain(c.kind);
    }
  });

  it('excludes memecoins from the Long-term strategy, admits the rest', () => {
    const doge = COIN_CATALOG.find((c) => c.id === 'dogecoin');
    const btc = COIN_CATALOG.find((c) => c.id === 'bitcoin');
    expect(doge?.kind).toBe('meme');
    expect(isLongTermEligible(doge!)).toBe(false);
    expect(isLongTermEligible(btc!)).toBe(true);
    // A user-added (custom) coin is allowed; it self-gates on history downstream.
    expect(isLongTermEligible({ id: 'x', symbol: 'X', name: 'X', kind: 'custom' })).toBe(true);
  });

  it('the default tracked set is real catalog coins', () => {
    for (const c of MAJOR_COINS) {
      expect(COIN_CATALOG.some((x) => x.id === c.id)).toBe(true);
    }
  });
});

describe('searchCoins', () => {
  it('maps the CoinGecko search shape and tags results as custom', async () => {
    const hits = await searchCoins(
      httpReturning({
        coins: [
          { id: 'aave', symbol: 'aave', name: 'Aave', market_cap_rank: 35 },
          { id: 'hyperliquid', symbol: 'hype', name: 'Hyperliquid', market_cap_rank: null },
          { id: 'bad' }, // missing symbol/name → dropped
        ],
      }),
      'aa',
    );
    expect(hits.map((h) => h.id)).toEqual(['aave', 'hyperliquid']);
    expect(hits[0]).toMatchObject({ symbol: 'AAVE', kind: 'custom', marketCapRank: 35 });
    expect(hits[1]?.marketCapRank).toBeNull();
  });

  it('returns [] for a blank query without a request', async () => {
    let called = false;
    const http: HttpClient = {
      getJson<T>(): Promise<HttpResult<T>> {
        called = true;
        return Promise.resolve({ ok: true, data: {} as T, status: 200 } as HttpResult<T>);
      },
    };
    expect(await searchCoins(http, '   ')).toEqual([]);
    expect(called).toBe(false);
  });

  it('returns [] on a failed request (degrade-safe)', async () => {
    expect(await searchCoins(httpReturning(null, false), 'aave')).toEqual([]);
  });
});
