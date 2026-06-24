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
 * Risk-adjusted performance lenses for comparing two strategies on the same
 * engine — drawdown + downside-adjusted return (Sortino), return-per-drawdown
 * (Calmar), and the trade-quality trio (profit factor, expectancy, win rate).
 * All derived from the equity curve + closed trades by `computeStrategyMetrics`.
 */
export interface StrategyMetrics {
  /** Worst peak-to-trough equity decline, percent (0 = none). */
  maxDrawdownPct: number;
  /** Downside-risk-adjusted return ratio; null without enough downside/return data. */
  sortino: number | null;
  /** Total return ÷ max drawdown; null when there was no drawdown. */
  calmar: number | null;
  /** Gross wins ÷ gross losses; null without at least one losing close. */
  profitFactor: number | null;
  /** Mean realized P&L per closed trade, in SOL; null without closed trades. */
  expectancySol: number | null;
  /** Winning closes ÷ total closes, percent; null without closed trades. */
  winRatePct: number | null;
  /** Mean SOL gained on winning closes; null without a winner. */
  avgWinSol: number | null;
  /** Mean SOL lost on losing closes (negative); null without a loser. */
  avgLossSol: number | null;
  /** Number of closed round-trips scored. */
  closedTrades: number;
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
  /** Risk-adjusted performance (drawdown, Sortino, Calmar, profit factor, …). */
  metrics: StrategyMetrics;
  /** Unix ms this summary was built. */
  updatedAt: number;
}

/**
 * One realized exit reconstructed from the trade log — a buy (or several,
 * average-cost) closed in whole or part by a sell. The unit of "did this
 * strategy make money", and the row shape exported for offline analysis.
 *
 * `realizedPnlSol` is economically complete: gross proceeds minus the entry cost
 * basis of the tokens sold minus BOTH the attributed entry fee(s) and the exit
 * fee. (This differs slightly from {@link SimAccount.realizedPnlSol}, which books
 * entry fees up-front even for still-open positions.)
 */
export interface ClosedTrade {
  /** Owning sim account id. */
  accountId: string;
  /** Mint that was traded. */
  mint: string;
  /** When the position was first opened (unix ms). */
  openedAt: number;
  /** When this exit happened (unix ms). */
  closedAt: number;
  /** Hold time for this exit, ms. */
  holdMs: number;
  /** Entry cost basis of the tokens sold, in SOL (fees excluded). */
  costSol: number;
  /** Gross sale proceeds, in SOL. */
  proceedsSol: number;
  /** Attributed entry fee(s) + this exit's fee, in SOL. */
  feeSol: number;
  /** proceeds − cost − fees, in SOL. */
  realizedPnlSol: number;
  /** realizedPnlSol as a percent of cost basis. */
  pnlPct: number;
  /** True when this sell closed the position entirely. */
  fullClose: boolean;
}
