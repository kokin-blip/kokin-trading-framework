/**
 * Auto-trade activation — the v1→v2 seam. kokincrypto is a tracker by default
 * (mode 'off', never trades). 'paper' SIMULATES automated rebalancing so the
 * user can see what it would do, risk-free. 'live' is reserved and HARD-DISABLED
 * in this build — {@link canExecute} never returns true for it. Real execution
 * is a separate, explicitly-authorized, evidence-gated future build.
 *
 * Pure (CLAUDE.md §2): the decision source is the existing rebalance rule.
 */

import type { AllocationPolicy, ExecutionIntent, Holding } from '../types';
import { computeRebalancePlan, isStablecoin } from '../portfolio';
import {
  DEFAULT_TRADE_COST_CONFIG,
  GUARD_TRADE_COST_CONFIG,
  estimatePlanCosts,
  estimateTradeCost,
  type PlanCostEstimate,
} from './trade-costs';

export type AutoTradeMode = 'off' | 'paper' | 'live';

// Independent future-live gates. These are intentionally compile-time false in
// this release; no Coinbase order adapter exists behind them.
export const LIVE_TRADING_COMPILED = false as const;
export const LIVE_TRADING_ENVIRONMENT_ENABLED = false as const;
export const LIVE_TRADING_USER_ENABLED = false as const;
export const LIVE_TRADING_EVIDENCE_APPROVED = false as const;

export function liveTradingUnlocked(): boolean {
  return (
    LIVE_TRADING_COMPILED &&
    LIVE_TRADING_ENVIRONMENT_ENABLED &&
    LIVE_TRADING_USER_ENABLED &&
    LIVE_TRADING_EVIDENCE_APPROVED
  );
}

export interface AutoTradeGuardrails {
  /** Drop moves smaller than this to avoid churn. */
  minTradeUsd: number;
  /** Block the full run when turnover exceeds this share of portfolio value. */
  maxTurnoverPct: number;
  /** Drop individual moves whose estimated cost exceeds this percent of trade size. */
  maxTradeCostPct: number;
  /** Keep only the largest N moves in one automation cycle. */
  maxTrades: number;
  /**
   * Hard per-trade notional cap (USD). A larger move is CLAMPED down to it — the
   * §6 "per-trade cap … enforced in code". Undefined = no cap.
   */
  maxTradeUsd?: number;
  /**
   * Post-trade position ceiling as a share of portfolio value [0..1]. A buy that
   * would push a single asset above it is skipped. Undefined = no ceiling.
   */
  maxPositionPct?: number;
  /**
   * Total-at-risk ceiling as a share of portfolio value [0..1] — caps aggregate
   * non-cash exposure after buys (the §6 "total-at-risk cap"). Undefined = no cap.
   */
  maxTotalAtRiskPct?: number;
  /** Optional hard block reason, e.g. drawdown limit. */
  blockReason?: string;
}

export interface SkippedAutoTrade {
  assetId: string;
  symbol: string;
  side: 'buy' | 'sell';
  amountUsd: number;
  reason: string;
}

export interface GuardedAutoRebalance {
  intents: ExecutionIntent[];
  skippedTrades: SkippedAutoTrade[];
  warnings: string[];
  turnoverUsd: number;
  portfolioValueUsd: number;
  costEstimate: PlanCostEstimate;
}

export const DEFAULT_AUTO_TRADE_GUARDRAILS: AutoTradeGuardrails = {
  minTradeUsd: DEFAULT_TRADE_COST_CONFIG.minUsefulTradeUsd,
  maxTurnoverPct: 0.35,
  maxTradeCostPct: 1.25,
  maxTrades: 8,
};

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
    reason: t.reason,
    urgency: 'passive',
  }));
}

function portfolioValue(holdings: Holding[]): number {
  return holdings.reduce((sum, h) => sum + Math.max(0, h.valueUsd ?? 0), 0);
}

/** Non-cash exposure: portfolio value held in anything but stablecoins. */
function atRiskValue(holdings: Holding[]): number {
  return holdings.reduce(
    (sum, h) => sum + (isStablecoin(h.asset) ? 0 : Math.max(0, h.valueUsd ?? 0)),
    0,
  );
}

function valueByAsset(holdings: Holding[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of holdings) m.set(h.asset.id, Math.max(0, h.valueUsd ?? 0));
  return m;
}

function skip(intent: ExecutionIntent, reason: string): SkippedAutoTrade {
  return {
    assetId: intent.asset.id,
    symbol: intent.asset.symbol,
    side: intent.side,
    amountUsd: intent.amountUsd,
    reason,
  };
}

/**
 * Apply paper-auto guardrails before simulation. The safest failure mode is to
 * return fewer intents, or none, plus human-readable warnings.
 */
