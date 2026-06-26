/**
 * Derive the per-asset {@link Holding} view from open {@link TaxLot}s + a price
 * lookup. Pure (CLAUDE.md §2): the lot ledger is the source of truth, holdings
 * are computed, never stored. Unpriced assets still appear (null value/P&L).
 */

import type { Holding, TaxLot } from '../types';

/** Cost paid per unit for a lot, based on its original quantity. */
function unitCost(lot: TaxLot): number {
  return lot.quantity > 0 ? lot.costUsd / lot.quantity : 0;
}

/**
 * Collapse open lots into one {@link Holding} per asset, valued against
 * `priceById` (canonical `AssetRef.id` → USD). Biggest position first; unpriced
 * holdings sink to the bottom.
 */
export function holdingsFromLots(
  openLots: TaxLot[],
  priceById: Record<string, number | undefined>,
): Holding[] {
  const byAsset = new Map<string, TaxLot[]>();
  for (const lot of openLots) {
    if (lot.remaining <= 0) continue;
    const arr = byAsset.get(lot.asset.id) ?? [];
    arr.push(lot);
    byAsset.set(lot.asset.id, arr);
  }

  const holdings: Holding[] = [];
  for (const lots of byAsset.values()) {
    const asset = lots[0]!.asset;
    const quantity = lots.reduce((s, l) => s + l.remaining, 0);
    const openCostUsd = lots.reduce((s, l) => s + l.remaining * unitCost(l), 0);
    const avgCostUsd = quantity > 0 ? openCostUsd / quantity : 0;

    const p = priceById[asset.id];
    const priceUsd = typeof p === 'number' && Number.isFinite(p) ? p : null;
    const valueUsd = priceUsd !== null ? quantity * priceUsd : null;
    const unrealizedPnlUsd = valueUsd !== null ? valueUsd - openCostUsd : null;
    const unrealizedPnlPct =
      valueUsd !== null && openCostUsd > 0 ? (unrealizedPnlUsd! / openCostUsd) * 100 : null;

    holdings.push({ asset, quantity, avgCostUsd, priceUsd, valueUsd, unrealizedPnlUsd, unrealizedPnlPct });
  }

  holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  return holdings;
}
