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
import type { ExitPlan, ExitRung } from '../types/exit';
import type { Db } from '../storage';
import { createPaperTradeAdapter } from './paper';
import { marketStateFromSnapshot, PUMP_FUN_DECIMALS, type MarketState } from './fill';
import { evaluateExitPlan, type PositionMark } from '../decision';

/** What arms automatic exit-plan management on a paper session. */
export interface ExitPolicy {
  /** Laddered take-profit / trailing rungs, evaluated in order. */
  rungs: ExitRung[];
  /** Hard stop-loss as a %-move (negative, e.g. -60), or null for none. */
  hardStopLossSol: number | null;
  /** Max time to hold a position before cutting it, in ms; null disables the time stop. */
  maxHoldMs: number | null;
}

/**
 * Default exit ladder for paper memecoin positions — disciplined exits are where
 * most realized edge actually comes from (BUILD_PLAN A3; the research is blunt
 * that ladders + trailing + time stops beat a single target). It de-risks early
 * and lets winners run:
 *  - +50% → take 25% off (lock the cost basis fast);
 *  - 2.5× → a third of what's left;
 *  - 4×   → half of what's left;
 *  - 8×   → close the moon-bag;
 *  - a 35% fade from the peak exits the rest (memecoins whip — a tight trail clips
 *    too early), and a −55% move hard-stops the whole position;
 *  - a 24-hour max hold cuts stagnant bags (most pump.fun tokens that haven't run
 *    in a day are dead weight). Tune per strategy later.
 */
export const DEFAULT_PAPER_EXIT: ExitPolicy = {
  rungs: [
    { trigger: 'take_profit', threshold: 1.5, sellFraction: 0.25 },
    { trigger: 'take_profit', threshold: 2.5, sellFraction: 0.33 },
    { trigger: 'take_profit', threshold: 4, sellFraction: 0.5 },
    { trigger: 'take_profit', threshold: 8, sellFraction: 1 },
    { trigger: 'trailing_stop', threshold: 0.35, sellFraction: 1 },
  ],
  hardStopLossSol: -55,
  maxHoldMs: 24 * 60 * 60 * 1000,
};

export interface PaperSessionOptions {
  /** Initial portfolio — a fresh `createSimAccount` or a resumed `loadSimAccount`. */
  account: SimAccount;
  /** SOL committed per buy signal (the CAP when conviction sizing is on). */
  buySizeSol: number;
  /** Scale each buy by its conviction (signal confidence), capped at buySizeSol. */
  convictionSizing?: boolean;
  /** Smallest fraction of buySizeSol a conviction-sized buy commits (default 0.25). */
  minBuyFraction?: number;
  /** Fill model; defaults to the engine default. */
  fillModel?: FillModel;
  /** When set, the account is persisted after every change. */
  db?: Db;
  /** Mint decimals for market construction; defaults to pump.fun's 6. */
  decimals?: number;
  /** Arms automatic exit-plan management on `runExits`. Omit to disable. */
  exitPolicy?: ExitPolicy;
  now?: () => number;
  generateId?: () => string;
}

export interface PaperSession {
  /** Refresh the mint's market from the snapshot, then run the strategy on its signals. */
  handleScore(snapshot: TokenSnapshot, signals: Signal[]): Promise<Trade[]>;
  /** Mark all open positions to last-seen prices and append an equity point. */
  mark(t?: number): void;
  /**
   * Update a held mint's market from a fresh off-chain quote (spot price + SOL-
   * side liquidity), so {@link mark}/{@link runExits} act on CURRENT prices even
   * when the live feed never re-scores that mint. A delisted/rugged mint should
   * be passed `priceSol: 0` so the loss is reflected honestly rather than frozen
   * at entry. Uses the held position's decimals.
   */
  refreshPrice(mint: string, priceSol: number, liquiditySol: number): void;
  /**
   * Evaluate the armed exit policy against every open position's last-seen price
   * and execute the partial/full sells that fire (take-profit ladder, trailing
   * stop, hard stop). No-op when no exit policy is armed. Returns the exit trades.
   */
  runExits(t?: number): Promise<Trade[]>;
  /** The current virtual portfolio. */
  account(): SimAccount;
}

