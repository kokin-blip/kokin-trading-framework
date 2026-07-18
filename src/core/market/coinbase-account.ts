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

import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { HttpClient } from '../http';
import type { AccountSource, AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types';
import { disposeLots } from '../portfolio';
import { COINBASE_API_HOST } from './coinbase-auth';

const nonNegativeDecimal = z
  .string()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/, 'must be a non-negative decimal string');
const positiveDecimal = nonNegativeDecimal.refine((value) => Number(value) > 0, {
  message: 'must be greater than zero',
});
const nonEmptyIdentifier = z.string().trim().min(1).max(256);
const coinbaseBalanceSchema = z.object({ value: nonNegativeDecimal }).passthrough();
const coinbaseAccountSchema = z
  .object({
    currency: z.string().trim().min(1).max(32),
    available_balance: coinbaseBalanceSchema,
    hold: coinbaseBalanceSchema.optional(),
  })
  .passthrough();
const coinbaseAccountsPageSchema = z
  .object({
    accounts: z.array(coinbaseAccountSchema).max(10_000),
    has_next: z.boolean().optional().default(false),
    cursor: z.string().min(1).max(4_096).optional(),
  })
  .passthrough()
  .superRefine((page, context) => {
    if (page.has_next && !page.cursor) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cursor'],
        message: 'is required when has_next is true',
      });
    }
  });
const coinbaseFillSchema = z
  .object({
    trade_id: nonEmptyIdentifier,
    product_id: z.string().regex(/^[A-Z0-9][A-Z0-9._-]*-[A-Z0-9][A-Z0-9._-]*$/i),
    price: positiveDecimal,
    size: positiveDecimal,
    commission: nonNegativeDecimal,
    side: z.enum(['BUY', 'SELL']),
    trade_time: z.string().refine((value) => Number.isFinite(Date.parse(value)), {
      message: 'must be a valid timestamp',
    }),
  })
  .passthrough();
const coinbaseFillsPageSchema = z
  .object({
    fills: z.array(coinbaseFillSchema).max(10_000),
    cursor: z.string().min(1).max(4_096).optional(),
  })
  .passthrough();

type CbAccount = z.infer<typeof coinbaseAccountSchema>;
type CbFill = z.infer<typeof coinbaseFillSchema>;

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
  reconciliation: CoinbaseReconciliationDiscrepancy[];
  completion: CoinbaseImportCompletion;
}

export interface CoinbaseImportCompletion {
  status: 'complete';
  accountPages: number;
  accountRows: number;
  fillPages: number;
  fillRows: number;
  datasetHash: string;
}

export interface CoinbaseReconciliationDiscrepancy {
  currency: string;
  kind: 'unexplained_balance' | 'unseen_outflow';
  quantity: number;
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
  const reconciliation: CoinbaseReconciliationDiscrepancy[] = [];
  for (const [currency, balance] of balances) {
    if (balance <= EPS) continue;
    const owned = byCurrency.get(currency) ?? [];
    const replayed = owned.reduce((s, l) => s + l.remaining, 0);
    if (replayed <= EPS) {
      out.push(zeroCostLot(currency, balance, now));
      reconciliation.push({ currency, kind: 'unexplained_balance', quantity: balance });
    } else if (balance > replayed + EPS) {
      out.push(...owned, zeroCostLot(currency, balance - replayed, now));
      reconciliation.push({
        currency,
        kind: 'unexplained_balance',
        quantity: balance - replayed,
      });
    } else if (balance < replayed - EPS) {
      const scale = balance / replayed;
      for (const l of owned) out.push({ ...l, remaining: l.remaining * scale });
      reconciliation.push({ currency, kind: 'unseen_outflow', quantity: replayed - balance });
    } else {
      out.push(...owned);
    }
  }
  return {
    lots: out,
    disposals,
    reconciliation,
    completion: {
      status: 'complete',
      accountPages: 0,
      accountRows: balances.size,
      fillPages: 0,
      fillRows: fills.length,
      datasetHash: hashImportDataset([], fills),
    },
  };
}

interface PaginatedRows<T> {
  rows: T[];
  pages: number;
}

function invalidProviderResponse(resource: 'accounts' | 'fills'): Error {
  return new Error(
    `Coinbase ${resource} response was invalid or incomplete. Existing portfolio data was left unchanged.`,
  );
}

