/**
 * Market discovery — the "Markets" tab's data: a ranked snapshot of the top
 * coins (price, market cap, 24h/7d moves, volume) plus what's trending. This is
 * the non-meme research surface; gainers/losers are derived by the UI from the
 * same ranked list (CoinGecko's dedicated gainers endpoint is paid).
 *
 * Source: CoinGecko's free, keyless `/coins/markets` + `/search/trending`
 * (§1A). Rate-limited, so the main process caches the snapshot. Degrade-safe:
 * any failure returns `[]` and the caller keeps its last good snapshot.
 */

import type { HttpClient } from '../http';
import { COINGECKO_HOST } from './prices';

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
