/**
 * Backtest replay (BUILD_PLAN 5.5).
 *
 * Feed recorded data through the EXACT SAME engine as live paper-trading (5.4):
 * a {@link createPaperTradeAdapter} stepped over an ordered list of historical
 * {@link BacktestTick}s instead of a live feed. Same decision signals, same
 * {@link computeFill} model, same {@link SimAccount} accounting — only the data
 * source differs. The result is therefore directly comparable to a forward
 * paper-trading run, which is the whole point: prove an edge over a past window.
 *
 * The replay is **deterministic** — trade ids and timestamps come from the ticks,
 * not the wall clock — so the same input always yields the same `SimAccount`.
 *
 * ## On "same decision logic"
 * Each tick carries the {@link Signal}s to act on. {@link loadBacktestTicks}
 * supplies the signals that were *recorded live* by the decision engine
 * (`evaluate()`), because the full historical inputs that engine needs
 * (time-series deployer history, sentiment) are not stored — only the resulting
 * signals are. Replaying recorded signals is the faithful, lossless option.
 */

import type { TokenSnapshot } from '../types/token';
import type { Signal } from '../types/signal';
import type { SimAccount, FillModel } from '../types/simulation';
import type { Db } from '../storage';
import { createSimAccount } from '../simulation';
import { getTokenSnapshot, getTokenHistory, getSignalsForMint, saveSimAccount } from '../storage';
import { createPaperTradeAdapter, type MarketResolver } from './paper';
import { marketStateFromSnapshot, PUMP_FUN_DECIMALS, type MarketState } from './fill';

/** One step of recorded history: the market + snapshot + signals at time `t`. */
export interface BacktestTick {
  /** Timestamp of this observation, unix ms. */
  t: number;
  /** The token snapshot as observed at `t`. */
  snapshot: TokenSnapshot;
  /** Signals to act on at this step (recorded live by the decision engine). */
  signals: Signal[];
  /** Market state to fill against at this step. */
  market: MarketState;
}

export interface BacktestOptions {
  /** Starting virtual SOL balance. */
  startingBalanceSol: number;
  /** SOL committed per buy signal. */
  buySizeSol: number;
  /** Fill model; defaults to the engine default. */
  fillModel?: FillModel;
  /** Id for the resulting account. */
  accountId?: string;
  /** When set, the final account is persisted once (not per tick). */
  persistTo?: Db;
}

/**
 * Replay ordered ticks through the paper-trading engine and return the resulting
 * `SimAccount` (mode `backtest`). Ticks should be sorted oldest-first; positions
 * are marked to the last-seen market for their mint after every tick, so the
 * equity curve is populated across the whole window.
 */
export async function runBacktest(ticks: BacktestTick[], opts: BacktestOptions): Promise<SimAccount> {
  const markets = new Map<string, MarketState>();
  let nowMs = 0;
  let seq = 0;

  const getMarket: MarketResolver = (mint) => markets.get(mint) ?? null;
  const adapter = createPaperTradeAdapter({
    account: createSimAccount({
      id: opts.accountId ?? 'backtest',
      mode: 'backtest',
      startingBalanceSol: opts.startingBalanceSol,
    }),
    getMarket,
    buySizeSol: opts.buySizeSol,
    ...(opts.fillModel !== undefined && { fillModel: opts.fillModel }),
    now: () => nowMs,
    generateId: () => `bt-${++seq}`,
  });

  for (const tick of ticks) {
    nowMs = tick.t;
    markets.set(tick.snapshot.mint, tick.market);
    await adapter.handleSignals(tick.snapshot, tick.signals);
    adapter.markToMarket(tick.t);
  }

  const account = adapter.getAccount();
  if (opts.persistTo !== undefined) saveSimAccount(account, opts.persistTo);
  return account;
}

/**
 * Build the backtest ticks for one mint from its recorded `token_history` price
 * series, latest static snapshot fields, and recorded signals. Each priced
 * history point becomes a tick; a signal is attached to the first history point
 * at or after the signal's time (i.e. it is acted on at the next observed price).
 * Returns an empty array when the mint has no stored snapshot or priced history.
 */
export function loadBacktestTicks(mint: string, db: Db, historyLimit = 100_000): BacktestTick[] {
  const base = getTokenSnapshot(mint, db);
  if (base === null) return [];

  const history = getTokenHistory(mint, db, historyLimit); // oldest-first
  const signals = getSignalsForMint(mint, db, historyLimit).slice().reverse(); // oldest-first

  const ticks: BacktestTick[] = [];
  let si = 0;
  for (const h of history) {
    if (h.priceSol === null || h.liquiditySol === null) continue;
    const snapshot: TokenSnapshot = {
      ...base,
      observedAt: h.observedAt,
      priceSol: h.priceSol,
      liquiditySol: h.liquiditySol,
      ...(h.marketCapSol !== null && { marketCapSol: h.marketCapSol }),
    };
    const market = marketStateFromSnapshot(snapshot, PUMP_FUN_DECIMALS);
    if (market === null) continue;

    const tickSignals: Signal[] = [];
    while (si < signals.length && (signals[si] as Signal).createdAt <= h.observedAt) {
      tickSignals.push(signals[si] as Signal);
      si++;
    }
    ticks.push({ t: h.observedAt, snapshot, signals: tickSignals, market });
  }

  // Any signals recorded after the final observation act on the last tick.
  if (si < signals.length && ticks.length > 0) {
    (ticks[ticks.length - 1] as BacktestTick).signals.push(...signals.slice(si));
  }
  return ticks;
}