function hashImportDataset(accounts: CbAccount[], fills: CbFill[]): string {
  const normalized = JSON.stringify({
    accounts: [...accounts].sort((a, b) => a.currency.localeCompare(b.currency)),
    fills: [...fills].sort(
      (a, b) =>
        Date.parse(a.trade_time) - Date.parse(b.trade_time) ||
        a.trade_id.localeCompare(b.trade_id),
    ),
  });
  return createHash('sha256').update(normalized).digest('hex');
}

async function fetchAccounts(
  http: HttpClient,
  maxPages: number,
): Promise<PaginatedRows<CbAccount>> {
  const out: CbAccount[] = [];
  let cursor = '';
  const seen = new Set<string>();
  let pages = 0;
  for (let i = 0; i < maxPages; i++) {
    const url = `${BASE}/accounts?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await http.getJson<unknown>(url);
    if (!res.ok) {
      throw new Error(
        res.reason === 'timeout'
          ? 'Coinbase accounts request timed out.'
          : res.status === 0
            ? 'Could not reach Coinbase while importing accounts.'
            : `Coinbase accounts request failed (HTTP ${res.status}).`,
      );
    }
    const parsed = coinbaseAccountsPageSchema.safeParse(res.data);
    if (!parsed.success) throw invalidProviderResponse('accounts');
    pages += 1;
    out.push(...parsed.data.accounts);
    if (!parsed.data.has_next) break;
    const nextCursor = parsed.data.cursor;
    if (!nextCursor) throw invalidProviderResponse('accounts');
    if (seen.has(nextCursor)) throw new Error('Coinbase accounts pagination repeated a cursor.');
    seen.add(nextCursor);
    cursor = nextCursor;
    if (i === maxPages - 1) {
      throw new Error('Coinbase accounts pagination exceeded the safety limit.');
    }
  }
  return { rows: out, pages };
}

async function fetchFills(
  http: HttpClient,
  maxPages: number,
): Promise<PaginatedRows<CbFill>> {
  const out: CbFill[] = [];
  let cursor = '';
  const seen = new Set<string>();
  let pages = 0;
  for (let i = 0; i < maxPages; i++) {
    const url = `${BASE}/orders/historical/fills?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await http.getJson<unknown>(url);
    if (!res.ok) {
      throw new Error(
        res.reason === 'timeout'
          ? 'Coinbase fills request timed out.'
          : res.status === 0
            ? 'Could not reach Coinbase while importing fills.'
            : `Coinbase fills request failed (HTTP ${res.status}).`,
      );
    }
    const parsed = coinbaseFillsPageSchema.safeParse(res.data);
    if (!parsed.success) throw invalidProviderResponse('fills');
    pages += 1;
    out.push(...parsed.data.fills);
    if (!parsed.data.cursor) break;
    if (seen.has(parsed.data.cursor)) throw new Error('Coinbase fills pagination repeated a cursor.');
    seen.add(parsed.data.cursor);
    cursor = parsed.data.cursor;
    if (i === maxPages - 1) {
      throw new Error('Coinbase fills pagination exceeded the safety limit.');
    }
  }
  return { rows: out, pages };
}

/** Fetch accounts + fills and replay them into `{ lots, disposals }`. Degrade-safe. */
export async function importCoinbaseLedger(opts: CoinbaseAccountOptions): Promise<CoinbaseLedger> {
  const { http, method = 'fifo', now = () => Date.now(), maxPages = 1_000 } = opts;
  const accountsPage = await fetchAccounts(http, maxPages);
  const accounts = accountsPage.rows;
  if (accounts.length === 0) {
    return {
      lots: [],
      disposals: [],
      reconciliation: [],
      completion: {
        status: 'complete',
        accountPages: accountsPage.pages,
        accountRows: 0,
        fillPages: 0,
        fillRows: 0,
        datasetHash: hashImportDataset([], []),
      },
    };
  }
  const fillsPage = await fetchFills(http, maxPages);
  const fills = fillsPage.rows;

  const balances = new Map<string, number>();
  for (const a of accounts) {
    const currency = a.currency;
    if (currency === 'USD') continue; // skip fiat cash
    const balance = Number(a.available_balance.value) + Number(a.hold?.value ?? '0');
    if (balance > 0) balances.set(currency, balance);
  }
  const ledger = replayFills(fills, balances, method, now());
  return {
    ...ledger,
    completion: {
      status: 'complete',
      accountPages: accountsPage.pages,
      accountRows: accounts.length,
      fillPages: fillsPage.pages,
      fillRows: fills.length,
      datasetHash: hashImportDataset(accounts, fills),
    },
  };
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
