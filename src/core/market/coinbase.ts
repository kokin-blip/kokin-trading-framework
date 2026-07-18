/**
 * Coinbase market-data provider — a free, keyless fallback for the price ticker
 * and the long-term daily closes when CoinGecko's free tier is rate-limiting us
 * (its 429s are why the long-term loop has to space calls). Uses Coinbase's
 * public Exchange endpoints (no key, no account).
 *
 * This module is deliberately namespaced as the seam for a later Coinbase
 * integration: once the app is past paper trading (BUILD_PLAN 5.8), Coinbase
 * Wallet / CDP balance + execution calls land here beside the market-data ones,
 * with no refactor to the callers. Market data today is read-only and optional —
 * any failure degrades to `[]` / `null`.
 */

import type { HttpClient } from '../http';
import type { CoinMeta, MajorCoin, Ohlc } from './prices';

/** Host the public Coinbase Exchange market-data API is served from. */
export const COINBASE_HOST = 'api.exchange.coinbase.com';

/**
 * CoinGecko id → Coinbase product id, for coins listed on Coinbase. Coins absent
 * here have no Coinbase fallback (handled best-effort as `${SYMBOL}-USD`). USD
 * pairs are the deepest/most reliable.
 */
const PRODUCT_BY_ID: Record<string, string> = {
  bitcoin: 'BTC-USD',
  ethereum: 'ETH-USD',
  solana: 'SOL-USD',
  ripple: 'XRP-USD',
  cardano: 'ADA-USD',
  'avalanche-2': 'AVAX-USD',
  chainlink: 'LINK-USD',
  polkadot: 'DOT-USD',
  litecoin: 'LTC-USD',
  'bitcoin-cash': 'BCH-USD',
  stellar: 'XLM-USD',
  sui: 'SUI-USD',
  dogecoin: 'DOGE-USD',
  'shiba-inu': 'SHIB-USD',
  pepe: 'PEPE-USD',
  bonk: 'BONK-USD',
  // Not on Coinbase as standard USD pairs: binancecoin (BNB), tron (TRX),
  // the-open-network (TON) — these simply have no Coinbase fallback.
};

/** The Coinbase product id for a coin, or `null` when it isn't mappable. */
export function coinbaseProduct(coin: CoinMeta): string | null {
  return PRODUCT_BY_ID[coin.id] ?? (coin.kind === 'custom' ? `${coin.symbol}-USD` : null);
}

interface StatsResponse {
  open?: string;
  last?: string;
}

/**
 * Spot price + 24h change for the given coins, via per-product `/stats` (which
 * carries both today's open and the last trade). Best-effort and parallel: a
 * coin with no Coinbase pair or a failed request is simply omitted. Returns `[]`
 * if nothing resolved.
 */
export async function fetchCoinbaseSpot(http: HttpClient, coins: CoinMeta[]): Promise<MajorCoin[]> {
  const targets = coins.flatMap((c) => {
    const product = coinbaseProduct(c);
    return product ? [{ coin: c, product }] : [];
  });
  const rows = await Promise.all(
    targets.map(async ({ coin, product }): Promise<MajorCoin | null> => {
      const res = await http.getJson<StatsResponse>(
        `https://${COINBASE_HOST}/products/${product}/stats`,
      );
      if (!res.ok) return null;
      const last = Number(res.data.last);
      const open = Number(res.data.open);
      if (!Number.isFinite(last) || last <= 0) return null;
      const change = Number.isFinite(open) && open > 0 ? ((last - open) / open) * 100 : null;
      return {
        id: coin.id,
        symbol: coin.symbol,
        name: coin.name,
        priceUsd: last,
        change24hPct: change,
      };
    }),
  );
  return rows.filter((r): r is MajorCoin => r !== null);
}

/** One Coinbase candle: `[time, low, high, open, close, volume]`. */
type Candle = [number, number, number, number, number, number];

/**
 * Daily USD closes for a coin from Coinbase's `/candles` (granularity 86400s),
 * oldest-first. Coinbase returns newest-first and caps at ~300 candles — enough
 * for the 200-day trend filter. Returns `[]` on any failure or no mapping.
 */
export async function fetchCoinbaseDailyCloses(
  http: HttpClient,
  coin: CoinMeta,
): Promise<number[]> {
  const product = coinbaseProduct(coin);
  if (!product) return [];
  const res = await http.getJson<Candle[]>(
    `https://${COINBASE_HOST}/products/${product}/candles?granularity=86400`,
  );
  if (!res.ok || !Array.isArray(res.data)) return [];
  // Newest-first → oldest-first; close is index 4.
  return res.data
    .slice()
    .reverse()
    .map((c) => (Array.isArray(c) ? c[4] : NaN))
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p));
}

const DAY_S = 86_400;
/** Coinbase caps each /candles response at ~300 rows. */
const CANDLES_PER_PAGE = 300;

