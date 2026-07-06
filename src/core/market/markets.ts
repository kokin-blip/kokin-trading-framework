/**
 * Market discovery — the "Markets" tab's data: a ranked snapshot of the top
 * coins (price, market cap, 24h/7d moves, volume) plus what's trending. This is
 * the non-meme research surface; gainers/losers are derived by the UI from the
 * same ranked list (CoinGecko's dedicated gainers endpoint is paid).
 *
 * The list is **Coinbase-native**: the universe + live price + 24h change come
 * from Coinbase's bulk Advanced-Trade products feed (`fetchCoinbaseMarkets`), so
 * the tab only shows coins you can actually act on in this Coinbase-centric app,
 * at prices that match the rest of it. CoinGecko (`fetchMarkets`) supplies the
 * data Coinbase doesn't carry — market cap, 7-day change, ATH, icons — overlaid
 * by `mergeMarkets`, and stands in entirely if Coinbase is unavailable. All
 * keyless/free (§1A) and degrade-safe: any failure returns `[]`.
 */

import type { HttpClient } from '../http';
import { COINGECKO_HOST } from './prices';

/** Host for Coinbase's public Advanced-Trade market-data endpoints (keyless). */
export const COINBASE_BROKERAGE_HOST = 'api.coinbase.com';

/** One row in the markets table. */
export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  /** CoinGecko icon URL, or null. */
  image: string | null;
  priceUsd: number;
  marketCap: number | null;
  rank: number | null;
  volume24h: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  circulatingSupply: number | null;
  athUsd: number | null;
  /** Percent below the all-time high (negative). */
  athChangePct: number | null;
}

/** A trending coin from CoinGecko's search-trending board. */
export interface TrendingCoin {
  id: string;
  symbol: string;
  name: string;
  rank: number | null;
  thumb: string | null;
}

