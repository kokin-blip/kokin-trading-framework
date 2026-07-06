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

/**
 * How a coin is classified, which decides where it's allowed to appear:
 *  - `major`  — an established blue-chip with years of price history. Eligible
 *               everywhere, including the Long-term trend/dip strategy.
 *  - `meme`   — a popular memecoin (DOGE/SHIB/…). Fine as ticker context, but
 *               deliberately barred from the Long-term tab: memecoins fade fast,
 *               so a slow 200-day trend model is the wrong tool for them.
 *  - `custom` — a lesser-known coin the user added by hand. Tracked on the
 *               ticker; admitted to Long-term only if it actually has enough
 *               daily history (the model self-gates on < 200 closes).
 */
export type CoinKind = 'major' | 'meme' | 'custom';

/** A coin's stable identity (CoinGecko id) + display fields + classification. */
export interface CoinMeta {
  id: string;
  symbol: string;
  name: string;
  kind: CoinKind;
}

/**
 * Catalog of popular, well-recognised coins the user can pick from, roughly in
 * market-cap order: established majors first, then the big memecoins. CoinGecko
 * ids must be exact. Lesser-known coins aren't listed here — the user adds those
 * via search ({@link searchCoins}), which is why they carry the `custom` kind.
 */
export const COIN_CATALOG: CoinMeta[] = [
  // ── Established majors (Long-term eligible) ──
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', kind: 'major' },
  { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' },
  { id: 'binancecoin', symbol: 'BNB', name: 'BNB', kind: 'major' },
  { id: 'ripple', symbol: 'XRP', name: 'XRP', kind: 'major' },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano', kind: 'major' },
  { id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche', kind: 'major' },
  { id: 'chainlink', symbol: 'LINK', name: 'Chainlink', kind: 'major' },
  { id: 'tron', symbol: 'TRX', name: 'TRON', kind: 'major' },
  { id: 'polkadot', symbol: 'DOT', name: 'Polkadot', kind: 'major' },
  { id: 'the-open-network', symbol: 'TON', name: 'Toncoin', kind: 'major' },
  { id: 'sui', symbol: 'SUI', name: 'Sui', kind: 'major' },
  { id: 'litecoin', symbol: 'LTC', name: 'Litecoin', kind: 'major' },
  { id: 'bitcoin-cash', symbol: 'BCH', name: 'Bitcoin Cash', kind: 'major' },
  { id: 'stellar', symbol: 'XLM', name: 'Stellar', kind: 'major' },
  // ── Memecoins (ticker only — excluded from Long-term) ──
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin', kind: 'meme' },
  { id: 'shiba-inu', symbol: 'SHIB', name: 'Shiba Inu', kind: 'meme' },
  { id: 'pepe', symbol: 'PEPE', name: 'Pepe', kind: 'meme' },
  { id: 'bonk', symbol: 'BONK', name: 'Bonk', kind: 'meme' },
];

/** Default tracked set when the user hasn't chosen — popular majors + DOGE. */
const DEFAULT_TRACKED_IDS = ['bitcoin', 'ethereum', 'solana', 'binancecoin', 'ripple', 'dogecoin'];
export const MAJOR_COINS: CoinMeta[] = DEFAULT_TRACKED_IDS.map(
  (id) => COIN_CATALOG.find((c) => c.id === id)!,
);

/**
 * Whether a coin may appear in the Long-term strategy. Memecoins are barred by
 * policy (they don't survive a 200-day horizon); majors and user-added coins are
 * allowed (a custom coin still self-gates on insufficient history downstream).
 */
export function isLongTermEligible(coin: CoinMeta): boolean {
  return coin.kind !== 'meme';
}

/** Host CoinGecko is served from — used to scope the shared rate limiter. */
export const COINGECKO_HOST = 'api.coingecko.com';

type SimplePriceResponse = Record<string, { usd?: number; usd_24h_change?: number }>;

/**
 * Fetch spot USD prices + 24h change for the curated {@link MAJOR_COINS}. One
 * request for the whole set. Per-coin degrade: a coin missing a usable price is
 * simply omitted. On a transport/parse failure the whole call returns `[]` — the
 * caller decides whether to keep its last good snapshot.
 */
export async function fetchMajorCoins(
  http: HttpClient,
  coins: CoinMeta[] = MAJOR_COINS,
): Promise<MajorCoin[]> {
  if (coins.length === 0) return [];
  const ids = coins.map((c) => c.id).join(',');
  const url = `https://${COINGECKO_HOST}/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
  const res = await http.getJson<SimplePriceResponse>(url);
  if (!res.ok) return [];
  return coins.flatMap((c) => {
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
export async function fetchDailyCloses(
  http: HttpClient,
  id: string,
  days = 365,
): Promise<number[]> {
  const url = `https://${COINGECKO_HOST}/api/v3/coins/${id}/market_chart?vs_currency=usd&days=${days}`;
  const res = await http.getJson<MarketChartResponse>(url);
  if (!res.ok || !Array.isArray(res.data.prices)) return [];
  return res.data.prices
    .map(([, price]) => price)
    .filter((p): p is number => typeof p === 'number');
}

/** One OHLC candle (USD). `v` is 0 when the source omits volume (CoinGecko). */
export interface Ohlc {
  /** Candle open time, unix ms. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Fetch OHLC candles for a coin from CoinGecko's free `ohlc` endpoint, oldest-
 * first — the fallback charting source for coins not listed on Coinbase. `days`
 * is one of CoinGecko's accepted buckets (1/7/14/30/90/180/365); it picks the
 * candle width automatically. No volume on this endpoint. `[]` on any failure.
 */
export async function fetchCoinGeckoOhlc(
  http: HttpClient,
  id: string,
  days: number,
): Promise<Ohlc[]> {
  const url = `https://${COINGECKO_HOST}/api/v3/coins/${id}/ohlc?vs_currency=usd&days=${days}`;
  const res = await http.getJson<[number, number, number, number, number][]>(url);
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data
    .filter((c) => Array.isArray(c) && c.length >= 5 && c.every((n) => Number.isFinite(n)))
    .map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 }));
}