/** One page of a deep-history fetch: daily closes keyed by UTC day timestamp (seconds). */
export interface DailyClose {
  /** Candle open time, seconds since epoch (UTC midnight). */
  timeS: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Daily traded volume (base units); present when Coinbase reported it. */
  volume?: number;
}

/**
 * Deep daily USD close history via paginated `/candles` windows (free, keyless).
 * Coinbase caps responses at ~300 candles, but honors `start`/`end`, so paging
 * backward 300 days at a time reaches the product's launch (BTC-USD → 2015).
 * Stops early when a page comes back empty (before listing) or on any HTTP
 * failure, returning whatever it has — degrade-safe, oldest-first, deduped.
 * `sinceTimeS` (exclusive) lets callers fetch only the tail they're missing.
 */
export async function fetchCoinbaseDailyHistory(
  http: HttpClient,
  coin: CoinMeta,
  opts: { maxDays: number; sinceTimeS?: number; nowS?: number } ,
): Promise<DailyClose[]> {
  const product = coinbaseProduct(coin);
  if (!product) return [];
  const nowS = opts.nowS ?? Math.floor(Date.now() / 1000);
  const floorS = Math.max(
    nowS - Math.max(1, Math.floor(opts.maxDays)) * DAY_S,
    (opts.sinceTimeS ?? 0) + DAY_S,
  );

  const byTime = new Map<
    number,
    { open: number; high: number; low: number; close: number; volume?: number }
  >();
  let end = nowS;
  while (end > floorS) {
    const start = Math.max(floorS, end - CANDLES_PER_PAGE * DAY_S);
    const iso = (s: number) => new Date(s * 1000).toISOString();
    const res = await http.getJson<Candle[]>(
      `https://${COINBASE_HOST}/products/${product}/candles?granularity=${DAY_S}&start=${iso(start)}&end=${iso(end)}`,
    );
    if (!res.ok) {
      throw new Error(
        `Coinbase daily history request failed (${res.status || res.reason}); cached history was left unchanged.`,
      );
    }
    if (!Array.isArray(res.data)) {
      throw new Error('Coinbase daily history response was invalid; cached history was left unchanged.');
    }
    let added = 0;
    let invalidRows = 0;
    for (const c of res.data) {
      if (!Array.isArray(c) || c.length < 6) {
        invalidRows += 1;
        continue;
      }
      const [timeS, low, high, open, close, volume] = c;
      if (
        !Number.isFinite(timeS) ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close) ||
        open <= 0 ||
        high <= 0 ||
        low <= 0 ||
        close <= 0 ||
        high < low ||
        open < low ||
        open > high ||
        close < low ||
        close > high ||
        timeS > nowS ||
        !Number.isFinite(volume) ||
        volume < 0
      ) {
        invalidRows += 1;
        continue;
      }
      if (timeS < floorS) continue;
      const duplicate = byTime.get(timeS);
      if (duplicate) {
        if (
          duplicate.open !== open ||
          duplicate.high !== high ||
          duplicate.low !== low ||
          duplicate.close !== close ||
          duplicate.volume !== volume
        ) {
          throw new Error(
            'Coinbase daily history returned conflicting duplicate candles; cached history was left unchanged.',
          );
        }
        continue;
      }
      byTime.set(timeS, {
        open,
        high,
        low,
        close,
        volume,
      });
      added += 1;
    }
    if (invalidRows > 0) {
      throw new Error(
        `Coinbase daily history response contained ${invalidRows} malformed candle row${invalidRows === 1 ? '' : 's'}; cached history was left unchanged.`,
      );
    }
    if (added === 0) break; // reached pre-listing history (or a dead window)
    end = start;
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([timeS, v]) => ({ timeS, ...v }));
}

/** Coinbase candle granularities (seconds): 1m, 5m, 15m, 1h, 6h, 1d. */
export type CoinbaseGranularity = 60 | 300 | 900 | 3600 | 21600 | 86400;

/**
 * OHLC candles for a coin from Coinbase's `/candles` (returns the latest ~300 at
 * the given granularity), oldest-first. Coinbase rows are
 * `[time(s), low, high, open, close, volume]`, newest-first. Returns `[]` when
 * the coin has no Coinbase product or on any failure — the caller falls back to
 * the CoinGecko OHLC source.
 */
export async function fetchCoinbaseCandles(
  http: HttpClient,
  coin: CoinMeta,
  granularity: CoinbaseGranularity,
): Promise<Ohlc[]> {
  const product = coinbaseProduct(coin);
  if (!product) return [];
  const res = await http.getJson<[number, number, number, number, number, number][]>(
    `https://${COINBASE_HOST}/products/${product}/candles?granularity=${granularity}`,
  );
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data
    .filter((c) => Array.isArray(c) && c.length >= 6 && c.every((n) => Number.isFinite(n)))
    .map(([time, low, high, open, close, volume]) => ({
      t: time * 1000,
      o: open,
      h: high,
      l: low,
      c: close,
      v: volume,
    }))
    .sort((a, b) => a.t - b.t); // oldest-first
}
