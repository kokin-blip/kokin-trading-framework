import { describe, expect, it } from 'vitest';
import type { HttpClient, HttpResult } from '../src/core/http';
import {
  fetchCoinGeckoGlobalHistory,
  fetchCoinGeckoMarketHistory,
  fetchCoinGeckoUsage,
} from '../src/core/market/coingecko-research';

function stub(handler: (url: string, init?: RequestInit) => HttpResult<unknown>): HttpClient {
  return {
    async getJson<T>(url: string, init?: RequestInit) {
      return handler(url, init) as HttpResult<T>;
    },
  };
}

describe('CoinGecko research API', () => {
  it('validates a Pro key through a header and derives plan limits without leaking the key', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const http = stub((url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        data: {
          plan: 'Analyst',
          api_key_rate_limit_request_per_minute: 500,
          api_key_monthly_call_credit: 500_000,
          api_key_current_total_monthly_calls: 120,
        },
      };
    });
    const usage = await fetchCoinGeckoUsage(http, 'secret-pro-key');
    expect(usage).toMatchObject({
      plan: 'Analyst',
      maximumHistoryYears: 13,
      remainingCredits: 499_880,
    });
    expect(calls[0]!.url).not.toContain('secret-pro-key');
    expect(new Headers(calls[0]!.init?.headers).get('x-cg-pro-api-key')).toBe('secret-pro-key');
  });

  it('normalizes validated chart and OHLC rows to completed UTC days', async () => {
    const day = 86_400_000;
    const now = 4 * day + 12_000;
    const http = stub((url) => {
      if (url.includes('/ohlc/range')) {
        return {
          ok: true,
          status: 200,
          data: [[day, 9, 12, 8, 11], [2 * day, 19, 22, 18, 20], [4 * day, 20, 22, 19, 21]],
        };
      }
      return {
        ok: true,
        status: 200,
        data: {
          prices: [
            [day + 123, 10],
            [2 * day, 20],
            [4 * day, 40],
          ],
          market_caps: [
            [day, 1_000],
            [2 * day, 2_000],
          ],
          total_volumes: [
            [day, 100],
            [2 * day, 200],
          ],
        },
      };
    });
    const points = await fetchCoinGeckoMarketHistory(http, 'key', 'bitcoin', 0, 9_999, now);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({
      assetId: 'bitcoin',
      dayS: 86_400,
      open: 9,
      high: 12,
      low: 8,
      close: 11,
      marketCapUsd: 1_000,
      volume24hUsd: 100,
    });
    expect(points[1]).toMatchObject({ dayS: 172_800, close: 20, open: 19 });
  });

  it('rejects partial or malformed provider rows instead of promoting a successful empty dataset', async () => {
    const day = 86_400_000;
    const partial = stub((url) => {
      if (url.includes('/ohlc/range')) {
        return { ok: true, status: 200, data: [[day, 9, 8, 10, 11]] };
      }
      return {
        ok: true,
        status: 200,
        data: {
          prices: [[day, 10], ['bad']],
          market_caps: [[day, 1_000]],
          total_volumes: [[day, 100]],
        },
      };
    });
    await expect(
      fetchCoinGeckoMarketHistory(partial, 'key', 'bitcoin', 0, 9_999, 3 * day),
    ).rejects.toThrow('provider data was partial');

    const empty = stub((url) =>
      url.includes('/ohlc/range')
        ? { ok: true, status: 200, data: [] }
        : {
            ok: true,
            status: 200,
            data: { prices: [], market_caps: [], total_volumes: [] },
          },
    );
    await expect(
      fetchCoinGeckoMarketHistory(empty, 'key', 'bitcoin', 0, 9_999, 3 * day),
    ).rejects.toThrow('provider data was no_data');
  });

  it('merges global market cap and volume and reports actionable authorization errors', async () => {
    const day = 86_400_000;
    const ok = stub(() => ({
      ok: true,
      status: 200,
      data: { market_cap_chart: { market_cap: [[day, 10_000]], volume: [[day, 500]] } },
    }));
    expect(await fetchCoinGeckoGlobalHistory(ok, 'key', 'max', 3 * day)).toMatchObject([
      { dayS: 86_400, marketCapUsd: 10_000, volume24hUsd: 500 },
    ]);

    const denied = stub(() => ({ ok: false, status: 401, reason: 'http', retried: 0 }));
    await expect(fetchCoinGeckoUsage(denied, 'never-print-me')).rejects.toThrow(
      'rejected the API key',
    );
  });
});
