/**
 * Blue-chip market context — spot USD prices of the major cryptocurrencies, for
 * a dashboard ticker. Memecoin risk appetite tracks the broad market (when BTC/
 * ETH/SOL bleed, the degens go risk-off), so this is informational context, not
 * a trading input.
 *
 * Source: CoinGecko's public `simple/price` endpoint — free and keyless, so it
 * satisfies the §1A free-path constraint. It is also strictly optional: any
 * failure degrades to an empty list (the caller keeps the last good prices), it
 * never blocks or errors the dashboard.
 */

import type { HttpClient } from '../http';

/** One major coin's spot price and 24h move. */
export interface MajorCoin {
  /** CoinGecko id (stable identity for the lookup). */
  id: string;
  /** Ticker symbol shown in the UI, e.g. "BTC". */
  symbol: string;
  /** Display name, e.g. "Bitcoin". */
  name: string;
  /** Spot price in USD. */
  priceUsd: number;
  /** 24h percent change, or null when the source omitted it. */
  change24hPct: number | null;
}

/** The curated blue-chip set, in display order. */
export const MAJOR_COINS: { id: string; symbol: string; name: string }[] = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { id: 'solana', symbol: 'SOL', name: 'Solana' },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin' },
];

/** Host CoinGecko is served from — used to scope the shared rate limiter. */
export const COINGECKO_HOST = 'api.coingecko.com';

type SimplePriceResponse = Record<string, { usd?: number; usd_24h_change?: number }>;

/**
 * Fetch spot USD prices + 24h change for the curated {@link MAJOR_COINS}. One
 * request for the whole set. Per-coin degrade: a coin missing a usable price is
 * simply omitted. On a transport/parse failure the whole call returns `[]` — the
 * caller decides whether to keep its last good snapshot.
 */
export async function fetchMajorCoins(http: HttpClient): Promise<MajorCoin[]> {
  const ids = MAJOR_COINS.map((c) => c.id).join(',');
  const url = `https://${COINGECKO_HOST}/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
  const res = await http.getJson<SimplePriceResponse>(url);
  if (!res.ok) return [];
  return MAJOR_COINS.flatMap((c) => {
    const row = res.data[c.id];
    if (!row || typeof row.usd !== 'number') return [];
    return [
      {
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        priceUsd: row.usd,
        change24hPct: typeof row.usd_24h_change === 'number' ? row.usd_24h_change : null,
      },
    ];
  });
}

interface MarketChartResponse {
  /** `[ [unixMs, priceUsd], … ]`, oldest-first. */
  prices?: [number, number][];
}

/**
 * Fetch daily USD closes for a coin from CoinGecko's free `market_chart`
 * endpoint (oldest-first). `days` > 90 returns daily granularity automatically
 * (no paid `interval` param). Returns `[]` on any failure — the caller keeps its
 * last good history.
 */
export async function fetchDailyCloses(http: HttpClient, id: string, days = 365): Promise<number[]> {
  const url = `https://${COINGECKO_HOST}/api/v3/coins/${id}/market_chart?vs_currency=usd&days=${days}`;
  const res = await http.getJson<MarketChartResponse>(url);
  if (!res.ok || !Array.isArray(res.data.prices)) return [];
  return res.data.prices.map(([, price]) => price).filter((p): p is number => typeof p === 'number');
}
