/**
 * `SimAccount` — the virtual portfolio for paper trading / backtests (BUILD_PLAN 5.3).
 *
 * A pure, immutable accounting engine: every operation returns a NEW
 * {@link SimAccount}, mirroring the rest of `core`. It records realistic
 * {@link FillResult}s (from the 5.2 fill model) into balances, positions, a
 * realized/unrealized P&L split, a full trade log, and an equity curve.
 *
 * ## Fund invariant (asserted after every fill — design notes §2)
 * With no margin (spot SOL buys, full payment) the books must always satisfy:
 *
 *     startingBalanceSol === cashSol + Σ(position cost basis) − realizedPnlSol
 *
 * where a position's cost basis is `avgEntrySol × wholeTokens` (fees excluded —
 * fees are booked as an immediate realized loss). {@link simInvariantDrift}
 * measures any drift; {@link applyFill} throws if it exceeds {@link EPSILON},
 * because drift means an accounting bug, not bad external data.
 *
 * ## Position netting (design notes §3)
 *  - new buy → open a position at the fill price;
 *  - add to a long → weighted-average entry, accumulate basis;
 *  - partial sell → realized P&L on the sold fraction, basis reduces, entry unchanged;
 *  - full sell → close the position.
 * Memecoins are long-only in practice, so shorts/reversals are not modeled; an
 * oversell is clamped to the held size (and the fill's economics scaled to match).
 */

import type { Trade } from '../types/trade';
import type {
  SimAccount,
  SimMode,
  EquityPoint,
  SimSummary,
  ClosedTrade,
} from '../types/simulation';
import type { FillResult } from '../execution/fill';
import { computeStrategyMetrics } from './metrics';

export { computeStrategyMetrics, type StrategyMetrics } from './metrics';

/** Absolute SOL tolerance for the fund invariant (float accumulation slack). */
export const EPSILON = 1e-6;

