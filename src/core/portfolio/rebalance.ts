/**
 * Rebalance planner — proposes trades to move actual weights back to target,
 * for any slice whose drift exceeds the policy band. Pure (CLAUDE.md §2) and
 * ALWAYS an estimate: `estimateOnly: true` is the v1 invariant — nothing here is
 * ever executed. v2 is what turns a plan into ExecutionIntents behind the guard.
 *
 * v1 scope: trims/tops-up positions you already hold. Establishing a brand-new
 * target position (targeted but currently unheld) needs a catalog + price lookup
 * for its AssetRef and is a v1.5 addition; such targets are skipped here.
 */

import type { AllocationPolicy, Holding, RebalancePlan, RebalanceTrade } from '../types';

export function computeRebalancePlan(
  holdings: Holding[],
  policy: AllocationPolicy,
  asOf: number,
): RebalancePlan {
  const targetById = new Map<string, number>(policy.targets.map((t) => [t.assetId, t.weight]));
  const totalValueUsd = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0);

  const trades: RebalanceTrade[] = [];
  let maxDriftPct = 0;

  if (totalValueUsd > 0) {
    for (const h of holdings) {
      const target = targetById.get(h.asset.id);
      if (target === undefined) continue;
      // Unpriced → its weight (and true drift) is unknown; sizing a trade off a
      // $0 value would emit a phantom max-underweight buy with estimatedQty 0.
      if (h.valueUsd === null) continue;

      const valueUsd = h.valueUsd ?? 0;
      const actualWeight = valueUsd / totalValueUsd;
      const driftPp = (actualWeight - target) * 100;
      if (Math.abs(driftPp) < policy.rebalanceBandPct) continue;

      maxDriftPct = Math.max(maxDriftPct, Math.abs(driftPp));

      const delta = target * totalValueUsd - valueUsd; // + → buy, − → sell
      const side = delta > 0 ? 'buy' : 'sell';
      const amountUsd = Math.abs(delta);
      const estimatedQty = h.priceUsd && h.priceUsd > 0 ? amountUsd / h.priceUsd : 0;
      const label = side === 'buy' ? 'underweight' : 'overweight';
      const reason = `${label} ${driftPp >= 0 ? '+' : ''}${driftPp.toFixed(1)}pp vs ${(target * 100).toFixed(0)}% target`;

      trades.push({ asset: h.asset, side, amountUsd, estimatedQty, reason });
    }
  }

  const turnoverUsd = trades.reduce((s, t) => s + t.amountUsd, 0);
  return { trades, turnoverUsd, maxDriftPct, asOf, estimateOnly: true };
}
