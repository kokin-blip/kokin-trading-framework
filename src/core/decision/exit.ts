/**
 * Exit-plan evaluation (BUILD_PLAN 4.4).
 *
 * Given an {@link ExitPlan} the user attached to a position they HOLD, plus the
 * position's entry/peak context and the current price, decide which exit rungs
 * fire right now and produce the corresponding sell {@link Signal}s. Pure: no
 * I/O, no mutation — a function of its inputs only, like the rest of the
 * decision layer.
 *
 * This is position risk-management for coins the user owns; it is NOT a tool for
 * timing a dump on a self-launched coin's buyers (CLAUDE.md §5/§7).
 *
 * ## Threshold conventions (single source of truth for {@link ExitRung.threshold})
 * The `threshold` field is interpreted per trigger:
 *  - `take_profit` — entry **multiple**: fires when `price >= avgEntry * threshold`
 *     (e.g. `2` = 2×, `1.5` = +50%).
 *  - `stop_loss` — entry **multiple** below 1: fires when `price <= avgEntry * threshold`
 *     (e.g. `0.5` = −50%).
 *  - `trailing_stop` — **drawdown fraction from peak** (0–1): fires when
 *     `price <= peak * (1 - threshold)` (e.g. `0.2` = 20% off the high).
 *  - `time` — absolute **unix-ms**: fires when `now >= threshold`.
 *  - `manual` — never fires automatically.
 *
 * {@link ExitPlan.hardStopLossPct} is a **%-move** (negative, e.g. `-60`): when the
 * price is at/below that move from entry, the whole remaining position exits and
 * no rungs are evaluated.
 */

import type { Signal } from '../types/signal';
import type { ExitPlan, ExitRung } from '../types/exit';

/** Position context an exit plan is evaluated against. */
export interface PositionMark {
  /** Average entry price in SOL (from the held position). */
  avgEntrySol: number;
  /** Fraction of the original position still held: 1 = full, 0 = closed. */
  remainingFraction: number;
  /** Highest price (SOL) seen since entry — drives trailing stops. */
  peakPriceSol: number;
}

/** One sell action an exit plan wants to take now. */
export interface ExitAction {
  /** The sell signal to surface / persist. */
  signal: Signal;
  /** Fraction of the REMAINING position this action sells (0–1; 1 for a hard stop). */
  sellFraction: number;
  /** Which rung fired (its index), or `'hard_stop'` for the hard stop-loss. */
  source: number | 'hard_stop';
}

/** Result of evaluating one {@link ExitPlan} against the current price. */
export interface ExitEvaluation {
  /** Sell actions to take now, in the order they fire. */
  actions: ExitAction[];
  /** Rung indices that fired this evaluation — caller marks them spent so they don't refire. */
  firedRungs: number[];
  /** True when the hard stop-loss triggered a full exit. */
  hardStopFired: boolean;
}

function pctMove(currentSol: number, avgEntrySol: number): number {
  return ((currentSol - avgEntrySol) / avgEntrySol) * 100;
}

/** Does a single rung fire at the current price / time / peak? */
function rungFires(rung: ExitRung, currentSol: number, mark: PositionMark, now: number): boolean {
  switch (rung.trigger) {
    case 'take_profit':
      return currentSol >= mark.avgEntrySol * rung.threshold;
    case 'stop_loss':
      return currentSol <= mark.avgEntrySol * rung.threshold;
    case 'trailing_stop':
      return currentSol <= mark.peakPriceSol * (1 - rung.threshold);
    case 'time':
      return now >= rung.threshold;
    case 'manual':
      return false;
  }
}

function rungReason(rung: ExitRung, currentSol: number, mark: PositionMark): string {
  const pct = Math.round(rung.sellFraction * 100);
  switch (rung.trigger) {
    case 'take_profit':
      return `Take-profit: ${currentSol} SOL reached ${rung.threshold}× entry (${mark.avgEntrySol} SOL) — sell ${pct}% of remaining`;
    case 'stop_loss':
      return `Stop-loss: ${currentSol} SOL fell to ${rung.threshold}× entry (${mark.avgEntrySol} SOL) — sell ${pct}% of remaining`;
    case 'trailing_stop': {
      const drop = Math.round(rung.threshold * 100);
      return `Trailing stop: ${currentSol} SOL is ${drop}%+ below peak ${mark.peakPriceSol} SOL — sell ${pct}% of remaining`;
    }
    case 'time':
      return `Time exit: ${new Date(rung.threshold).toISOString()} reached — sell ${pct}% of remaining`;
    case 'manual':
      return `Manual exit — sell ${pct}% of remaining`;
  }
}

/**
 * Evaluate an exit plan against the current price. Emits a sell action for every
 * rung that fires and isn't already spent; the hard stop-loss short-circuits to
 * a full exit. Returns an empty evaluation when the plan is inactive or the
 * position is already closed.
 *
 * The caller owns cross-evaluation state: it accumulates {@link ExitEvaluation.firedRungs}
 * into `alreadyFired` and tracks the running peak in {@link PositionMark.peakPriceSol}.
 */
export function evaluateExitPlan(
  plan: ExitPlan,
  mark: PositionMark,
  currentPriceSol: number,
  alreadyFired: ReadonlySet<number>,
  now: number,
): ExitEvaluation {
  const empty: ExitEvaluation = { actions: [], firedRungs: [], hardStopFired: false };
  if (!plan.active || mark.remainingFraction <= 0) return empty;

  // Hard stop-loss is a full exit and pre-empts the ladder.
  if (plan.hardStopLossPct !== null) {
    const move = pctMove(currentPriceSol, mark.avgEntrySol);
    if (move <= plan.hardStopLossPct) {
      const signal: Signal = {
        type: 'sell',
        mint: plan.mint,
        reason: `Hard stop-loss: ${currentPriceSol} SOL is ${move.toFixed(1)}% from entry (limit ${plan.hardStopLossPct}%) — exit full position`,
        confidence: 0.9,
        createdAt: now,
      };
      return {
        actions: [{ signal, sellFraction: 1, source: 'hard_stop' }],
        firedRungs: [],
        hardStopFired: true,
      };
    }
  }

  const actions: ExitAction[] = [];
  const firedRungs: number[] = [];
  plan.rungs.forEach((rung, index) => {
    if (alreadyFired.has(index)) return;
    if (!rungFires(rung, currentPriceSol, mark, now)) return;
    const signal: Signal = {
      type: 'sell',
      mint: plan.mint,
      reason: rungReason(rung, currentPriceSol, mark),
      confidence: rung.trigger === 'stop_loss' ? 0.9 : 0.85,
      createdAt: now,
    };
    actions.push({ signal, sellFraction: rung.sellFraction, source: index });
    firedRungs.push(index);
  });

  return { actions, firedRungs, hardStopFired: false };
}
