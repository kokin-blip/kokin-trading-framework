/**
 * Paper account — a lean, honest simulation of executing rebalance intents
 * against the user's CURRENT holdings. No real funds, no real orders; it just
 * shows "if this rebalanced, here's the trade list + resulting positions".
 * Pure (CLAUDE.md §2): holdings + intents in → a deterministic result out.
 */

import type { ExecutionIntent, Holding } from '../types';
import { estimatePlanCosts, type PlanCostEstimate } from './trade-costs';
import type { SkippedAutoTrade } from './autotrade';

export interface PaperTrade {
  id: string;
  assetId: string;
  symbol: string;
  side: 'buy' | 'sell';
  amountUsd: number;
  /** amountUsd ÷ price; 0 when the asset is unpriced. */
  quantity: number;
  at: number;
}

export interface PaperPosition {
  assetId: string;
  symbol: string;
  quantity: number;
}

export interface PaperResult {
  trades: PaperTrade[];
  positions: PaperPosition[];
  /** Σ |amountUsd| moved. */
  turnoverUsd: number;
  /** Conservative estimate of fees/spread/slippage for the paper trades. */
  costEstimate: PlanCostEstimate;
  /** Proposed moves the paper auto-trader refused to simulate. */
  skippedTrades: SkippedAutoTrade[];
  warnings: string[];
  at: number;
}

/**
 * Simulate applying `intents` to the positions implied by `holdings`. Long-only:
 * a sell is clamped to the held quantity. Returns the trade log + resulting
 * positions; never mutates inputs.
 */
export function simulateRebalance(
  holdings: Holding[],
  intents: ExecutionIntent[],
  now: number,
  genId: () => string,
  notes: { skippedTrades?: SkippedAutoTrade[]; warnings?: string[] } = {},
): PaperResult {
  const positions = new Map<string, PaperPosition>();
  const priceById = new Map<string, number>();
  for (const h of holdings) {
    positions.set(h.asset.id, {
      assetId: h.asset.id,
      symbol: h.asset.symbol,
      quantity: h.quantity,
    });
    if (h.priceUsd !== null && h.priceUsd > 0) priceById.set(h.asset.id, h.priceUsd);
  }

  const trades: PaperTrade[] = [];
  let turnoverUsd = 0;

  for (const intent of intents) {
    const price = priceById.get(intent.asset.id);
    const wantQty = price ? intent.amountUsd / price : 0;
    const cur = positions.get(intent.asset.id) ?? {
      assetId: intent.asset.id,
      symbol: intent.asset.symbol,
      quantity: 0,
    };
    const delta = intent.side === 'buy' ? wantQty : -Math.min(wantQty, cur.quantity);
    positions.set(intent.asset.id, { ...cur, quantity: cur.quantity + delta });
    turnoverUsd += intent.amountUsd;
    trades.push({
      id: genId(),
      assetId: intent.asset.id,
      symbol: intent.asset.symbol,
      side: intent.side,
      amountUsd: intent.amountUsd,
      quantity: Math.abs(delta),
      at: now,
    });
  }

  return {
    trades,
    positions: [...positions.values()],
    turnoverUsd,
    costEstimate: estimatePlanCosts(trades),
    skippedTrades: notes.skippedTrades ?? [],
    warnings: notes.warnings ?? [],
    at: now,
  };
}
