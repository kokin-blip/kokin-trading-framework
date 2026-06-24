/**
 * `PaperTradeAdapter` — live forward paper-trading (BUILD_PLAN 5.4).
 *
 * The full strategy running against real-time data with no money down: it is a
 * {@link TradeAdapter} (so the 5.1 seam is honoured — strategy code never knows
 * it's paper) that fills every order through the 5.2 {@link computeFill} model
 * and books it into a 5.3 {@link SimAccount}. It also drives itself from the
 * decision layer's {@link Signal}s — opening a paper position on a buy signal,
 * closing it on an avoid/sell signal — and marks open positions to live prices.
 *
 * **No real funds are ever touched.** Live execution (5.8) is a different adapter
 * behind explicit opt-in; this one only ever moves virtual SOL.
 *
 * Market data is supplied by a {@link MarketResolver} the caller keeps fresh from
 * the live feed (e.g. the latest {@link TokenSnapshot} per mint via
 * {@link marketStateFromSnapshot}). Persistence is optional: when a `db` is given
 * the {@link SimAccount} is saved after every state change.
 */

import { randomUUID } from 'node:crypto';
import type { OrderRequest, Trade, TradeSide } from '../types/trade';
import type { TokenSnapshot } from '../types/token';
import type { Signal } from '../types/signal';
import type { SimAccount, FillModel } from '../types/simulation';
import type { Db } from '../storage';
import type { TradeAdapter } from './index';
import {
  computeFill,
  DEFAULT_FILL_MODEL,
  PUMP_FUN_DECIMALS,
  type FillResult,
  type MarketState,
} from './fill';
import { applyFill, markToMarket as markPositions, appendEquityPoint } from '../simulation';
import { hasAvoidSignal } from '../decision';
import { saveSimAccount } from '../storage';

/** Resolves the current market for a mint, or `null` if it is unpriced right now. */
export type MarketResolver = (mint: string) => MarketState | null;

/** A {@link TradeAdapter} that paper-trades into a {@link SimAccount}. */
export interface PaperTradeAdapter extends TradeAdapter {
  /** Current virtual-portfolio state. */
  getAccount(): SimAccount;
  /**
   * Decide and execute paper trades from one scored token's signals: open on a
   * buy signal when flat, close on an avoid/sell signal when held. Returns the
   * trades it executed (usually 0 or 1).
   */
  handleSignals(snapshot: TokenSnapshot, signals: Signal[]): Promise<Trade[]>;
  /** Mark open positions to current market prices and append an equity point. */
  markToMarket(t?: number): void;
}

export interface PaperTradeAdapterOptions {
  /** Initial portfolio — `createSimAccount(...)` or a `loadSimAccount(...)` result. */
  account: SimAccount;
  /** Current market state per mint; kept fresh by the caller from the live feed. */
  getMarket: MarketResolver;
  /** SOL committed per buy signal — the CAP (max) when conviction sizing is on. */
  buySizeSol: number;
  /**
   * When true, scale each buy by the buy signal's conviction (its `confidence`,
   * 0–1): `size = floor + conviction × (buySizeSol − floor)`, where `floor =
   * buySizeSol × minBuyFraction`. Never exceeds {@link buySizeSol}. Off ⇒ every
   * buy commits the full {@link buySizeSol} (the original behaviour).
   */
  convictionSizing?: boolean;
  /** Smallest fraction of {@link buySizeSol} a conviction-sized buy can commit (default 0.25). */
  minBuyFraction?: number;
  /** Fill model; defaults to {@link DEFAULT_FILL_MODEL}. */
  fillModel?: FillModel;
  /** When set, the account is persisted after every state change. */
  db?: Db;
  /** Injectable clock (unix ms); defaults to `Date.now`. */
  now?: () => number;
  /** Injectable id generator; defaults to `randomUUID`. */
  generateId?: () => string;
}

/** Clamp to [0, 1]. */
function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function failedFill(side: TradeSide, reason: string): FillResult {
  return {
    status: 'failed',
    side,
    tokenAmount: '0',
    notionalSol: 0,
    avgPriceSol: 0,
    priceImpactPct: 0,
    feeSol: 0,
    cashFlowSol: 0,
    reason,
  };
}

function tradeFromFill(
  fill: FillResult,
  order: OrderRequest,
  id: string,
  createdAt: number,
): Trade {
  const trade: Trade = {
    id,
    mode: 'paper',
    side: order.side,
    mint: order.mint,
    // A buy commits its budget; a sell's "amount" is the SOL it realized.
    amountSol: order.side === 'buy' ? order.amountSol : fill.notionalSol,
    tokenAmount: fill.tokenAmount,
    feeSol: fill.feeSol,
    status: fill.status === 'failed' ? 'failed' : 'filled',
    createdAt,
  };
  return order.signalId !== undefined ? { ...trade, signalId: order.signalId } : trade;
}

export function createPaperTradeAdapter(opts: PaperTradeAdapterOptions): PaperTradeAdapter {
  const { getMarket, db, buySizeSol } = opts;
  const fillModel = opts.fillModel ?? DEFAULT_FILL_MODEL;
  const now = opts.now ?? Date.now;
  const generateId = opts.generateId ?? randomUUID;
  const convictionSizing = opts.convictionSizing ?? false;
  const minBuyFraction = clamp01(opts.minBuyFraction ?? 0.25);

  /** SOL to commit for a buy of the given conviction (0–1). */
  function sizeForBuy(conviction: number): number {
    if (!convictionSizing) return buySizeSol;
    const floor = buySizeSol * minBuyFraction;
    return floor + clamp01(conviction) * (buySizeSol - floor);
  }

  let account = opts.account;

  function persist(): void {
    if (db !== undefined) saveSimAccount(account, db, now());
  }

  function execute(order: OrderRequest): Promise<Trade> {
    const createdAt = now();
    const market = getMarket(order.mint);
    const fill =
      market !== null
        ? computeFill(order, market, fillModel)
        : failedFill(order.side, 'no live market data');
    const trade = tradeFromFill(fill, order, generateId(), createdAt);
    account = applyFill(account, fill, trade, market?.decimals ?? PUMP_FUN_DECIMALS);
    persist();
    return Promise.resolve(trade);
  }

  async function handleSignals(snapshot: TokenSnapshot, signals: Signal[]): Promise<Trade[]> {
    const mint = snapshot.mint;
    const held = account.positions.find((p) => p.mint === mint);
    const avoid = hasAvoidSignal(signals);
    const wantsSell = signals.some((s) => s.type === 'sell');
    const wantsBuy = signals.some((s) => s.type === 'buy');

    // Close a held position on an avoid or explicit sell signal.
    if (held !== undefined && (avoid || wantsSell)) {
      return [await execute({ side: 'sell', mint, amountSol: 0, tokenAmount: held.tokenAmount })];
    }
    // Open a position on a buy signal only when flat and not warned off. Size by
    // the buy signal's conviction (its confidence) when conviction sizing is armed.
    if (held === undefined && wantsBuy && !avoid) {
      const buy = signals.find((s) => s.type === 'buy');
      const amountSol = sizeForBuy(buy?.confidence ?? 1);
      return [await execute({ side: 'buy', mint, amountSol })];
    }
    return [];
  }

  function markToMarket(t = now()): void {
    const marks: Record<string, number> = {};
    for (const p of account.positions) {
      const market = getMarket(p.mint);
      if (market !== null) marks[p.mint] = market.spotPriceSol;
    }
    account = appendEquityPoint(markPositions(account, marks), t);
    persist();
  }

  return { mode: 'paper', execute, handleSignals, markToMarket, getAccount: () => account };
}
