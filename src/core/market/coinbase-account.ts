/**
 * Coinbase AccountSource — pulls the user's real balances (and fills, for a
 * cost-basis estimate) from the authed Advanced Trade REST API and projects them
 * into the lot ledger as {@link TaxLot}s. Same seam as {@link createManualAccountSource};
 * the shell injects an authed HttpClient (see {@link createCoinbaseSignedFetch}).
 *
 * v1 scope: ONE lot per held currency — quantity from the balance (source of
 * truth), cost basis estimated from average buy-fill price (best-effort, 0 when
 * no buy fills are visible). True per-lot replay + sells→disposals is a follow-up.
 * Degrade-safe: a failed balances call imports nothing (never wipes existing).
 */

import type { HttpClient } from '../http';
import type { AccountSource, AssetRef, TaxLot } from '../types';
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
  now?: () => number;
  /** Safety cap on pagination loops. */
  maxPages?: number;
}

export function createCoinbaseAccountSource(opts: CoinbaseAccountOptions): AccountSource {
  const { http, now = () => Date.now(), maxPages = 20 } = opts;

  async function fetchAccounts(): Promise<CbAccount[]> {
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

  async function fetchFills(): Promise<CbFill[]> {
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

  return {
    name: 'coinbase',
    kind: 'coinbase',
    async syncLots(): Promise<TaxLot[]> {
      const accounts = await fetchAccounts();
      if (accounts.length === 0) return [];
      const fills = await fetchFills();

      // Aggregate BUY fills per base currency → average cost + earliest acquisition.
      const buys = new Map<string, { spent: number; qty: number; earliest: number }>();
      for (const f of fills) {
        if ((f.side ?? '').toUpperCase() !== 'BUY') continue;
        const base = (f.product_id ?? '').split('-')[0];
        if (!base) continue;
        const price = Number(f.price);
        const size = Number(f.size);
        const commission = Number(f.commission) || 0;
        if (!Number.isFinite(price) || !Number.isFinite(size) || size <= 0) continue;
        const t = f.trade_time ? Date.parse(f.trade_time) : NaN;
        const e = buys.get(base) ?? { spent: 0, qty: 0, earliest: Number.isFinite(t) ? t : now() };
        e.spent += price * size + commission;
        e.qty += size;
        if (Number.isFinite(t) && t < e.earliest) e.earliest = t;
        buys.set(base, e);
      }

      const lots: TaxLot[] = [];
      for (const a of accounts) {
        const currency = a.currency;
        if (!currency || currency === 'USD') continue; // skip fiat cash
        const balance = (Number(a.available_balance?.value) || 0) + (Number(a.hold?.value) || 0);
        if (!(balance > 0)) continue;
        const b = buys.get(currency);
        const avgCost = b && b.qty > 0 ? b.spent / b.qty : 0;
        const asset: AssetRef = {
          id: currency,
          symbol: currency,
          name: currency,
          coinbaseProductId: `${currency}-USD`,
          coingeckoId: null,
        };
        lots.push({
          id: `coinbase-${currency}`,
          asset,
          quantity: balance,
          remaining: balance,
          costUsd: avgCost * balance,
          acquiredAt: b ? b.earliest : now(),
          source: 'coinbase',
          externalId: `coinbase:${currency}`,
        });
      }
      return lots;
    },
  };
}
