import { describe, expect, it } from 'vitest';
import { fetchMajorCoins } from '../src/core/market';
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
});
