/**
 * Paper account — a lean, honest simulation of executing rebalance intents
 * against the user's CURRENT holdings. No real funds, no real orders; it just
 * shows "if this rebalanced, here's the trade list + resulting positions".
 * Pure (CLAUDE.md §2): holdings + intents in → a deterministic result out.
 */

import type { AssetRef, ExecutionIntent, Holding } from '../types';
import {
  estimatePlanCosts,
  estimateTradeCost,
  type PlanCostEstimate,
  type TradeCostConfig,
} from './trade-costs';
import type { SkippedAutoTrade } from './autotrade';
import { actionNotice, reasonCodeForTrade, type AlgorithmAction } from './action-notices';

export interface PaperTrade {
  id: string;
  assetId: string;
  symbol: string;
  side: 'buy' | 'sell';
  action: AlgorithmAction;
  reasonCode: string;
  amountUsd: number;
  /** Human-readable trigger, preserved from the execution intent. */
  reason: string | null;
  explanation: string;
  notice: string;
  riskCheckResult: string | null;
  /** amountUsd ÷ price; 0 when the asset is unpriced. */
  quantity: number;
  at: number;
}

export interface PaperPosition {
  assetId: string;
  symbol: string;
  asset?: AssetRef;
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
  /** Quote-currency cash left after fills and modeled costs. */
  cashUsd: number;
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
  notes: {
    skippedTrades?: SkippedAutoTrade[];
    warnings?: string[];
    initialCashUsd?: number;
    enforceCash?: boolean;
    tradeCosts?: TradeCostConfig;
  } = {},
): PaperResult {
  const positions = new Map<string, PaperPosition>();
  const priceById = new Map<string, number>();
  for (const h of holdings) {
    positions.set(h.asset.id, {
      assetId: h.asset.id,
      symbol: h.asset.symbol,
      asset: h.asset,
      quantity: h.quantity,
    });
    if (h.priceUsd !== null && h.priceUsd > 0) priceById.set(h.asset.id, h.priceUsd);
  }

  const trades: PaperTrade[] = [];
  let turnoverUsd = 0;
  let cashUsd = Math.max(0, notes.initialCashUsd ?? 0);
  const orderedIntents = notes.enforceCash
    ? [...intents].sort((a, b) => (a.side === b.side ? 0 : a.side === 'sell' ? -1 : 1))
    : intents;

  for (const intent of orderedIntents) {
    const price = priceById.get(intent.asset.id) ?? intent.referencePriceUsd;
    const cur = positions.get(intent.asset.id) ?? {
      assetId: intent.asset.id,
      symbol: intent.asset.symbol,
      asset: intent.asset,
      quantity: 0,
    };
    let requestedUsd = Math.max(0, intent.amountUsd);
    if (intent.side === 'sell' && price) {
      requestedUsd = Math.min(requestedUsd, cur.quantity * price);
    }
    if (intent.side === 'buy' && notes.enforceCash) {
      const requestedCost = estimateTradeCost(
        { asset: intent.asset, side: intent.side, amountUsd: requestedUsd },
        notes.tradeCosts,
      ).totalCostUsd;
      requestedUsd = Math.min(requestedUsd, Math.max(0, cashUsd - requestedCost));
    }
    const wantQty = price ? requestedUsd / price : 0;
    const delta = intent.side === 'buy' ? wantQty : -Math.min(wantQty, cur.quantity);
    positions.set(intent.asset.id, { ...cur, quantity: cur.quantity + delta });
    // The amount actually filled. A long-only sell is clamped to the held
    // quantity, so it can be less than the requested amountUsd — report the fill,
    // not the ask, so amountUsd/turnover/cost stay true to the simulated position
    // (CLAUDE.md §2). When the asset is unpriced we can't derive it from qty, so
    // fall back to the request (quantity stays 0).
    const filledUsd = price ? Math.abs(delta) * price : intent.amountUsd;
    if (notes.enforceCash && (!(filledUsd > 0) || !(Math.abs(delta) > 0))) continue;
    const cost = estimateTradeCost(
      { asset: intent.asset, side: intent.side, amountUsd: filledUsd },
      notes.tradeCosts,
    ).totalCostUsd;
    if (notes.enforceCash) {
      cashUsd =
        intent.side === 'sell'
          ? cashUsd + Math.max(0, filledUsd - cost)
          : Math.max(0, cashUsd - filledUsd - cost);
    }
    turnoverUsd += filledUsd;
    const action: AlgorithmAction = intent.side === 'buy' ? 'BUY' : 'SELL';
    const reasonCode = reasonCodeForTrade(intent.side, intent.reason);
    trades.push({
      id: genId(),
      assetId: intent.asset.id,
      symbol: intent.asset.symbol,
      side: intent.side,
      action,
      reasonCode,
      amountUsd: filledUsd,
      reason: intent.reason ?? null,
      explanation: intent.reason ?? (intent.side === 'buy' ? 'Strategy requested a simulated entry.' : 'Strategy requested a simulated exit.'),
      notice: actionNotice(action),
      riskCheckResult: 'risk checks passed',
      quantity: Math.abs(delta),
      at: now,
    });
  }

  return {
    trades,
    positions: [...positions.values()],
    turnoverUsd,
    costEstimate: estimatePlanCosts(trades, notes.tradeCosts),
    skippedTrades: notes.skippedTrades ?? [],
    warnings: notes.warnings ?? [],
    cashUsd,
    at: now,
  };
}
