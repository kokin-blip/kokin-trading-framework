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