export function createPaperSession(opts: PaperSessionOptions): PaperSession {
  const decimals = opts.decimals ?? PUMP_FUN_DECIMALS;
  const now = opts.now ?? Date.now;
  const markets = new Map<string, MarketState>();
  const adapter = createPaperTradeAdapter({
    account: opts.account,
    getMarket: (mint) => markets.get(mint) ?? null,
    buySizeSol: opts.buySizeSol,
    ...(opts.convictionSizing !== undefined && { convictionSizing: opts.convictionSizing }),
    ...(opts.minBuyFraction !== undefined && { minBuyFraction: opts.minBuyFraction }),
    ...(opts.fillModel !== undefined && { fillModel: opts.fillModel }),
    ...(opts.db !== undefined && { db: opts.db }),
    ...(opts.now !== undefined && { now: opts.now }),
    ...(opts.generateId !== undefined && { generateId: opts.generateId }),
  });

  const exitPolicy = opts.exitPolicy;
  /** Per-mint exit bookkeeping the evaluator expects the caller to own. */
  const exitState = new Map<string, { peak: number; fired: Set<number>; openedAt: number }>();

  async function runExits(t = now()): Promise<Trade[]> {
    if (!exitPolicy) return [];
    const trades: Trade[] = [];
    // Snapshot the mints to evaluate; positions mutate as we sell.
    for (const mint of adapter.getAccount().positions.map((p) => p.mint)) {
      const market = markets.get(mint);
      // Unpriced, or no liquidity to sell into (a delisted/rugged mint) → can't
      // exit. The position stays a stuck bag; mark() still reflects its value.
      if (market === undefined || market.liquiditySol <= 0) continue;
      const price = market.spotPriceSol;
      const pos = adapter.getAccount().positions.find((p) => p.mint === mint);
      if (pos === undefined) continue;

      const st = exitState.get(mint) ?? { peak: price, fired: new Set<number>(), openedAt: t };
      if (price > st.peak) st.peak = price;
      exitState.set(mint, st);

      // Time stop: cut a position held past the max-hold window (stagnant bag).
      if (exitPolicy.maxHoldMs !== null && t - st.openedAt >= exitPolicy.maxHoldMs) {
        const held = adapter.getAccount().positions.find((p) => p.mint === mint);
        if (held !== undefined) {
          trades.push(
            await adapter.execute({
              side: 'sell',
              mint,
              amountSol: 0,
              tokenAmount: held.tokenAmount,
            }),
          );
          exitState.delete(mint);
        }
        continue;
      }

      const plan: ExitPlan = {
        mint,
        rungs: exitPolicy.rungs,
        hardStopLossPct: exitPolicy.hardStopLossSol,
        active: true,
        createdAt: t,
      };
      const mark: PositionMark = {
        avgEntrySol: pos.avgEntrySol,
        remainingFraction: 1,
        peakPriceSol: st.peak,
      };
      const ev = evaluateExitPlan(plan, mark, price, st.fired, t);

      // Execute each fired action against the CURRENT remaining tokens, in order.
      for (const action of ev.actions) {
        const held = adapter.getAccount().positions.find((p) => p.mint === mint);
        if (held === undefined) break;
        const heldRaw = BigInt(held.tokenAmount);
        const sellRaw =
          action.sellFraction >= 1
            ? heldRaw
            : BigInt(Math.floor(Number(heldRaw) * action.sellFraction));
        if (sellRaw <= 0n) continue;
        trades.push(
          await adapter.execute({
            side: 'sell',
            mint,
            amountSol: 0,
            tokenAmount: sellRaw.toString(),
          }),
        );
      }
      for (const r of ev.firedRungs) st.fired.add(r);
      if (ev.hardStopFired) exitState.delete(mint);
    }
    return trades;
  }

  return {
    handleScore(snapshot, signals) {
      const market = marketStateFromSnapshot(snapshot, decimals);
      if (market !== null) markets.set(snapshot.mint, market);
      return adapter.handleSignals(snapshot, signals);
    },
    mark(t) {
      adapter.markToMarket(t);
    },
    refreshPrice(mint, priceSol, liquiditySol) {
      const pos = adapter.getAccount().positions.find((p) => p.mint === mint);
      markets.set(mint, {
        spotPriceSol: priceSol,
        liquiditySol,
        decimals: pos?.decimals ?? decimals,
      });
    },
    runExits,
    account: () => adapter.getAccount(),
  };
}
