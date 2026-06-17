import type { RiskReport, TokenSnapshot } from '../types';
import type { TokenHolder } from '../rpc';
import {
  checkFreezeAuthority,
  checkHolderConcentration,
  checkLiquidityDepth,
  checkMintAuthority,
  checkToken2022Extensions,
  type RiskInput,
  type RiskThresholds,
} from './checks';
import { scoreChecks } from './score';

export * from './checks';
export { scoreChecks, toTier } from './score';

/** Options for {@link assessRisk}. */
export interface AssessRiskOptions {
  /** Top holders from the RPC layer; empty if unavailable. */
  holders?: TokenHolder[];
  /** Risk thresholds (from config). Defaults to a 35% high-concentration line. */
  thresholds?: RiskThresholds;
  /** Addresses excluded from concentration (LP/pool/curve). */
  excludeAddresses?: string[];
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
}

const DEFAULT_THRESHOLDS: RiskThresholds = { holderConcentrationHighPct: 35, minLiquiditySol: 5 };

/**
 * Run every on-chain risk check over a snapshot and aggregate into a
 * `RiskReport` (CLAUDE.md §5, BUILD_PLAN 1.3). Pure: all chain reads are passed
 * in, so each check stays independently testable. RugCheck merging arrives in 1.4.
 */
export function assessRisk(snapshot: TokenSnapshot, options: AssessRiskOptions = {}): RiskReport {
  const input: RiskInput = {
    snapshot,
    holders: options.holders ?? [],
    thresholds: options.thresholds ?? DEFAULT_THRESHOLDS,
    excludeAddresses: options.excludeAddresses ?? [],
  };

  const checks = [
    checkMintAuthority(input),
    checkFreezeAuthority(input),
    checkHolderConcentration(input),
    checkToken2022Extensions(input),
    checkLiquidityDepth(input),
  ];

  const { score, tier } = scoreChecks(checks);

  return {
    mint: snapshot.mint,
    score,
    tier,
    checks,
    sources: ['onchain'],
    computedAt: (options.now ?? Date.now)(),
  };
}
