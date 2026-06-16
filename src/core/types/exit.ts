/**
 * Exit-plan management — a user's planned exit for a position they HOLD (any
 * coin, bought or self-launched). This is pure position risk-management
 * (take-profit ladders, stops, trailing exits), NOT a tool for timing a dump on
 * a coin's buyers (CLAUDE.md §5/§7, BUILD_PLAN 4.4).
 */

/** What kind of condition fires an exit rung. */
export type ExitTrigger = 'take_profit' | 'stop_loss' | 'trailing_stop' | 'time' | 'manual';

/** One rung of a laddered exit. */
export interface ExitRung {
  /** The kind of condition that fires this rung. */
  trigger: ExitTrigger;
  /** Price / multiple / %-move that fires this rung. */
  threshold: number;
  /** Fraction of the REMAINING position to sell when it fires (0–1). */
  sellFraction: number;
}

/** A laddered exit plan attached to a position the user holds. */
export interface ExitPlan {
  /** The mint this plan governs. */
  mint: string;
  /** Laddered exits, evaluated in order. */
  rungs: ExitRung[];
  /** Hard stop-loss as a %-move, or `null` for none. */
  hardStopLossPct: number | null;
  /** Whether the plan is currently armed. */
  active: boolean;
  /** When this plan was created, unix milliseconds. */
  createdAt: number;
}
