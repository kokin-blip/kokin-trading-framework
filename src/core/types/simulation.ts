import type { Trade } from './trade';

/**
 * Paper-trading & backtest model.
 *
 * The {@link FillModel} decides how realistically a SIMULATED order fills —
 * tuned realistic-to-PESSIMISTIC, because an optimistic paper trader
 * manufactures false confidence. The SAME model feeds live forward
 * paper-trading and historical backtests so both reflect real-world friction
 * (CLAUDE.md §5/§6, BUILD_PLAN 5.2–5.5).
 */
export interface FillModel {
  /** Route commission, e.g. ~0.25%. */
  commissionPct: number;
  /** Assumed priority fee / Jito tip per trade, in SOL. */
  priorityFeeSol: number;
  /** Fill is priced as of decision time + this delay, in milliseconds. */
  latencyMs: number;
  /** Above this price impact (%), the order partially fills or fails. */
  maxPriceImpactPct: number;
  /** Whether to model failed fills on thin / fast markets. */
  failOnThinLiquidity: boolean;
}

/** Whether a {@link SimAccount} is driven by live data or recorded history. */
export type SimMode = 'forward' | 'backtest';

/** One open position in a virtual portfolio. */
export interface SimPosition {
  /** The mint held. */
  mint: string;
  /** Token amount held, as a raw integer string. */
  tokenAmount: string;
  /** Average entry price in SOL. */
  avgEntrySol: number;
}

/** One point on a {@link SimAccount} equity curve. */
export interface EquityPoint {
  /** Timestamp, unix milliseconds. */
  t: number;
  /** Total account equity at that time, in SOL. */
  equitySol: number;
}

/**
 * A virtual portfolio for paper trading / backtests — "what would have
 * happened." Identical shape whether fed live data (forward) or recorded data
 * (backtest).
 */
export interface SimAccount {
  /** Unique account id. */
  id: string;
  /** Live-forward vs historical-backtest. */
  mode: SimMode;
  /** Starting SOL balance. */
  startingBalanceSol: number;
  /** Current uninvested SOL. */
  cashSol: number;
  /** Open positions. */
  positions: SimPosition[];
  /** Realized profit/loss in SOL. */
  realizedPnlSol: number;
  /** Unrealized profit/loss in SOL (mark-to-market). */
  unrealizedPnlSol: number;
  /** All paper trades — each has `mode: 'paper'`. */
  trades: Trade[];
  /** Account equity over time. */
  equityCurve: EquityPoint[];
}
