import { describe, expect, it } from 'vitest';
import { createCoinbaseAccountSource, replayFills } from '../src/core/market/coinbase-account';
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
      trade_id: 't1',
      trade_time: '2025-01-01T00:00:00Z',
    },
  ],
};

describe('createCoinbaseAccountSource', () => {
  it('replays buy fills into per-lot cost basis matching the live balance', async () => {
    const http = fakeHttp([
      ['/accounts', ACCOUNTS],
      ['/fills', FILLS],
    ]);
    const lots = await createCoinbaseAccountSource({ http, now: () => NOW }).syncLots();

    expect(lots).toHaveLength(1); // ETH (zero) + USD (fiat) skipped
    const btc = lots[0]!;
    expect(btc.asset.id).toBe('BTC');
    expect(btc.quantity).toBe(0.5);
    expect(btc.remaining).toBe(0.5);
    // one buy lot: 0.5 @ 40000 + 10 commission = 20010
    expect(btc.costUsd).toBeCloseTo(20010, 6);
    expect(btc.acquiredAt).toBe(Date.parse('2025-01-01T00:00:00Z'));
    expect(btc.source).toBe('coinbase');
    expect(btc.externalId).toBe('coinbase-fill:t1');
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

const fill = (
  side: 'BUY' | 'SELL',
  size: string,
  price: string,
  trade_id: string,
  trade_time: string,
  commission = '0',
) => ({ product_id: 'BTC-USD', side, size, price, trade_id, trade_time, commission });

describe('replayFills', () => {
  it('keeps per-lot cost basis and consumes sells FIFO', () => {
    const fills = [
      fill('BUY', '1', '10000', 'b1', '2025-01-01T00:00:00Z'),
      fill('BUY', '1', '20000', 'b2', '2025-02-01T00:00:00Z'),
      fill('SELL', '1', '25000', 's1', '2025-03-01T00:00:00Z'), // FIFO drops b1
    ];
    const { lots, disposals } = replayFills(fills, new Map([['BTC', 1]]), 'fifo', NOW);
    expect(lots).toHaveLength(1);
    expect(lots[0]!.externalId).toBe('coinbase-fill:b2'); // b1 consumed
    expect(lots[0]!.remaining).toBe(1);
    expect(lots[0]!.costUsd).toBe(20000);
    // the sell becomes a coinbase disposal: sold b1 (cost 10000) for 25000 → +15000
    expect(disposals).toHaveLength(1);
    expect(disposals[0]!.source).toBe('coinbase');
    expect(disposals[0]!.realizedPnlUsd).toBeCloseTo(15000, 6);
  });

  it('adds a 0-cost lot for a balance no fill explains (deposit/reward)', () => {
    const fills = [fill('BUY', '1', '10000', 'b1', '2025-01-01T00:00:00Z')];
    const { lots } = replayFills(fills, new Map([['BTC', 1.5]]), 'fifo', NOW);
    expect(lots).toHaveLength(2);
    const extra = lots.find((l) => l.costUsd === 0)!;
    expect(extra.remaining).toBeCloseTo(0.5, 9);
    expect(extra.externalId).toBe('coinbase:BTC');
  });

  it('scales lots down when the live balance is below the replayed amount', () => {
    const fills = [fill('BUY', '2', '10000', 'b1', '2025-01-01T00:00:00Z')];
    const { lots } = replayFills(fills, new Map([['BTC', 1]]), 'fifo', NOW); // half withdrawn
    expect(lots).toHaveLength(1);
    expect(lots[0]!.remaining).toBeCloseTo(1, 9);
  });

  it('returns a single 0-cost lot when there are no fills', () => {
    const { lots } = replayFills([], new Map([['BTC', 0.3]]), 'fifo', NOW);
    expect(lots).toHaveLength(1);
    expect(lots[0]!.costUsd).toBe(0);
    expect(lots[0]!.remaining).toBe(0.3);
  });
});