interface MarketRow {
  id?: string;
  symbol?: string;
  name?: string;
  image?: string;
  current_price?: number;
  market_cap?: number;
  market_cap_rank?: number;
  total_volume?: number;
  price_change_percentage_24h?: number;
  price_change_percentage_7d_in_currency?: number;
  circulating_supply?: number;
  ath?: number;
  ath_change_percentage?: number;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Top `perPage` coins by market cap (with 24h + 7d change). Returns `[]` on any
 * failure. The UI sorts this for gainers/losers and for the headline table.
 */
export async function fetchMarkets(http: HttpClient, perPage = 100): Promise<MarketCoin[]> {
  const url =
    `https://${COINGECKO_HOST}/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc` +
    `&per_page=${perPage}&page=1&sparkline=false&price_change_percentage=24h,7d`;
  const res = await http.getJson<MarketRow[]>(url);
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data.flatMap((r) => {
    const price = num(r.current_price);
    if (
      typeof r.id !== 'string' ||
      typeof r.symbol !== 'string' ||
      typeof r.name !== 'string' ||
      price === null
    ) {
      return [];
    }
    return [
      {
        id: r.id,
        symbol: r.symbol.toUpperCase(),
        name: r.name,
        image: typeof r.image === 'string' ? r.image : null,
        priceUsd: price,
        marketCap: num(r.market_cap),
        rank: num(r.market_cap_rank),
        volume24h: num(r.total_volume),
        change24hPct: num(r.price_change_percentage_24h),
        change7dPct: num(r.price_change_percentage_7d_in_currency),
        circulatingSupply: num(r.circulating_supply),
        athUsd: num(r.ath),
        athChangePct: num(r.ath_change_percentage),
      },
    ];
  });
}

interface BrokerageProduct {
  product_id?: string;
  price?: string;
  price_percentage_change_24h?: string;
  approximate_quote_24h_volume?: string;
  base_display_symbol?: string;
  base_name?: string;
  status?: string;
  is_disabled?: boolean;
  trading_disabled?: boolean;
  view_only?: boolean;
  product_type?: string;
}
interface BrokerageResponse {
  products?: BrokerageProduct[];
}

function snum(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * The Coinbase-tradeable spot universe with live price, 24h change, and 24h USD
 * volume — one bulk call (Coinbase carries no market cap / 7d / ATH / icons, so
 * those come back null and are filled in by {@link mergeMarkets}). Keeps the
 * native `-USD` pairs (drops USDC dupes), online + tradable only, deduped by
 * symbol. Returns `[]` on any failure.
 */
export async function fetchCoinbaseMarkets(http: HttpClient, limit = 250): Promise<MarketCoin[]> {
  const url =
    `https://${COINBASE_BROKERAGE_HOST}/api/v3/brokerage/market/products` +
    `?product_type=SPOT&limit=${limit}`;
  const res = await http.getJson<BrokerageResponse>(url);
  if (!res.ok || !Array.isArray(res.data.products)) return [];
  const seen = new Set<string>();
  const rows: MarketCoin[] = [];
  for (const p of res.data.products) {
    const pid = p.product_id;
    const symbol = p.base_display_symbol;
    const price = snum(p.price);
    if (
      typeof pid !== 'string' ||
      !pid.endsWith('-USD') || // native USD pair only (skips BTC-USDC etc.)
      p.status !== 'online' ||
      p.is_disabled ||
      p.trading_disabled ||
      p.view_only ||
      typeof symbol !== 'string' ||
      price === null ||
      price <= 0 ||
      seen.has(symbol)
    ) {
      continue;
    }
    seen.add(symbol);
    rows.push({
      id: symbol, // provisional — mergeMarkets prefers the CoinGecko id when matched
      symbol: symbol.toUpperCase(),
      name: typeof p.base_name === 'string' && p.base_name ? p.base_name : symbol.toUpperCase(),
      image: null,
      priceUsd: price,
      marketCap: null,
      rank: null,
      volume24h: snum(p.approximate_quote_24h_volume),
      change24hPct: snum(p.price_percentage_change_24h),
      change7dPct: null,
      circulatingSupply: null,
      athUsd: null,
      athChangePct: null,
    });
  }
  return rows;
}

/**
 * Merge the Coinbase spine (which coins, live price, 24h change) with CoinGecko
 * metadata (id, icon, market cap, 7d change, ATH), joined by symbol. The
 * CoinGecko id is preferred so chart-open and tracking keep working; Coinbase
 * supplies the live price. Ranked by market cap (Coinbase-only coins, which have
 * none, fall to the tail ordered by 24h volume). Returns the top `topN`.
 */
export function mergeMarkets(cb: MarketCoin[], cg: MarketCoin[], topN = 100): MarketCoin[] {
  const cgBySymbol = new Map<string, MarketCoin>();
  for (const c of cg) {
    // cg is market-cap-desc, so the first row for a symbol is the dominant coin.
    if (!cgBySymbol.has(c.symbol)) cgBySymbol.set(c.symbol, c);
  }
  const merged = cb.map((row): MarketCoin => {
    const m = cgBySymbol.get(row.symbol);
    return {
      id: m?.id ?? row.id,
      symbol: row.symbol,
      name: row.name || m?.name || row.symbol,
      image: m?.image ?? null,
      priceUsd: row.priceUsd,
      marketCap: m?.marketCap ?? null,
      rank: m?.rank ?? null,
      volume24h: row.volume24h ?? m?.volume24h ?? null,
      change24hPct: row.change24hPct ?? m?.change24hPct ?? null,
      change7dPct: m?.change7dPct ?? null,
      circulatingSupply: m?.circulatingSupply ?? null,
      athUsd: m?.athUsd ?? null,
      athChangePct: m?.athChangePct ?? null,
    };
  });
  merged.sort((a, b) => {
    if (a.marketCap !== null && b.marketCap !== null) return b.marketCap - a.marketCap;
    if (a.marketCap !== null) return -1; // priced-cap coins rank above cap-less ones
    if (b.marketCap !== null) return 1;
    return (b.volume24h ?? 0) - (a.volume24h ?? 0); // tail: order by 24h volume
  });
  return merged.slice(0, topN);
}

interface TrendingResponse {
  coins?: {
    item?: {
      id?: string;
      symbol?: string;
      name?: string;
      market_cap_rank?: number | null;
      thumb?: string;
    };
  }[];
}

/** The current trending board (CoinGecko `/search/trending`). `[]` on failure. */
export async function fetchTrending(http: HttpClient): Promise<TrendingCoin[]> {
  const res = await http.getJson<TrendingResponse>(
    `https://${COINGECKO_HOST}/api/v3/search/trending`,
  );
  if (!res.ok || !Array.isArray(res.data.coins)) return [];
  return res.data.coins.flatMap((c) => {
    const it = c.item;
    if (
      !it ||
      typeof it.id !== 'string' ||
      typeof it.symbol !== 'string' ||
      typeof it.name !== 'string'
    )
      return [];
    return [
      {
        id: it.id,
        symbol: it.symbol.toUpperCase(),
        name: it.name,
        rank: num(it.market_cap_rank),
        thumb: typeof it.thumb === 'string' ? it.thumb : null,
      },
    ];
  });
}
