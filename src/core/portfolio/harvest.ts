/**
 * Tax-loss harvesting — pure (CLAUDE.md §2). Given the open {@link TaxLot} ledger
 * and a live price lookup, surface the positions sitting at an *unrealized loss*:
 * selling them would realize that loss, which can offset realized gains at tax
 * time. We split each opportunity into short- vs long-term (the holding-period
 * clock from `acquiredAt`) because the two offset different kinds of gains.
 *
 * This is information, not advice: it does NOT account for the 30-day wash-sale
 * rule, your bracket, or whether you should sell — it just shows what's red.
 */

import type { AssetRef, TaxLot } from '../types';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Cost paid per unit for a lot, based on its original quantity. */
function unitCost(lot: TaxLot): number {
  return lot.quantity > 0 ? lot.costUsd / lot.quantity : 0;
}

/** One harvestable position: an asset currently worth less than its open cost. */
export interface HarvestOpportunity {
  asset: AssetRef;
  /** Open quantity sitting at a loss. */
  quantity: number;
  /** Open cost basis of the losing lots. */
  costBasisUsd: number;
  /** Current market value of those lots. */
  marketValueUsd: number;
  /** Unrealized loss (negative number) you could realize by selling. */
  unrealizedLossUsd: number;
  /** Of the loss, the part from lots held > 1 year (long-term). */
  longTermLossUsd: number;
  /** Of the loss, the part from lots held ≤ 1 year (short-term). */
  shortTermLossUsd: number;
}

export interface HarvestSummary {
  /** Per-asset opportunities, biggest loss first. */
  opportunities: HarvestOpportunity[];
  /** Total harvestable loss across all assets (negative). */
  totalHarvestableLossUsd: number;
  totalLongTermLossUsd: number;
  totalShortTermLossUsd: number;
}

/**
 * Find harvestable losses across the open lots. Only *losing* lots count toward a
 * position's opportunity (a position with some winners and some losers reports
 * just the losing portion — that's what you'd selectively harvest). Unpriced
 * assets are skipped (we can't value the loss).
 */
export function harvestOpportunities(
  openLots: TaxLot[],
  priceById: Record<string, number | undefined>,
  now: number,
): HarvestSummary {
  const byAsset = new Map<
    string,
    { asset: AssetRef; quantity: number; cost: number; value: number; longLoss: number; shortLoss: number }
  >();

  for (const lot of openLots) {
    if (lot.remaining <= 0) continue;
    const price = priceById[lot.asset.id];
    if (typeof price !== 'number' || !Number.isFinite(price)) continue;

    const cost = lot.remaining * unitCost(lot);
    const value = lot.remaining * price;
    const loss = value - cost;
    if (loss >= 0) continue; // only losing lots are harvestable

    const e =
      byAsset.get(lot.asset.id) ??
      { asset: lot.asset, quantity: 0, cost: 0, value: 0, longLoss: 0, shortLoss: 0 };
    e.quantity += lot.remaining;
    e.cost += cost;
    e.value += value;
    if (now - lot.acquiredAt > ONE_YEAR_MS) e.longLoss += loss;
    else e.shortLoss += loss;
    byAsset.set(lot.asset.id, e);
  }

  const opportunities: HarvestOpportunity[] = [...byAsset.values()].map((e) => ({
    asset: e.asset,
    quantity: e.quantity,
    costBasisUsd: e.cost,
    marketValueUsd: e.value,
    unrealizedLossUsd: e.value - e.cost,
    longTermLossUsd: e.longLoss,
    shortTermLossUsd: e.shortLoss,
  }));
  opportunities.sort((a, b) => a.unrealizedLossUsd - b.unrealizedLossUsd); // most negative first

  return {
    opportunities,
    totalHarvestableLossUsd: opportunities.reduce((s, o) => s + o.unrealizedLossUsd, 0),
    totalLongTermLossUsd: opportunities.reduce((s, o) => s + o.longTermLossUsd, 0),
    totalShortTermLossUsd: opportunities.reduce((s, o) => s + o.shortTermLossUsd, 0),
  };
}
