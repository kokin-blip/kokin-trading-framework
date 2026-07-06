import { describe, expect, it } from 'vitest';
import { dcaBacktest, fetchYields } from '../src/core/market';
import type { HttpClient, HttpResult } from '../src/core/http';

function httpReturning(payload: unknown, ok = true): HttpClient {
  return {
    getJson<T>(): Promise<HttpResult<T>> {
      return Promise.resolve(
        ok
          ? ({ ok: true, data: payload as T, status: 200 } as HttpResult<T>)
          : ({ ok: false, status: 503, reason: 'http', retried: 1 } as HttpResult<T>),
      );
    },
  };
}

describe('dcaBacktest', () => {
  it('accumulates units each step and values them at the last close', () => {
    // Buy $100 at price 10 then at price 20 → 10 + 5 = 15 units; last price 20.
    const r = dcaBacktest([10, 20], 100, 1)!;
    expect(r.contributions).toBe(2);
    expect(r.investedUsd).toBe(200);
    expect(r.units).toBeCloseTo(15, 9);
    expect(r.valueUsd).toBeCloseTo(300, 9); // 15 × 20
    expect(r.avgCostUsd).toBeCloseTo(200 / 15, 9);
    expect(r.returnPct).toBeCloseTo(50, 9);
    // Lump sum: $200 at price 10 = 20 units → $400 → +100%.
    expect(r.lumpSumReturnPct).toBeCloseTo(100, 9);
  });

  it('respects the cadence (every N days)', () => {
    // 5 closes, every 2 days → buys at indices 0,2,4 = 3 buys.
    const r = dcaBacktest([10, 11, 12, 13, 14], 50, 2)!;
    expect(r.contributions).toBe(3);
    expect(r.investedUsd).toBe(150);
  });

  it('returns null for too-short history or non-positive contribution', () => {
    expect(dcaBacktest([10], 100, 1)).toBeNull();
    expect(dcaBacktest([10, 20], 0, 1)).toBeNull();
  });
});

describe('fetchYields', () => {
  it('keeps the best single-asset, high-TVL pool per symbol', async () => {
    const y = await fetchYields(
      httpReturning({
        data: [
          { symbol: 'SOL', project: 'a', chain: 'Solana', apy: 4, tvlUsd: 2e6 },
          { symbol: 'SOL', project: 'b', chain: 'Solana', apy: 6, tvlUsd: 3e6 }, // higher → wins
          { symbol: 'SOL', project: 'c', chain: 'Solana', apy: 9, tvlUsd: 100 }, // tvl too low → dropped
          { symbol: 'USDC-ETH', project: 'lp', chain: 'Ethereum', apy: 50, tvlUsd: 9e9 }, // LP pair → dropped
        ],
      }),
    );
    expect(y['SOL']).toMatchObject({ apyPct: 6, project: 'b' });
    expect(y['USDC-ETH']).toBeUndefined();
  });

  it('returns {} on a failed request (degrade-safe)', async () => {
    expect(await fetchYields(httpReturning(null, false))).toEqual({});
  });
});
