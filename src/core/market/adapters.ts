/**
 * Source adapters — concrete implementations of the v1 portfolio seams
 * (PriceSource / AssetCatalog / AccountSource) over the injected HttpClient.
 *
 * Coinbase is primary: the canonical `AssetRef.id` IS the Coinbase base (e.g.
 * `BTC`), so the spot product is just `${id}-USD`, and the catalog is the whole
 * set of Coinbase-vetted USD products. CoinGecko is a degrade-safe fallback for
 * pricing, used only for assets that carry a `coingeckoId`.
 *
 * Everything here is constructed in the shell with a real HttpClient (the core
 * discipline: no concrete provider/Electron import leaks into the model). Every
 * call degrades to `{}` / `[]` on failure — market data is read-only + optional.
 */

import type { HttpClient } from '../http';
import type { AccountSource, AssetCatalog, AssetRef, Candle, PriceSource, TaxLot } from '../types';
import { COINBASE_HOST } from './coinbase';
import { COINGECKO_HOST } from './prices';

/** Optional registry so an adapter can resolve an id → its full AssetRef. */
export type AssetRegistry = Record<string, AssetRef | undefined>;

/** Coinbase candle granularities (seconds): 1m, 5m, 15m, 1h, 6h, 1d. */
const GRANULARITY: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '6h': 21600,
  '1d': 86400,
};

// ─── Coinbase price source (primary) ─────────────────────────────────────────

interface CoinbaseStats {
  last?: string;
}

/**
 * Spot via Coinbase per-product `/stats`. Product = the AssetRef's
 * `coinbaseProductId` when known, else the `${id}-USD` convention. Best-effort +
 * parallel: an unmapped or failed coin is omitted from the result.
 */
export function createCoinbasePriceSource(http: HttpClient, registry: AssetRegistry = {}): PriceSource {
  return {
    name: 'coinbase',
    async spot(ids) {
      const entries = await Promise.all(
        ids.map(async (id): Promise<[string, number] | null> => {
          const product = registry[id]?.coinbaseProductId ?? `${id}-USD`;
          const res = await http.getJson<CoinbaseStats>(
            `https://${COINBASE_HOST}/products/${product}/stats`,
          );
          if (!res.ok) return null;
          const last = Number(res.data.last);
          return Number.isFinite(last) && last > 0 ? [id, last] : null;
        }),
      );
      return Object.fromEntries(entries.filter((e): e is [string, number] => e !== null));
    },
    async candles(id, tf) {
      const product = registry[id]?.coinbaseProductId ?? `${id}-USD`;
      const granularity = GRANULARITY[tf] ?? 86400;
      const res = await http.getJson<[number, number, number, number, number, number][]>(
        `https://${COINBASE_HOST}/products/${product}/candles?granularity=${granularity}`,
      );
      if (!res.ok || !Array.isArray(res.data)) return [];
      // Coinbase rows are [time(s), low, high, open, close, volume], newest-first.
      return res.data
        .filter((c) => Array.isArray(c) && c.length >= 6 && c.every((n) => Number.isFinite(n)))
        .map(([time, low, high, open, close, volume]): Candle => ({
          time: time * 1000,
          open,
          high,
          low,
          close,
          volume,
        }))
        .sort((a, b) => a.time - b.time);
    },
  };
}

// ─── CoinGecko price source (fallback) ───────────────────────────────────────

/**
 * Spot via CoinGecko `simple/price`, keyed on each asset's `coingeckoId`. Assets
 * without a `coingeckoId` are skipped (Coinbase already covers the universe);
 * this is purely a backstop when a Coinbase `/stats` call is unavailable.
 */
export function createCoinGeckoPriceSource(http: HttpClient, registry: AssetRegistry): PriceSource {
  return {
    name: 'coingecko',
    async spot(ids) {
      const geckoToCanonical = new Map<string, string>();
      for (const id of ids) {
        const gid = registry[id]?.coingeckoId;
        if (gid) geckoToCanonical.set(gid, id);
      }
      if (geckoToCanonical.size === 0) return {};
      const list = [...geckoToCanonical.keys()].join(',');
      const res = await http.getJson<Record<string, { usd?: number }>>(
        `https://${COINGECKO_HOST}/api/v3/simple/price?ids=${list}&vs_currencies=usd`,
      );
      if (!res.ok) return {};
      const out: Record<string, number> = {};
      for (const [gid, canonical] of geckoToCanonical) {
        const price = res.data[gid]?.usd;
        if (typeof price === 'number' && Number.isFinite(price)) out[canonical] = price;
      }
      return out;
    },
  };
}

