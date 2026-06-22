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
  /** Route commission as a PERCENT of notional (e.g. `0.25` = 0.25%). */
  commissionPct: number;
  /** Assumed priority fee / Jito tip per trade, in SOL (absolute). */
  priorityFeeSol: number;
  /** Fill is priced as of decision time + this delay, in milliseconds. */
  latencyMs: number;
  /** Above this price impact (PERCENT, e.g. `10` = 10%) the order partially fills or fails. */
  maxPriceImpactPct: number;
  /** When true, over-impact orders FAIL outright; when false they PARTIALLY fill at the cap. */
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
  /** Average entry price in SOL per whole token (excludes fees). */
  avgEntrySol: number;
  /** Mint decimals — converts {@link tokenAmount} (raw) to whole tokens for P&L. */
  decimals: number;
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

/**
 * A compact, display-ready projection of a {@link SimAccount} — the numbers the
 * dashboard's paper-trading card renders. A thin view over the source-of-truth
 * account (CLAUDE.md §2): every field here is derived, never independently
 * stored. Built by `summarizeSimAccount`.
 */
export interface SimSummary {
  /** The account id (e.g. `"paper-live"`). */
  id: string;
  /** Live-forward vs historical-backtest. */
  mode: SimMode;
  /** Starting SOL balance. */
  startingBalanceSol: number;
  /** Current uninvested SOL. */
  cashSol: number;
  /** Total account equity now = starting + realized + unrealized, in SOL. */
  equitySol: number;
  /** Realized P&L in SOL. */
  realizedPnlSol: number;
  /** Unrealized (mark-to-market) P&L in SOL. */
  unrealizedPnlSol: number;
  /** realized + unrealized, in SOL — the headline number. */
  totalPnlSol: number;
  /** Total P&L as a percent of the starting balance. */
  pnlPct: number;
  /** Number of open positions. */
  openPositions: number;
  /** Filled trades (failed orders excluded). */
  filledTrades: number;
  /** Filled buys. */
  buyCount: number;
  /** Filled sells. */
  sellCount: number;
  /** Unix ms of the most recent trade, or null if none. */
  lastTradeAt: number | null;
  /** The most recent filled trades, newest first (capped). */
  recentTrades: Trade[];
  /** Unix ms this summary was built. */
  updatedAt: number;
}
