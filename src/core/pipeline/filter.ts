import type { PipelineEvent } from './index';

/**
 * Watchlist display filter (BUILD_PLAN 2.3).
 *
 * A pump.fun feed is mostly noise; the `watch` command needs to suppress
 * launches that aren't worth surfacing. Every gate here reads a *structured*
 * field that the pipeline already computed — never a re-derived or parsed value
 * — so a suppressed token's reason traces straight back to a stored structure
 * (CLAUDE.md single-source-of-truth rule).
 */
export interface WatchFilterCriteria {
  /** Drop launches whose known pool liquidity is below this many SOL. */
  minLiquiditySol: number;
  /**
   * Drop launches whose `holder_concentration` risk check failed (i.e. top-10
   * share is at/above the configured `holderConcentrationHighPct`). Keyed off
   * the check status rather than a recomputed percentage so the filter and the
   * risk engine can never disagree.
   */
  excludeHighConcentration: boolean;
  /** Drop launches whose deployer has any known prior rug (`knownRugs > 0`). */
  excludeRiskyDeployers: boolean;
}

/** Outcome of running a {@link PipelineEvent} through the watch filter. */
export interface WatchFilterResult {
  /** True when the launch should be shown. */
  passed: boolean;
  /** When suppressed, the human-readable reason(s) it was dropped. Empty if passed. */
  reasons: string[];
}

/**
 * Decide whether a scored launch clears the watch filter. Pure: no I/O, no
 * mutation — a function of the event and the criteria only.
 *
 * Liquidity that is unknown (`null`) is *not* treated as below-threshold: we
 * can't prove a launch is thin, so we let it through rather than hide it.
 */
export function passesWatchFilter(
  event: PipelineEvent,
  criteria: WatchFilterCriteria,
): WatchFilterResult {
  const reasons: string[] = [];
  const { snapshot, report, deployer } = event;

  const { liquiditySol } = snapshot;
  if (liquiditySol !== null && liquiditySol < criteria.minLiquiditySol) {
    reasons.push(
      `liquidity ${liquiditySol.toFixed(2)} SOL below minimum ${criteria.minLiquiditySol} SOL`,
    );
  }

  if (criteria.excludeHighConcentration) {
    const concentration = report.checks.find((c) => c.id === 'holder_concentration');
    if (concentration?.status === 'fail') {
      reasons.push(concentration.detail);
    }
  }

  if (criteria.excludeRiskyDeployers && deployer.knownRugs > 0) {
    reasons.push(
      `deployer ${deployer.wallet.slice(0, 8)}… linked to ${deployer.knownRugs} prior rug${
        deployer.knownRugs === 1 ? '' : 's'
      }`,
    );
  }

  return { passed: reasons.length === 0, reasons };
}
