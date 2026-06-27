/**
 * Portfolio math — turns the hand-entered {@link Holding} book plus current
 * prices into a valued, P&L'd, allocation-weighted view. Pure (CLAUDE.md §2):
 * a function of holdings + a price lookup only, so the UI never recomputes money
 * and it's trivially testable. No wallet sync — that's the post-paper Coinbase
 * integration (BUILD_PLAN 5.8).
 */

import type { Holding } from '../storage';

/** One holding, valued at the current price. */
export interface PortfolioRow {
  coinId: string;
  symbol: string;
  name: string;
  amount: number;
  avgCostUsd: number;
  /** Current price (USD), or null when no price was available. */
  priceUsd: number | null;
  /** amount × price, or null when unpriced. */
  valueUsd: number | null;
  /** amount × avg cost. */
  costUsd: number;
  /** value − cost, or null when unpriced. */
  pnlUsd: number | null;
  /** P&L as a percent of cost, or null when unpriced / zero cost. */
  pnlPct: number | null;
  /** Share of the priced portfolio value, percent. */
  allocationPct: number;
}

/** The whole book, valued. */
export interface PortfolioSummary {
  rows: PortfolioRow[];
  totalValueUsd: number;
  totalCostUsd: number;
  totalPnlUsd: number;
  /** Total P&L as a percent of total cost, or null when cost is zero. */
  totalPnlPct: number | null;
  /** Holdings the price lookup couldn't value. */
  unpriced: number;
}

/**
 * Value a holdings book against a `coinId → priceUsd` lookup. Unpriced holdings
 * still appear (with null value) but don't distort the totals or allocation.
 */
export function computePortfolio(
  holdings: Holding[],
  priceById: Record<string, number | undefined>,
): PortfolioSummary {
  const priced = holdings.map((h) => {
    const price = priceById[h.coinId];
    const priceUsd = typeof price === 'number' && Number.isFinite(price) ? price : null;
    const costUsd = h.amount * h.avgCostUsd;
    const valueUsd = priceUsd !== null ? h.amount * priceUsd : null;
    const pnlUsd = valueUsd !== null ? valueUsd - costUsd : null;
    return { h, priceUsd, costUsd, valueUsd, pnlUsd };
  });

  const totalValueUsd = priced.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
  const totalCostUsd = priced.reduce((s, p) => s + p.costUsd, 0);
  const totalPnlUsd = totalValueUsd - totalCostUsd;

  const rows: PortfolioRow[] = priced.map((p) => ({
    coinId: p.h.coinId,
    symbol: p.h.symbol,
    name: p.h.name,
    amount: p.h.amount,
    avgCostUsd: p.h.avgCostUsd,
    priceUsd: p.priceUsd,
    valueUsd: p.valueUsd,
    costUsd: p.costUsd,
    pnlUsd: p.pnlUsd,
    pnlPct: p.valueUsd !== null && p.costUsd > 0 ? (p.pnlUsd! / p.costUsd) * 100 : null,
    allocationPct:
      totalValueUsd > 0 && p.valueUsd !== null ? (p.valueUsd / totalValueUsd) * 100 : 0,
  }));
  // Biggest position first; unpriced sink to the bottom.
  rows.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

  return {
    rows,
    totalValueUsd,
    totalCostUsd,
    totalPnlUsd,
    totalPnlPct: totalCostUsd > 0 ? (totalPnlUsd / totalCostUsd) * 100 : null,
    unpriced: rows.filter((r) => r.valueUsd === null).length,
  };
}

// ── kokintrader v1 — lot-accurate engines (the pivot) ────────────────────────
// These operate on the new TaxLot ledger + types/Holding. The aggregate
// computePortfolio above retires once the app shell swaps over to them.
export { disposeLots } from './costbasis';
export type { DisposalResult } from './costbasis';
export { holdingsFromLots } from './holdings';
export { computeAllocation } from './allocation';
export { computeRebalancePlan } from './rebalance';
export { summarizeDisposals } from './tax';
export type { TaxSummary } from './tax';
