import type { RiskReport, TokenSnapshot } from '../types';
import type { TokenHolder } from '../rpc';
import type { Cache } from '../cache';
import {
  checkFreezeAuthority,
  checkHolderConcentration,
  checkInsiderCluster,
  checkFreshWallets,
  checkDeployerHoldings,
  checkLiquidityDepth,
  checkMintAuthority,
  checkSellPath,
  checkToken2022Extensions,
  type RiskInput,
  type RiskThresholds,
} from './checks';
import type { HoneypotProbe } from './providers/jupiter';
import { scoreChecks } from './score';
import { rugCheckToChecks, type RugCheckReport } from './rugcheck';

export * from './checks';
export * from './rugcheck';
export { scoreChecks, toTier } from './score';
export { createRugCheckClient } from './providers/rugcheck';
export type { RugCheckClient, RugCheckOptions } from './providers/rugcheck';
export { fetchHoneypotProbe, JUPITER_HOST, USDC_MINT } from './providers/jupiter';
export type { HoneypotProbe, HoneypotReason } from './providers/jupiter';

/** Options for {@link assessRisk} and {@link assessRiskCached}. */
export interface AssessRiskOptions {
  /** Top holders from the RPC layer; empty if unavailable. */
  holders?: TokenHolder[];
  /** Owner wallet per holder (same order) for the insider-cluster check; optional. */
  holderOwners?: (string | null)[];
  /** Buy→sell round-trip probe (Jupiter) for the honeypot check; optional. */
  honeypot?: HoneypotProbe | null;
  /** Fresh-wallet probe over the top holders, for the bundle/sniper check; optional. */
  freshWallets?: { fresh: number; considered: number } | null;
  /** Risk thresholds (from config). Defaults to a 35% high-concentration line. */
  thresholds?: RiskThresholds;
  /** Addresses excluded from concentration (LP/pool/curve). */
  excludeAddresses?: string[];
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** Optional RugCheck second opinion to merge (BUILD_PLAN 1.4). */
  rugCheck?: RugCheckReport | null;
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
    holderOwners: options.holderOwners ?? [],
    honeypot: options.honeypot ?? null,
    freshWallets: options.freshWallets ?? null,
    thresholds: options.thresholds ?? DEFAULT_THRESHOLDS,
    excludeAddresses: options.excludeAddresses ?? [],
  };

  const checks = [
    checkMintAuthority(input),
    checkFreezeAuthority(input),
    checkHolderConcentration(input),
    checkInsiderCluster(input),
    checkFreshWallets(input),
    checkDeployerHoldings(input),
    checkSellPath(input),
    checkToken2022Extensions(input),
    checkLiquidityDepth(input),
    ...(options.rugCheck ? rugCheckToChecks(options.rugCheck) : []),
  ];

  const { score, tier } = scoreChecks(checks);

  return {
    mint: snapshot.mint,
    score,
    tier,
    checks,
    sources: options.rugCheck ? ['onchain', 'rugcheck'] : ['onchain'],
    computedAt: (options.now ?? Date.now)(),
  };
}

/** Options for {@link assessRiskCached} — extends AssessRiskOptions with an L1 cache. */
export interface AssessRiskCachedOptions extends AssessRiskOptions {
  /** L1 risk-report cache keyed by mint address. TTL 60s recommended. */
  riskCache?: Cache<string, RiskReport>;
}

/**
 * Cached wrapper around {@link assessRisk}. Returns the cached report if one
 * exists; otherwise calls assessRisk, stores the result, and returns it.
 * The cache is invalidated externally (e.g. when a fresh snapshot is fetched
 * for the same mint) via Cache.delete().
 */
export function assessRiskCached(
  snapshot: TokenSnapshot,
  options: AssessRiskCachedOptions = {},
): RiskReport {
  const { riskCache, ...assessOptions } = options;
  if (riskCache) {
    const cached = riskCache.get(snapshot.mint);
    if (cached !== undefined) return cached;
  }
  const report = assessRisk(snapshot, assessOptions);
  riskCache?.set(snapshot.mint, report);
  return report;
}
