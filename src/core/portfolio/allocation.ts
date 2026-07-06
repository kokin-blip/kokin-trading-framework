/**
 * Allocation view — actual vs target weights and per-slice drift. Pure
 * (CLAUDE.md §2). Unpriced holdings count as $0 so they never distort weights.
 */

import type { Allocation, AllocationPolicy, AllocationSlice, Holding } from '../types';

/**
 * Build the allocation view for a set of holdings. When a `policy` is supplied,
 * each slice gets its target weight + drift (actual − target, in percentage
 * points); without one, targets/drift are null.
 */
export function computeAllocation(
  holdings: Holding[],
  asOf: number,
  policy?: AllocationPolicy,
): Allocation {
  const targetById = new Map<string, number>(policy?.targets.map((t) => [t.assetId, t.weight]));
  const totalValueUsd = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0);

  const slices: AllocationSlice[] = holdings.map((h) => {
    const priced = h.valueUsd !== null;
    const valueUsd = h.valueUsd ?? 0;
    const actualWeight = totalValueUsd > 0 ? valueUsd / totalValueUsd : 0;
    const targetWeight = targetById.has(h.asset.id) ? targetById.get(h.asset.id)! : null;
    // An unpriced holding's weight is unknown, so its drift is unknown — NOT a max
    // underweight. Reporting -targetWeight here would fire false "under target"
    // alerts and phantom rebalance buys during a transient price outage.
    const driftPct = targetWeight !== null && priced ? (actualWeight - targetWeight) * 100 : null;
    return { asset: h.asset, valueUsd, actualWeight, targetWeight, driftPct };
  });

  return { slices, totalValueUsd, asOf };
}
