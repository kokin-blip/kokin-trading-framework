import { describe, expect, it } from 'vitest';
import { createCoinbaseAccountSource } from '../src/core/market/coinbase-account';
import type { HttpClient, HttpResult } from '../src/core/http';

const NOW = 1_700_000_000_000;

/** Fake HttpClient that matches a URL fragment to a canned JSON payload. */
function fakeHttp(routes: Array<[string, unknown]>, fail = new Set<string>()): HttpClient {
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      for (const frag of fail) {
        if (url.includes(frag)) {
          return Promise.resolve({ ok: false, status: 500, reason: 'http', retried: 0 });
        }
      }
      for (const [frag, data] of routes) {
        if (url.includes(frag)) {
          return Promise.resolve({ ok: true, data: data as T, status: 200 });
        }
      }
      return Promise.resolve({ ok: false, status: 404, reason: 'http', retried: 0 });
    },
  };
}

const ACCOUNTS = {
  accounts: [
    { currency: 'BTC', available_balance: { value: '0.5' }, hold: { value: '0' } },
    { currency: 'ETH', available_balance: { value: '0' }, hold: { value: '0' } }, // zero → skip
    { currency: 'USD', available_balance: { value: '100' } }, // fiat → skip
  ],
  has_next: false,
};

const FILLS = {
  fills: [
    {
      product_id: 'BTC-USD',
      price: '40000',
      size: '0.5',
      commission: '10',
      side: 'BUY',
      trade_time: '2025-01-01T00:00:00Z',
    },
  ],
};

describe('createCoinbaseAccountSource', () => {
  it('projects held balances into one lot per currency, cost from buy fills', async () => {
    const http = fakeHttp([
      ['/accounts', ACCOUNTS],
      ['/fills', FILLS],
    ]);
    const lots = await createCoinbaseAccountSource({ http, now: () => NOW }).syncLots();

    expect(lots).toHaveLength(1); // ETH (zero) + USD (fiat) skipped
    const btc = lots[0]!;
    expect(btc.asset.id).toBe('BTC');
    expect(btc.asset.coinbaseProductId).toBe('BTC-USD');
    expect(btc.quantity).toBe(0.5);
    expect(btc.remaining).toBe(0.5);
    // avg cost = (40000*0.5 + 10) / 0.5 = 40020 → costUsd = 40020 * 0.5 = 20010
    expect(btc.costUsd).toBeCloseTo(20010, 6);
    expect(btc.acquiredAt).toBe(Date.parse('2025-01-01T00:00:00Z'));
    expect(btc.source).toBe('coinbase');
    expect(btc.externalId).toBe('coinbase:BTC');
  });

  it('imports balances with zero cost basis when fills are unavailable', async () => {
    const http = fakeHttp([['/accounts', ACCOUNTS]], new Set(['/fills']));
    const lots = await createCoinbaseAccountSource({ http, now: () => NOW }).syncLots();
    expect(lots).toHaveLength(1);
    expect(lots[0]!.costUsd).toBe(0);
    expect(lots[0]!.acquiredAt).toBe(NOW);
  });

  it('degrades to [] when the balances call fails (never wipes existing lots)', async () => {
    const http = fakeHttp([], new Set(['/accounts']));
    const lots = await createCoinbaseAccountSource({ http, now: () => NOW }).syncLots();
    expect(lots).toEqual([]);
  });
});
