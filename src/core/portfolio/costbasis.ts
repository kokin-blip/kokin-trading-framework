/**
 * Cost-basis engine — consumes open {@link TaxLot}s to produce {@link Disposal}s
 * by a chosen {@link CostBasisMethod}. Pure (CLAUDE.md §2): lots + a sale in →
 * disposals + updated lots out. No DB, no clock, no ids-from-thin-air — the
 * caller supplies `disposedAt`, so it's deterministic and trivially testable.
 *
 * A single sale can span lots acquired on both sides of the one-year line, which
 * are taxed differently (short- vs long-term). So a sale yields *up to two*
 * disposals — one per holding-period class — with proceeds allocated pro-rata to
 * the quantity each class contributed. This mirrors how a Form 8949 splits.
 *
 * Methods:
 *  - fifo  — oldest lots first
 *  - lifo  — newest lots first
 *  - hifo  — highest cost-per-unit first (minimises gains)
 *  - average — single pooled cost per unit across all open lots; lots are still
 *              drawn oldest-first for the holding-period split.
 */

import type { AcquisitionSource, AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export interface DisposalResult {
  /** Realized disposals, split by holding-period class. Empty if `quantity <= 0`. */
  disposals: Disposal[];
  /** All open lots after consumption — other assets passed through untouched,
   *  this asset's lots with `remaining` reduced, fully-consumed lots dropped. */
  updatedLots: TaxLot[];
  /** Units that could not be covered because the open lots were exhausted. */
  shortfall: number;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Reverse a {@link Disposal} back into an open {@link TaxLot} — the "undo" for a
 * mistakenly-recorded sale. A disposal only ever records the *consumed* quantity
 * (shortfall is never part of one), so restoring exactly `quantity` at
 * `costBasisUsd` can never conjure coins the user never held. The original lot
 * dates are gone, so `acquiredAt` is reconstructed to preserve the holding-period
 * class (long vs short) the disposal recorded; the caller supplies the new id.
 */
export function lotFromReversedDisposal(d: Disposal, newId: string): TaxLot {
  return {
    id: newId,
    asset: d.asset,
    quantity: d.quantity,
    remaining: d.quantity,
    costUsd: d.costBasisUsd,
    // Long-term → dated safely more than a year before the sale; short → the sale date.
    acquiredAt: d.longTerm ? d.disposedAt - ONE_YEAR_MS - ONE_DAY_MS : d.disposedAt,
    source: 'manual',
    externalId: null,
  };
}

/** Cost paid per unit for a lot, based on its original quantity. */
function costPerUnit(lot: TaxLot): number {
  return lot.quantity > 0 ? lot.costUsd / lot.quantity : 0;
}

/** Order the open lots for consumption per the chosen method. */
function orderLots(lots: TaxLot[], method: CostBasisMethod): TaxLot[] {
  const copy = [...lots];
  switch (method) {
    case 'lifo':
      return copy.sort((a, b) => b.acquiredAt - a.acquiredAt);
    case 'hifo':
      return copy.sort((a, b) => costPerUnit(b) - costPerUnit(a));
    case 'fifo':
    case 'average': // pooled cost, but draw oldest-first for the term split
      return copy.sort((a, b) => a.acquiredAt - b.acquiredAt);
  }
}

/**
 * Dispose `quantity` units of `assetId` against the open lots.
 *
 * `proceedsUsd` is the total net (fees already removed) for the whole sale; it's
 * split across the resulting disposals in proportion to quantity. Lots of other
 * assets are returned unchanged.
 */
export function disposeLots(
  openLots: TaxLot[],
  assetId: string,
  quantity: number,
  proceedsUsd: number,
  method: CostBasisMethod,
  disposedAt: number,
  source: AcquisitionSource = 'manual',
): DisposalResult {
  const others = openLots.filter((l) => l.asset.id !== assetId);
  const mine = openLots.filter((l) => l.asset.id === assetId && l.remaining > 0);

  if (quantity <= 0 || mine.length === 0) {
    return { disposals: [], updatedLots: openLots.filter((l) => l.remaining > 0), shortfall: Math.max(0, quantity) };
  }

  const asset: AssetRef = mine[0]!.asset;
  const ordered = orderLots(mine, method);

  // Pooled per-unit cost for the average method.
  const pooledQty = mine.reduce((s, l) => s + l.remaining, 0);
  const pooledCost = mine.reduce((s, l) => s + l.remaining * costPerUnit(l), 0);
  const avgUnitCost = pooledQty > 0 ? pooledCost / pooledQty : 0;

  // Walk lots, consuming `remaining`, accumulating cost by holding-period class.
  const buckets: Record<'short' | 'long', { qty: number; cost: number }> = {
    short: { qty: 0, cost: 0 },
    long: { qty: 0, cost: 0 },
  };
  const consumed = new Map<string, number>(); // lot.id → units taken

  let toSell = quantity;
  for (const lot of ordered) {
    if (toSell <= 0) break;
    const take = Math.min(lot.remaining, toSell);
    if (take <= 0) continue;

    const unitCost = method === 'average' ? avgUnitCost : costPerUnit(lot);
    // IRS: long-term requires holding *more than* one year (strictly >). Matches
    // harvest.ts, which uses the same boundary.
    const isLong = disposedAt - lot.acquiredAt > ONE_YEAR_MS;
    const bucket = isLong ? buckets.long : buckets.short;
    bucket.qty += take;
    bucket.cost += take * unitCost;

    consumed.set(lot.id, take);
    toSell -= take;
  }

  const totalConsumed = quantity - toSell;
  const disposals: Disposal[] = [];
  for (const [term, b] of [
    ['short', buckets.short],
    ['long', buckets.long],
  ] as const) {
    if (b.qty <= 0) continue;
    const proceeds = totalConsumed > 0 ? proceedsUsd * (b.qty / totalConsumed) : 0;
    disposals.push({
      id: `${assetId}-${disposedAt}-${term}`,
      asset,
      quantity: b.qty,
      proceedsUsd: proceeds,
      costBasisUsd: b.cost,
      realizedPnlUsd: proceeds - b.cost,
      longTerm: term === 'long',
      disposedAt,
      method,
      source,
    });
  }

  // Apply consumption to produce the new open-lot set.
  const updatedMine = mine
    .map((l) => {
      const taken = consumed.get(l.id) ?? 0;
      return taken > 0 ? { ...l, remaining: l.remaining - taken } : l;
    })
    .filter((l) => l.remaining > 0);

  return { disposals, updatedLots: [...others, ...updatedMine], shortfall: Math.max(0, toSell) };
}
