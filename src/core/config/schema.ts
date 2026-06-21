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

/** Tunable thresholds for the risk / decision layers. */
export const thresholdsSchema = z.object({
  /** Top-10 holder share (%) at/above which concentration is "high" (BUILD_PLAN 1.3). */
  holderConcentrationHighPct: z.number().min(0).max(100),
  /** Minimum pool liquidity (SOL) for a launch to clear watchlist filters. */
  minLiquiditySol: z.number().min(0),
  /** Risk score (0–100) at/above which the decision layer leans "avoid". */
  riskScoreAvoidAtOrAbove: z.number().min(0).max(100),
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
  thresholds: thresholdsSchema,
});

export type TradeLimits = z.infer<typeof tradeLimitsSchema>;
export type Thresholds = z.infer<typeof thresholdsSchema>;
export type Config = z.infer<typeof configSchema>;
