/**
 * Risk model — the defensive core of the app.
 *
 * SCORE DIRECTION (decided once here, never flipped): a {@link RiskReport.score}
 * runs 0–100 where **higher = riskier**. 0 means "no risk detected", 100 means
 * "maximally dangerous". Deployer risk ({@link DeployerProfile.riskScore}) uses
 * the same convention. Every renderer and rule reads this one direction
 * (CLAUDE.md §5, BUILD_PLAN 0.2 / 1.3).
 */

/** Coarse risk bucket derived from the numeric score. */
export type RiskTier = 'low' | 'medium' | 'high' | 'critical';

/** Outcome of a single risk check. */
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown';

/** Relative weight / urgency of a check, independent of its pass/fail status. */
export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

/**
 * One independently-testable risk check. Each check is a pure function that
 * inspects a token and returns exactly one of these (BUILD_PLAN 1.3).
 */
export interface RiskCheck {
  /** Stable machine id, e.g. `'mint_authority_revoked'`. */
  id: string;
  /** Human-readable label — used verbatim by every renderer. */
  label: string;
  /** What this check concluded. */
  status: CheckStatus;
  /** How dangerous a failure of this check is. */
  severity: Severity;
  /** Short explanation of what was actually found. */
  detail: string;
}

/**
 * Aggregated risk assessment for one mint: the weighted roll-up of every
 * {@link RiskCheck} plus any merged third-party opinion (e.g. RugCheck).
 */
export interface RiskReport {
  /** SPL mint this report describes. */
  mint: string;
  /** 0–100, higher = riskier (see file-level note). */
  score: number;
  /** Coarse bucket derived from {@link score}. */
  tier: RiskTier;
  /** Every check that contributed, in display order. */
  checks: RiskCheck[];
  /** Providers that contributed, e.g. `'onchain'`, `'rugcheck'`. */
  sources: string[];
  /** When this report was computed, unix milliseconds. */
  computedAt: number;
}
