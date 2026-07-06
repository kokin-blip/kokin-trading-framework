import { describe, expect, it } from 'vitest';
import { fetchUnlock, unlockSlug } from '../src/core/market';
import type { CoinMeta } from '../src/core/market';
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

const SUI: CoinMeta = { id: 'sui', symbol: 'SUI', name: 'Sui', kind: 'major' };
const BTC: CoinMeta = { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' };

/** Builds an emissions payload with a couple of same-day future tranches + supply. */
function emissions(futureSecs: number) {
  return {
    metadata: {
      events: [
        { timestamp: 1_600_000_000, noOfTokens: [999] }, // past — ignored
        { timestamp: futureSecs, noOfTokens: [60_000_000] },
        { timestamp: futureSecs, noOfTokens: [40_000_000] }, // same day → summed
        { timestamp: futureSecs + 86_400, noOfTokens: [10_000_000] }, // later → ignored
      ],
    },
    documentedData: {
      // Two category series; final cumulative unlock sums to 10,000,000,000 supply.
      data: [
        { data: [{ unlocked: 0 }, { unlocked: 6_000_000_000 }] },
        { data: [{ unlocked: 0 }, { unlocked: 4_000_000_000 }] },
      ],
    },
  };
}

describe('unlockSlug', () => {
  it('maps coins with a vesting schedule, null for those without', () => {
    expect(unlockSlug(SUI)).toBe('sui');
    expect(
      unlockSlug({ id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche', kind: 'major' }),
    ).toBe('avalanche');
    expect(unlockSlug(BTC)).toBeNull();
  });
});

describe('fetchUnlock', () => {
  it('returns the soonest future event, summing same-day tranches, with % of supply', async () => {
    const future = Math.floor(Date.now() / 1000) + 9 * 86_400;
    const u = await fetchUnlock(httpReturning(emissions(future)), SUI);
    expect(u).not.toBeNull();
    expect(u?.amountTokens).toBe(100_000_000); // 60M + 40M same-day
    expect(u?.pctSupply).toBeCloseTo(1.0, 5); // 100M / 10B
    expect(Math.round((u!.date - Date.now()) / 86_400_000)).toBe(9);
  });

  it('returns null when there is no future event', async () => {
    const past = Math.floor(Date.now() / 1000) - 86_400;
    expect(await fetchUnlock(httpReturning(emissions(past)), SUI)).toBeNull();
  });

  it('returns null for a coin with no schedule, without a request', async () => {
    let called = false;
    const http: HttpClient = {
      getJson<T>(): Promise<HttpResult<T>> {
        called = true;
        return Promise.resolve({ ok: true, data: {} as T, status: 200 } as HttpResult<T>);
      },
    };
    expect(await fetchUnlock(http, BTC)).toBeNull();
    expect(called).toBe(false);
  });

  it('returns null on a failed request (degrade-safe)', async () => {
    expect(await fetchUnlock(httpReturning(null, false), SUI)).toBeNull();
  });

  it('leaves pctSupply null when supply data is absent', async () => {
    const future = Math.floor(Date.now() / 1000) + 5 * 86_400;
    const u = await fetchUnlock(
      httpReturning({ metadata: { events: [{ timestamp: future, noOfTokens: [123] }] } }),
      SUI,
    );
    expect(u?.amountTokens).toBe(123);
    expect(u?.pctSupply).toBeNull();
  });
});
