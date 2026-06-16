/** Whether a trade is simulated (paper) or executed with real funds (live). */
export type TradeMode = 'paper' | 'live';

/** Direction of a trade. */
export type TradeSide = 'buy' | 'sell';

/** Lifecycle state of a trade record. */
export type TradeStatus = 'pending' | 'filled' | 'failed' | 'dry_run';

/**
 * A single trade record — paper or live. Every trade (including paper and
 * dry-run) is persisted with its full triggering context so the log is a
 * complete audit trail (CLAUDE.md §6, BUILD_PLAN 5.1).
 */
export interface Trade {
  /** Unique trade id. */
  id: string;
  /** Paper vs live. */
  mode: TradeMode;
  /** Buy or sell. */
  side: TradeSide;
  /** The mint traded. */
  mint: string;
  /** SOL committed to the trade. */
  amountSol: number;
  /** Token amount as a raw integer string — avoids float precision loss. */
  tokenAmount: string;
  /** Fees paid in SOL. */
  feeSol: number;
  /** Current lifecycle state. */
  status: TradeStatus;
  /** On-chain signature — live trades only. */
  txSignature?: string;
  /** The {@link Signal} that triggered this trade, if any. */
  signalId?: string;
  /** When this trade record was created, unix milliseconds. */
  createdAt: number;
}
