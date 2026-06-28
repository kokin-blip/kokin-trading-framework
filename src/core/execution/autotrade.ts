/**
 * Auto-trade activation — the v1→v2 seam. kokintrader is a tracker by default
 * (mode 'off', never trades). 'paper' SIMULATES automated rebalancing so the
 * user can see what it would do, risk-free. 'live' is reserved and HARD-DISABLED
 * in this build — {@link canExecute} never returns true for it. Real execution
 * is a separate, explicitly-authorized, evidence-gated future build.
 *
 * Pure (CLAUDE.md §2): the decision source is the existing rebalance rule.
 */

import type { AllocationPolicy, ExecutionIntent, Holding } from '../types';
import { computeRebalancePlan } from '../portfolio';

export type AutoTradeMode = 'off' | 'paper' | 'live';

/**
 * Whether automation may act right now. Only `paper` (and only when the kill
 * switch is off) ever executes; `off` and `live` always return false here.
 */
export function canExecute(mode: AutoTradeMode, killed: boolean): boolean {
  return mode === 'paper' && !killed;
}

/**
 * Turn the current drift into automated rebalance intents (the v1 rule). Reuses
 * {@link computeRebalancePlan}; an empty result means everything is within band.
 * v1 only ever emits `passive` intents from the `rebalance` origin.
 */
export function planAutoRebalance(
  holdings: Holding[],
  policy: AllocationPolicy,
  now: number,
): ExecutionIntent[] {
  return computeRebalancePlan(holdings, policy, now).trades.map((t) => ({
    asset: t.asset,
    side: t.side,
    amountUsd: t.amountUsd,
    origin: 'rebalance',
    urgency: 'passive',
  }));
}
