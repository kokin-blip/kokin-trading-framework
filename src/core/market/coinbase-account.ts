/**
 * Coinbase AccountSource — pulls the user's real balances (and fills, for a
 * cost-basis estimate) from the authed Advanced Trade REST API and projects them
 * into the lot ledger as {@link TaxLot}s. Same seam as {@link createManualAccountSource};
 * the shell injects an authed HttpClient (see {@link createCoinbaseSignedFetch}).
 *
 * Cost basis comes from a faithful REPLAY of the trade history: each buy fill
 * becomes a lot (real price + commission + time); each sell consumes lots via
 * the cost-basis engine ({@link disposeLots}), leaving the true remaining lots.
 * The replayed holdings are then reconciled to the live balances (deposits/
 * rewards with no fills → a 0-cost lot; unseen withdrawals → scaled down).
 * Degrade-safe: a failed balances call imports nothing (never wipes existing).
 */

import type { HttpClient } from '../http';
import type { AccountSource, AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types';
import { disposeLots } from '../portfolio';
import { COINBASE_API_HOST } from './coinbase-auth';

interface CbBalance {
  value?: string;
}
interface CbAccount {
  currency?: string;
  available_balance?: CbBalance;
  hold?: CbBalance;
}
interface CbAccountsPage {
  accounts?: CbAccount[];
  has_next?: boolean;
  cursor?: string;
}
interface CbFill {
  trade_id?: string;
  product_id?: string;
  price?: string;
  size?: string;
  commission?: string;
  side?: string;
  trade_time?: string;
}
interface CbFillsPage {
  fills?: CbFill[];
  cursor?: string;
}

const BASE = `https://${COINBASE_API_HOST}/api/v3/brokerage`;

export interface CoinbaseAccountOptions {
  /** An authed Coinbase REST client (a signed-fetch HttpClient). */
  http: HttpClient;
  /** Cost-basis method for replaying sells (defaults to fifo). */
  method?: CostBasisMethod;
  now?: () => number;
  /** Safety cap on pagination loops. */
  maxPages?: number;
}

const EPS = 1e-9;

function assetFor(currency: string): AssetRef {
  return {
    id: currency,
    symbol: currency,
    name: currency,
    coinbaseProductId: `${currency}-USD`,
    coingeckoId: null,
  };
}

/** A 0-cost lot for held units no fill explains (deposits / staking rewards). */
function zeroCostLot(currency: string, quantity: number, now: number): TaxLot {
  return {
    id: `coinbase-${currency}`,
    asset: assetFor(currency),
    quantity,
    remaining: quantity,
    costUsd: 0,
    acquiredAt: now,
    source: 'coinbase',
    externalId: `coinbase:${currency}`,
  };
}

/**
 * Replay the trade history into the current open lots: each buy → a lot (real
 * price + commission + time), each sell consumes lots via {@link disposeLots}.
 * The result is reconciled to live `balances` (currency → quantity) so the
 * imported quantity always matches the wallet, while cost basis stays accurate
 * where fills exist. Pure + deterministic.
 */
export interface CoinbaseLedger {
  lots: TaxLot[];
  disposals: Disposal[];
}

export function replayFills(
  fills: CbFill[],
  balances: Map<string, number>,
  method: CostBasisMethod,
  now: number,
): CoinbaseLedger {
  const ordered = fills
    .map((f) => ({ f, t: f.trade_time ? Date.parse(f.trade_time) : NaN }))
    .filter((x) => Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t);

  let lots: TaxLot[] = [];
  const disposals: Disposal[] = [];
  for (const { f, t } of ordered) {
    const base = (f.product_id ?? '').split('-')[0];
    if (!base) continue;
    const price = Number(f.price);
    const size = Number(f.size);
    const commission = Number(f.commission) || 0;
    if (!Number.isFinite(price) || !Number.isFinite(size) || size <= 0) continue;
    const side = (f.side ?? '').toUpperCase();
    if (side === 'BUY') {
      const key = f.trade_id ?? `${base}-${t}`;
      lots.push({
        id: `coinbase-fill-${key}`,
        asset: assetFor(base),
        quantity: size,
        remaining: size,
        costUsd: price * size + commission,
        acquiredAt: t,
        source: 'coinbase',
        externalId: `coinbase-fill:${key}`,
      });
    } else if (side === 'SELL') {
      const res = disposeLots(lots, base, size, price * size - commission, method, t, 'coinbase');
      lots = res.updatedLots;
      disposals.push(...res.disposals);
    }
  }

  // Reconcile the replayed remaining lots to the live balances.
  const byCurrency = new Map<string, TaxLot[]>();
  for (const lot of lots) {
    const arr = byCurrency.get(lot.asset.id) ?? [];
    arr.push(lot);
    byCurrency.set(lot.asset.id, arr);
  }

  const out: TaxLot[] = [];
  for (const [currency, balance] of balances) {
    if (balance <= EPS) continue;
    const owned = byCurrency.get(currency) ?? [];
    const replayed = owned.reduce((s, l) => s + l.remaining, 0);
    if (replayed <= EPS) {
      out.push(zeroCostLot(currency, balance, now));
    } else if (balance > replayed + EPS) {
      out.push(...owned, zeroCostLot(currency, balance - replayed, now));
    } else if (balance < replayed - EPS) {
      const scale = balance / replayed;
      for (const l of owned) out.push({ ...l, remaining: l.remaining * scale });
    } else {
      out.push(...owned);
    }
  }
  return { lots: out, disposals };
}

async function fetchAccounts(http: HttpClient, maxPages: number): Promise<CbAccount[]> {
  const out: CbAccount[] = [];
  let cursor = '';
  for (let i = 0; i < maxPages; i++) {
    const url = `${BASE}/accounts?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await http.getJson<CbAccountsPage>(url);
    if (!res.ok) return out; // degrade: keep whatever paged in (empty on first-page failure)
    out.push(...(res.data.accounts ?? []));
    if (!res.data.has_next || !res.data.cursor) break;
    cursor = res.data.cursor;
  }
  return out;
}

async function fetchFills(http: HttpClient, maxPages: number): Promise<CbFill[]> {
  const out: CbFill[] = [];
  let cursor = '';
  for (let i = 0; i < maxPages; i++) {
    const url = `${BASE}/orders/historical/fills?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await http.getJson<CbFillsPage>(url);
    if (!res.ok) break; // fills are best-effort (cost basis); balances still import
    out.push(...(res.data.fills ?? []));
    if (!res.data.cursor) break;
    cursor = res.data.cursor;
  }
  return out;
}

/** Fetch accounts + fills and replay them into `{ lots, disposals }`. Degrade-safe. */
export async function importCoinbaseLedger(opts: CoinbaseAccountOptions): Promise<CoinbaseLedger> {
  const { http, method = 'fifo', now = () => Date.now(), maxPages = 20 } = opts;
  const accounts = await fetchAccounts(http, maxPages);
  if (accounts.length === 0) return { lots: [], disposals: [] };
  const fills = await fetchFills(http, maxPages);

  const balances = new Map<string, number>();
  for (const a of accounts) {
    const currency = a.currency;
    if (!currency || currency === 'USD') continue; // skip fiat cash
    const balance = (Number(a.available_balance?.value) || 0) + (Number(a.hold?.value) || 0);
    if (balance > 0) balances.set(currency, balance);
  }
  return replayFills(fills, balances, method, now());
}

export function createCoinbaseAccountSource(opts: CoinbaseAccountOptions): AccountSource {
  return {
    name: 'coinbase',
    kind: 'coinbase',
    async syncLots(): Promise<TaxLot[]> {
      return (await importCoinbaseLedger(opts)).lots;
    },
  };
}
