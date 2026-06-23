import { z } from 'zod';

/**
 * User configuration schema. Holds operational settings only — RPC endpoint,
 * trade limits, risk thresholds. NEVER secrets: private keys live in the OS
 * keychain, never in config (CLAUDE.md §3, §6).
 *
 * Threshold conventions match the risk model: scores are 0–100, higher = riskier.
 */

/** Hard execution limits, enforced in code by the execution layer (§6). */
export const tradeLimitsSchema = z.object({
  /** Max SOL committed to any single trade. */
  maxSolPerTrade: z.number().positive(),
  /** Max SOL spent across all trades in a rolling day. */
  maxSolPerDay: z.number().positive(),
  /** Max total SOL at risk across open positions. */
  maxTotalAtRisk: z.number().positive(),
});

/**
 * How much human confirmation execution requires (BUILD_PLAN 5.6, design notes §6):
 *  - `auto`      — everything executes immediately;
 *  - `semi_auto` — entries (buys) are queued for approval, exits (sells) auto-execute;
 *  - `manual`    — every order is queued for explicit approval.
 */
export const approvalModeSchema = z.enum(['auto', 'semi_auto', 'manual']);

/** Tunable thresholds for the risk / decision layers. */
export const thresholdsSchema = z.object({
  /** Top-10 holder share (%) at/above which concentration is "high" (BUILD_PLAN 1.3). */
  holderConcentrationHighPct: z.number().min(0).max(100),
  /** Minimum pool liquidity (SOL) for a launch to clear watchlist filters. */
  minLiquiditySol: z.number().min(0),
  /** Risk score (0–100) at/above which the decision layer leans "avoid". */
  riskScoreAvoidAtOrAbove: z.number().min(0).max(100),
  /**
   * Buy-quality gate: the decision layer emits a `buy` only when the risk score
   * is at/below this. Distinct from (and well under) the avoid floor — "not a
   * scam" (low tier) is not the same as "good entry". Keeps buys selective.
   */
  riskScoreBuyAtOrBelow: z.number().min(0).max(100),
  /**
   * Buy-quality gate: minimum pool liquidity (SOL) to emit a `buy`. Deliberately
   * higher than {@link minLiquiditySol} (the bare watchlist floor) — thin-but-
   * passable liquidity is still a poor, high-slippage, easily-dumped entry.
   */
  minLiquiditySolForBuy: z.number().min(0),
  /**
   * When true, a `buy` also requires a positive catalyst (a clean repeat-deployer
   * track record or genuine social velocity) — buy on evidence FOR, not merely
   * the absence of red flags. Set false to buy any token that clears the gates.
   */
  requireBuyCatalyst: z.boolean(),
  /**
   * When true, a `buy` requires *confirmed early demand*: recent (5-min) price
   * momentum at/above {@link minPriceChangePctM5} AND net buy pressure (more buys
   * than sells). A fresh mint with no market data yet counts as unconfirmed → no
   * buy. This is what stops the strategy from buying launches that are dumping.
   */
  requireMomentumForBuy: z.boolean(),
  /** Minimum 5-minute price change (percent) to allow a `buy`. */
  minPriceChangePctM5: z.number(),
});

export const configSchema = z.object({
  /** Low-latency Solana RPC URL. A free public RPC is insufficient (§3). */
  rpcUrl: z.string().url(),
  /** PumpPortal WebSocket feed URL (Phase 2.1). */
  feedUrl: z.string().url(),
  /** When true, all trading is simulated; live is opt-in only (§6). */
  paperTradingDefault: z.boolean(),
  /** Filesystem path to the local SQLite database. */
  databasePath: z.string().min(1),
  tradeLimits: tradeLimitsSchema,
  /** Confirmation required before execution (§6). Safe-by-default: `semi_auto`. */
  approvalMode: approvalModeSchema,
  /** Force private-relay-only submission for live trades (§6A, BUILD_PLAN 5.7). */
  privateRelayOnly: z.boolean(),
  thresholds: thresholdsSchema,
});

export type TradeLimits = z.infer<typeof tradeLimitsSchema>;
export type ApprovalMode = z.infer<typeof approvalModeSchema>;
export type Thresholds = z.infer<typeof thresholdsSchema>;
export type Config = z.infer<typeof configSchema>;