/**
 * Compose a primary + fallback PriceSource: take the primary's prices, then fill
 * any ids it couldn't resolve from the fallback. `candles` prefers the primary.
 */
export function withFallback(primary: PriceSource, fallback: PriceSource): PriceSource {
  const base: PriceSource = {
    name: `${primary.name}+${fallback.name}`,
    async spot(ids) {
      const got = await primary.spot(ids);
      const missing = ids.filter((id) => !(id in got));
      if (missing.length === 0) return got;
      const extra = await fallback.spot(missing);
      return { ...extra, ...got };
    },
  };
  // Omit `candles` entirely when neither side has it (exactOptionalPropertyTypes).
  const candles = primary.candles ?? fallback.candles;
  return candles ? { ...base, candles: (id, tf) => candles(id, tf) } : base;
}

// ─── Coinbase asset catalog (the universe) ───────────────────────────────────

interface CoinbaseProduct {
  id?: string;
  base_currency?: string;
  quote_currency?: string;
  status?: string;
  trading_disabled?: boolean;
}
interface CoinbaseCurrency {
  id?: string;
  name?: string;
}

/**
 * The full Coinbase-vetted universe as searchable/paginated AssetRefs. Pulls
 * `/products` (USD pairs that are `online` + tradable) joined with `/currencies`
 * for proper names. The built list is fetched once and cached. Degrades to an
 * empty catalog on failure.
 */
export function createCoinbaseAssetCatalog(http: HttpClient): AssetCatalog {
  let cache: Promise<AssetRef[]> | null = null;

  async function build(): Promise<AssetRef[]> {
    const [products, currencies] = await Promise.all([
      http.getJson<CoinbaseProduct[]>(`https://${COINBASE_HOST}/products`),
      http.getJson<CoinbaseCurrency[]>(`https://${COINBASE_HOST}/currencies`),
    ]);
    if (!products.ok || !Array.isArray(products.data)) return [];

    const nameById = new Map<string, string>();
    if (currencies.ok && Array.isArray(currencies.data)) {
      for (const c of currencies.data) if (c.id && c.name) nameById.set(c.id, c.name);
    }

    const byBase = new Map<string, AssetRef>();
    for (const p of products.data) {
      if (p.quote_currency !== 'USD' || p.status !== 'online' || p.trading_disabled) continue;
      const base = p.base_currency;
      if (!base || byBase.has(base)) continue;
      byBase.set(base, {
        id: base,
        symbol: base,
        name: nameById.get(base) ?? base,
        coinbaseProductId: p.id ?? `${base}-USD`,
        coingeckoId: null,
      });
    }
    return [...byBase.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
  }

  function all(): Promise<AssetRef[]> {
    if (cache) return cache;
    const pending = build().catch((): AssetRef[] => []);
    cache = pending;
    // A transient outage yields an empty universe; don't let it stick — clear the
    // cache so the next call re-fetches. Only a non-empty build stays memoized.
    void pending.then((list) => {
      if (list.length === 0 && cache === pending) cache = null;
    });
    return pending;
  }

  return {
    name: 'coinbase',
    async search(query, limit = 25) {
      const q = query.trim().toLowerCase();
      const list = await all();
      if (!q) return list.slice(0, limit);
      const scored = list
        .map((a) => {
          const sym = a.symbol.toLowerCase();
          const name = a.name.toLowerCase();
          let score = -1;
          if (sym === q) score = 0;
          else if (sym.startsWith(q)) score = 1;
          else if (name.startsWith(q)) score = 2;
          else if (sym.includes(q) || name.includes(q)) score = 3;
          return { a, score };
        })
        .filter((s) => s.score >= 0)
        .sort((x, y) => x.score - y.score || x.a.symbol.localeCompare(y.a.symbol));
      return scored.slice(0, limit).map((s) => s.a);
    },
    async page(offset, limit) {
      const list = await all();
      return list.slice(offset, offset + limit);
    },
  };
}

// ─── Manual account source (ships in v1) ─────────────────────────────────────

/**
 * The hand-entered book: lots come from the user via the UI/storage, not from a
 * sync. `syncLots` is a no-op (`[]`); a future Coinbase AccountSource implements
 * the same interface to pull authed balances + fills.
 */
export function createManualAccountSource(): AccountSource {
  return {
    name: 'manual',
    kind: 'manual',
    syncLots(): Promise<TaxLot[]> {
      return Promise.resolve([]);
    },
  };
}