/** One hit from a coin search — what the "add another coin" box renders. */
export interface CoinSearchResult extends CoinMeta {
  /** CoinGecko market-cap rank, or null when unranked (tiny/illiquid). */
  marketCapRank: number | null;
}

interface SearchResponse {
  coins?: { id?: string; symbol?: string; name?: string; market_cap_rank?: number | null }[];
}

/**
 * Search CoinGecko for a coin to add by hand (the "lesser-known coins" path).
 * Free, keyless `search` endpoint, ordered by relevance/market cap. Results are
 * tagged `custom` — they're tracked on the ticker and admitted to Long-term only
 * if they have the history for it. Returns `[]` on any failure or empty query.
 */
export async function searchCoins(
  http: HttpClient,
  query: string,
  limit = 12,
): Promise<CoinSearchResult[]> {
  const q = query.trim();
  if (q.length === 0) return [];
  const url = `https://${COINGECKO_HOST}/api/v3/search?query=${encodeURIComponent(q)}`;
  const res = await http.getJson<SearchResponse>(url);
  if (!res.ok || !Array.isArray(res.data.coins)) return [];
  return res.data.coins
    .filter(
      (c): c is { id: string; symbol: string; name: string; market_cap_rank?: number | null } =>
        typeof c.id === 'string' && typeof c.symbol === 'string' && typeof c.name === 'string',
    )
    .slice(0, limit)
    .map((c) => ({
      id: c.id,
      symbol: c.symbol.toUpperCase(),
      name: c.name,
      kind: 'custom' as const,
      marketCapRank: typeof c.market_cap_rank === 'number' ? c.market_cap_rank : null,
    }));
}