export function applyAutoTradeGuardrails(
  intents: ExecutionIntent[],
  holdings: Holding[],
  guardrails: AutoTradeGuardrails = DEFAULT_AUTO_TRADE_GUARDRAILS,
): GuardedAutoRebalance {
  const warnings: string[] = [];
  const skippedTrades: SkippedAutoTrade[] = [];
  let kept: ExecutionIntent[] = [];
  const value = portfolioValue(holdings);
  const heldValue = valueByAsset(holdings);

  if (guardrails.blockReason) {
    return {
      intents: [],
      skippedTrades: intents.map((intent) => skip(intent, guardrails.blockReason!)),
      warnings: [`Auto-trade stood down: ${guardrails.blockReason}.`],
      turnoverUsd: 0,
      portfolioValueUsd: value,
      costEstimate: estimatePlanCosts([]),
    };
  }

  for (const raw of intents) {
    // Per-trade cap: clamp an oversized move down rather than dropping it.
    const clampedUsd =
      guardrails.maxTradeUsd != null ? Math.min(raw.amountUsd, guardrails.maxTradeUsd) : raw.amountUsd;
    const intent: ExecutionIntent = clampedUsd === raw.amountUsd ? raw : { ...raw, amountUsd: clampedUsd };

    if (intent.amountUsd < guardrails.minTradeUsd) {
      skippedTrades.push(skip(intent, `below $${guardrails.minTradeUsd.toFixed(0)} minimum trade size`));
      continue;
    }
    // Cost check uses the pessimistic, size-aware guard cost model so this actually
    // bites large orders (the base model's cost% is flat).
    const costPct = estimateTradeCost(intent, GUARD_TRADE_COST_CONFIG).totalCostPct;
    if (costPct > guardrails.maxTradeCostPct) {
      skippedTrades.push(skip(intent, `estimated cost ${costPct.toFixed(2)}% is too high`));
      continue;
    }
    // Per-position ceiling: refuse a buy that would over-concentrate one asset.
    if (
      intent.side === 'buy' &&
      guardrails.maxPositionPct != null &&
      value > 0 &&
      (heldValue.get(intent.asset.id) ?? 0) + intent.amountUsd > guardrails.maxPositionPct * value
    ) {
      skippedTrades.push(
        skip(intent, `would push ${intent.asset.symbol} past the ${(guardrails.maxPositionPct * 100).toFixed(0)}% position cap`),
      );
      continue;
    }
    kept.push(intent);
  }

  // Total-at-risk ceiling: admit buys (largest first) until aggregate non-cash
  // exposure would breach the cap; sells free headroom. Sells are always kept.
  if (guardrails.maxTotalAtRiskPct != null && value > 0) {
    const sells = kept.filter((i) => i.side === 'sell');
    const buys = kept.filter((i) => i.side === 'buy').sort((a, b) => b.amountUsd - a.amountUsd);
    const sellTotal = sells.reduce((s, i) => s + i.amountUsd, 0);
    let headroom = guardrails.maxTotalAtRiskPct * value - atRiskValue(holdings) + sellTotal;
    const admittedBuys: ExecutionIntent[] = [];
    for (const buy of buys) {
      if (buy.amountUsd <= headroom + 1e-9) {
        admittedBuys.push(buy);
        headroom -= buy.amountUsd;
      } else {
        skippedTrades.push(
          skip(buy, `would exceed the ${(guardrails.maxTotalAtRiskPct * 100).toFixed(0)}% total-at-risk cap`),
        );
      }
    }
    kept = [...sells, ...admittedBuys];
  }

  kept.sort((a, b) => b.amountUsd - a.amountUsd);
  const sized = kept.slice(0, guardrails.maxTrades);
  for (const extra of kept.slice(guardrails.maxTrades)) {
    skippedTrades.push(skip(extra, `above ${guardrails.maxTrades} trades per run`));
  }

  const guardedCosts = estimatePlanCosts(sized);
  if (value > 0 && guardedCosts.turnoverUsd > value * guardrails.maxTurnoverPct) {
    warnings.push(
      `Auto-trade stood down: ${guardedCosts.costPctOfTurnover.toFixed(2)}% estimated cost and ${((guardedCosts.turnoverUsd / value) * 100).toFixed(1)}% turnover exceeds the ${(guardrails.maxTurnoverPct * 100).toFixed(0)}% guardrail.`,
    );
    return {
      intents: [],
      skippedTrades: [
        ...skippedTrades,
        ...sized.map((intent) => skip(intent, `turnover exceeds ${(guardrails.maxTurnoverPct * 100).toFixed(0)}% per run`)),
      ],
      warnings,
      turnoverUsd: 0,
      portfolioValueUsd: value,
      costEstimate: estimatePlanCosts([]),
    };
  }

  if (skippedTrades.length > 0) {
    warnings.push(`${skippedTrades.length} auto-trade move${skippedTrades.length === 1 ? '' : 's'} skipped by guardrails.`);
  }

  return {
    intents: sized,
    skippedTrades,
    warnings,
    turnoverUsd: guardedCosts.turnoverUsd,
    portfolioValueUsd: value,
    costEstimate: guardedCosts,
  };
}
