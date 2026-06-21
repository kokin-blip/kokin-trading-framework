/** Whether a trade is simulated (paper) or executed with real funds (live). */
export type TradeMode = 'paper' | 'live';

/** Direction of a trade. */
export type TradeSide = 'buy' | 'sell';

/** Lifecycle state of a trade record. */
export type TradeStatus = 'pending' | 'filled' | 'failed' | 'dry_run';

/**
 * A normalized execution order — the input every `TradeAdapter` accepts.
 *
 * The decision layer emits {@link Signal}s; a caller sizes one into an
 * `OrderRequest` (side + amount) and hands it to whichever adapter is
 * configured (paper / api / on-chain). Adapters never read `Signal`s directly,
 * so sizing and routing stay out of strategy code (BUILD_PLAN 5.1).
 */
export interface OrderRequest {
  /** Buy or sell. */
  side: TradeSide;
  /** The mint to trade. */
  mint: string;
  /** SOL to commit on a buy. Ignored for sells (use {@link tokenAmount}). */
  amountSol: number;
  /**
   * Raw integer token amount to sell. Required for sells; ignored for buys,
   * where the filled token amount is computed by the fill model (5.2).
   */
  tokenAmount?: string;
  /** Id of the {@link Signal} that motivated this order, for the audit trail. */
  signalId?: string;
}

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