function toWhole(raw: string, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

function toRaw(whole: number, decimals: number): string {
  return BigInt(Math.round(whole * 10 ** decimals)).toString();
}

/** Open an empty virtual portfolio funded with `startingBalanceSol`. */
export function createSimAccount(opts: {
  id: string;
  mode: SimMode;
  startingBalanceSol: number;
}): SimAccount {
  return {
    id: opts.id,
    mode: opts.mode,
    startingBalanceSol: opts.startingBalanceSol,
    cashSol: opts.startingBalanceSol,
    positions: [],
    realizedPnlSol: 0,
    unrealizedPnlSol: 0,
    trades: [],
    equityCurve: [],
  };
}

/** Total cost basis held across all positions, in SOL. */
export function costBasisSol(account: SimAccount): number {
  return account.positions.reduce(
    (sum, p) => sum + p.avgEntrySol * toWhole(p.tokenAmount, p.decimals),
    0,
  );
}

/**
 * Drift in the fund invariant — should be ~0. Positive/negative means cash,
 * basis, and realized P&L no longer reconcile against the starting balance.
 */
export function simInvariantDrift(account: SimAccount): number {
  return (
    account.startingBalanceSol - (account.cashSol + costBasisSol(account) - account.realizedPnlSol)
  );
}

/** Total account equity = starting balance + realized + unrealized P&L, in SOL. */
export function equitySol(account: SimAccount): number {
  return account.startingBalanceSol + account.realizedPnlSol + account.unrealizedPnlSol;
}

/**
 * Apply one fill to the account, returning the updated account. The `trade`
 * record is always appended to the log (even when failed) so the trail is
 * complete; balances/positions move only on a `filled` / `partial` fill.
 * `decimals` is the traded mint's decimals (from the fill's `MarketState`).
 *
 * @throws if the resulting books violate the fund invariant beyond {@link EPSILON}.
 */
export function applyFill(
  account: SimAccount,
  fill: FillResult,
  trade: Trade,
  decimals: number,
): SimAccount {
  const trades = [...account.trades, trade];
  if (fill.status === 'failed') {
    return { ...account, trades };
  }

  const mint = trade.mint;
  const positions = account.positions.map((p) => ({ ...p }));
  const existing = positions.find((p) => p.mint === mint);

  let cashSol = account.cashSol;
  let realizedPnlSol = account.realizedPnlSol;

  if (fill.side === 'buy') {
    const boughtWhole = toWhole(fill.tokenAmount, decimals);
    cashSol += fill.cashFlowSol; // negative: notional + fees leave the wallet
    realizedPnlSol -= fill.feeSol; // fees are an immediate realized loss
    if (existing) {
      const heldWhole = toWhole(existing.tokenAmount, existing.decimals);
      const newWhole = heldWhole + boughtWhole;
      existing.avgEntrySol =
        newWhole > 0
          ? (heldWhole * existing.avgEntrySol + boughtWhole * fill.avgPriceSol) / newWhole
          : fill.avgPriceSol;
      existing.tokenAmount = toRaw(newWhole, existing.decimals);
    } else {
      positions.push({
        mint,
        tokenAmount: fill.tokenAmount,
        avgEntrySol: fill.avgPriceSol,
        decimals,
      });
    }
  } else {
    // sell
    if (existing) {
      const heldWhole = toWhole(existing.tokenAmount, existing.decimals);
      let soldWhole = toWhole(fill.tokenAmount, decimals);
      // Long-only: never sell more than held. Scale the fill's economics down.
      const scale = soldWhole > heldWhole && soldWhole > 0 ? heldWhole / soldWhole : 1;
      soldWhole = Math.min(soldWhole, heldWhole);
      const proceeds = fill.notionalSol * scale;
      const fee = fill.feeSol * scale;
      cashSol += proceeds - fee;
      realizedPnlSol += (fill.avgPriceSol - existing.avgEntrySol) * soldWhole - fee;
      const remainingWhole = heldWhole - soldWhole;
      if (remainingWhole <= 0) {
        positions.splice(positions.indexOf(existing), 1);
      } else {
        existing.tokenAmount = toRaw(remainingWhole, existing.decimals);
      }
    }
    // Selling a mint we don't hold is a no-op on balances (nothing to realize).
  }

  const next: SimAccount = { ...account, cashSol, realizedPnlSol, positions, trades };
  const drift = simInvariantDrift(next);
  if (Math.abs(drift) > EPSILON) {
    throw new Error(
      `SimAccount fund invariant violated by ${drift} SOL after ${fill.side} on ${mint}`,
    );
  }
  return next;
}

/**
 * Recompute unrealized P&L by marking every position to `marks` (mint → current
 * SOL price). Positions with no mark contribute 0 (treated as held at entry).
 */
export function markToMarket(account: SimAccount, marks: Record<string, number>): SimAccount {
  const unrealizedPnlSol = account.positions.reduce((sum, p) => {
    const mark = marks[p.mint];
    if (mark === undefined) return sum;
    return sum + (mark - p.avgEntrySol) * toWhole(p.tokenAmount, p.decimals);
  }, 0);
  return { ...account, unrealizedPnlSol };
}

/** Append an equity-curve point for the current equity at time `t` (unix ms). */
export function appendEquityPoint(account: SimAccount, t: number): SimAccount {
  const point: EquityPoint = { t, equitySol: equitySol(account) };
  return { ...account, equityCurve: [...account.equityCurve, point] };
}

/**
 * Project a {@link SimAccount} into the compact {@link SimSummary} the UI shows.
 * Pure and derived — counts only `filled` trades (a `failed` order moved no
 * money) and returns the most recent `recentLimit` of them newest-first.
 */
export function summarizeSimAccount(
  account: SimAccount,
  now = Date.now(),
  recentLimit = 6,
): SimSummary {
  const filled = account.trades.filter((t) => t.status === 'filled');
  const totalPnlSol = account.realizedPnlSol + account.unrealizedPnlSol;
  const pnlPct =
    account.startingBalanceSol > 0 ? (totalPnlSol / account.startingBalanceSol) * 100 : 0;
  const recentTrades = [...filled].reverse().slice(0, recentLimit);
  const metrics = computeStrategyMetrics(account.equityCurve, closedTrades(account), pnlPct);
  return {
    id: account.id,
    mode: account.mode,
    startingBalanceSol: account.startingBalanceSol,
    cashSol: account.cashSol,
    equitySol: equitySol(account),
    realizedPnlSol: account.realizedPnlSol,
    unrealizedPnlSol: account.unrealizedPnlSol,
    totalPnlSol,
    pnlPct,
    openPositions: account.positions.length,
    filledTrades: filled.length,
    buyCount: filled.filter((t) => t.side === 'buy').length,
    sellCount: filled.filter((t) => t.side === 'sell').length,
    lastTradeAt:
      account.trades.length > 0
        ? (account.trades[account.trades.length - 1]?.createdAt ?? null)
        : null,
    recentTrades,
    metrics,
    updatedAt: now,
  };
}

/**
 * Reconstruct {@link ClosedTrade} rows from an account's trade log: replay filled
 * buys/sells through average-cost netting and emit one row per sell (whole or
 * partial close) with its economically-complete realized P&L. Decimals-free —
 * cost is apportioned by the raw-token fraction sold, so the token decimals
 * cancel out. The unit of analysis for "is the strategy actually profitable".
 */
export function closedTrades(account: SimAccount): ClosedTrade[] {
  const open = new Map<
    string,
    { tokens: number; cost: number; buyFees: number; openedAt: number }
  >();
  const rows: ClosedTrade[] = [];

  for (const t of account.trades) {
    if (t.status !== 'filled') continue;
    const raw = Number(t.tokenAmount);

    if (t.side === 'buy') {
      const p = open.get(t.mint) ?? { tokens: 0, cost: 0, buyFees: 0, openedAt: t.createdAt };
      p.tokens += raw;
      p.cost += t.amountSol; // buy amountSol = notional (entry cost basis, fee excluded)
      p.buyFees += t.feeSol;
      open.set(t.mint, p);
      continue;
    }

    // sell
    const p = open.get(t.mint);
    if (!p || p.tokens <= 0 || raw <= 0) continue; // a sell with no recorded basis
    const frac = Math.min(1, raw / p.tokens);
    const costSol = p.cost * frac;
    const entryFee = p.buyFees * frac;
    const feeSol = t.feeSol + entryFee;
    const proceedsSol = t.amountSol; // sell amountSol = gross proceeds (notional)
    const realizedPnlSol = proceedsSol - costSol - feeSol;
    rows.push({
      accountId: account.id,
      mint: t.mint,
      openedAt: p.openedAt,
      closedAt: t.createdAt,
      holdMs: t.createdAt - p.openedAt,
      costSol,
      proceedsSol,
      feeSol,
      realizedPnlSol,
      pnlPct: costSol > 0 ? (realizedPnlSol / costSol) * 100 : 0,
      fullClose: frac >= 1,
    });
    p.tokens -= raw;
    p.cost -= costSol;
    p.buyFees -= entryFee;
    if (p.tokens <= 1e-9) open.delete(t.mint);
  }

  return rows;
}
