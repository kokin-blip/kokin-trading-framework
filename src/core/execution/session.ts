/**
 * Live paper-trading session — "how much would I have won?" (backlog feature).
 *
 * Thin controller that runs the {@link createPaperTradeAdapter} engine (5.4)
 * against the live scoring pipeline: it keeps a fresh per-mint market from each
 * scored snapshot, runs the strategy on that token's signals, and marks the book
 * to those prices on demand. The result is a {@link SimAccount} that accumulates
 * the P&L the strategy *would* have made on real markets — with no funds at risk.
 *
 * This is intentionally guard-free (5.6) and unprotected (5.7): a paper session
 * is meant to run unattended and show the strategy's raw behaviour. Those layers
 * wrap the LIVE path.
 */

import type { TokenSnapshot } from '../types/token';
import type { Signal } from '../types/signal';
import type { Trade } from '../types/trade';
import type { SimAccount, FillModel } from '../types/simulation';
import type { Db } from '../storage';
import { createPaperTradeAdapter } from './paper';
import { marketStateFromSnapshot, PUMP_FUN_DECIMALS, type MarketState } from './fill';

export interface PaperSessionOptions {
  /** Initial portfolio — a fresh `createSimAccount` or a resumed `loadSimAccount`. */
  account: SimAccount;
  /** SOL committed per buy signal. */
  buySizeSol: number;
  /** Fill model; defaults to the engine default. */
  fillModel?: FillModel;
  /** When set, the account is persisted after every change. */
  db?: Db;
  /** Mint decimals for market construction; defaults to pump.fun's 6. */
  decimals?: number;
  now?: () => number;
  generateId?: () => string;
}

export interface PaperSession {
  /** Refresh the mint's market from the snapshot, then run the strategy on its signals. */
  handleScore(snapshot: TokenSnapshot, signals: Signal[]): Promise<Trade[]>;
  /** Mark all open positions to last-seen prices and append an equity point. */
  mark(t?: number): void;
  /** The current virtual portfolio. */
  account(): SimAccount;
}

export function createPaperSession(opts: PaperSessionOptions): PaperSession {
  const decimals = opts.decimals ?? PUMP_FUN_DECIMALS;
  const markets = new Map<string, MarketState>();
  const adapter = createPaperTradeAdapter({
    account: opts.account,
    getMarket: (mint) => markets.get(mint) ?? null,
    buySizeSol: opts.buySizeSol,
    ...(opts.fillModel !== undefined && { fillModel: opts.fillModel }),
    ...(opts.db !== undefined && { db: opts.db }),
    ...(opts.now !== undefined && { now: opts.now }),
    ...(opts.generateId !== undefined && { generateId: opts.generateId }),
  });

  return {
    handleScore(snapshot, signals) {
      const market = marketStateFromSnapshot(snapshot, decimals);
      if (market !== null) markets.set(snapshot.mint, market);
      return adapter.handleSignals(snapshot, signals);
    },
    mark(t) {
      adapter.markToMarket(t);
    },
    account: () => adapter.getAccount(),
  };
}
