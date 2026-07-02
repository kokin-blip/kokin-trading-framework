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
import { computeRebalancePlan } from '../portfolio';
import { DEFAULT_TRADE_COST_CONFIG, estimatePlanCosts, type PlanCostEstimate } from './trade-costs';

export type AutoTradeMode = 'off' | 'paper' | 'live';

export interface AutoTradeGuardrails {
  /** Drop moves smaller than this to avoid churn. */
  minTradeUsd: number;
  /** Block the full run when turnover exceeds this share of portfolio value. */
  maxTurnoverPct: number;
  /** Drop individual moves whose estimated cost exceeds this percent of trade size. */
  maxTradeCostPct: number;
  /** Keep only the largest N moves in one automation cycle. */
  maxTrades: number;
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
  const kept: ExecutionIntent[] = [];
  const value = portfolioValue(holdings);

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

  const costs = estimatePlanCosts(intents);

  for (const intent of intents) {
    const cost = costs.trades.find((t) => t.assetId === intent.asset.id && t.side === intent.side);
    if (intent.amountUsd < guardrails.minTradeUsd) {
      skippedTrades.push(skip(intent, `below $${guardrails.minTradeUsd.toFixed(0)} minimum trade size`));
      continue;
    }
    if (cost && cost.totalCostPct > guardrails.maxTradeCostPct) {
      skippedTrades.push(skip(intent, `estimated cost ${cost.totalCostPct.toFixed(2)}% is too high`));
      continue;
    }
    kept.push(intent);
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
