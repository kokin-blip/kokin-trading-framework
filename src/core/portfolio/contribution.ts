/**
 * Contribution planner ("Grow") — the profitability lever for small accounts.
 * Pure (CLAUDE.md §2).
 *
 * The reality check's finding, turned into an action plan: below a few hundred
 * dollars, fees and trade minimums dominate any strategy choice — what grows a
 * small account is REGULAR CONTRIBUTIONS, deployed without being eaten by
 * friction. This planner takes a per-period budget and produces:
 *
 *  - **fee-aware batching**: if one period's budget is below the minimum useful
 *    trade, accumulate and buy every N periods instead (one $30 buy beats
 *    three $10 buys that each drown in spread);
 *  - **drift-correcting buys**: each buy goes to the CURRENTLY most-underweight
 *    target, so new money rebalances the portfolio for free — no taxable sells;
 *  - **honest projections**: future value of the contribution stream under a 0%
 *    scenario (arithmetic certainty) and historical-return scenarios that are
 *    clearly labeled illustrations, never promises.
 *
 * Planning + estimates only. Nothing here executes anything.
 */

import {
  estimateTurnoverCostUsd,
  DEFAULT_TRADE_COST_CONFIG,
  type TradeCostConfig,
} from '../execution/trade-costs';

export type ContributionCadence = 'weekly' | 'biweekly' | 'monthly';

export const PERIODS_PER_YEAR: Record<ContributionCadence, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
};

export interface ContributionPlanInput {
  /** Money added per cadence period, USD. */
  budgetUsd: number;
  cadence: ContributionCadence;
  /** Allocation targets (weights normalized internally). */
  targets: { assetId: string; weight: number }[];
  /** Current live holdings values (real book). */
  holdings: { assetId: string; valueUsd: number }[];
  costs?: TradeCostConfig;
  /**
   * Historical annualized-return scenarios (%), e.g. buy-and-hold and the
   * scoreboard leader. Labeled illustrations; a 0% row is always added.
   */
  scenarios?: { label: string; annualReturnPct: number }[];
}

export interface PlannedBuy {
  /** 1-based contribution period in which this buy executes. */
  period: number;
  assetId: string;
  amountUsd: number;
  estCostUsd: number;
  estCostPct: number;
}

export interface ContributionProjection {
  label: string;
  annualReturnPct: number;
  value1yUsd: number;
  value3yUsd: number;
  value5yUsd: number;
}

export interface ContributionPlan {
  budgetUsd: number;
  cadence: ContributionCadence;
  periodsPerYear: number;
  /** Buy every N periods (1 = every contribution; >1 = batched small budget). */
  batchEveryPeriods: number;
  /** Dollars per executed buy after batching. */
  buyAmountUsd: number;
  /** Plain-language reason for the batching decision. */
  batchingNote: string;
  /** The next few planned buys, drift-correcting toward targets. */
  upcomingBuys: PlannedBuy[];
  /** Estimated all-in cost of a year of contributions. */
  estAnnualCostUsd: number;
  /** …as a percent of a year of contributions. */
  estAnnualCostPct: number;
  /** Contributions alone (no growth) after 1/3/5 years — the honest baseline. */
  contributed1yUsd: number;
  contributed3yUsd: number;
  contributed5yUsd: number;
  /** FV projections including the current book, net of estimated buy costs. */
  projections: ContributionProjection[];
}

function normalizeTargets(
  targets: { assetId: string; weight: number }[],
): { assetId: string; weight: number }[] {
  const clean = targets
    .map((t) => ({ assetId: t.assetId, weight: Math.max(0, t.weight) }))
    .filter((t) => t.assetId && t.weight > 0);
  const sum = clean.reduce((s, t) => s + t.weight, 0);
  return sum > 0 ? clean.map((t) => ({ assetId: t.assetId, weight: t.weight / sum })) : [];
}

/** Future value of `start` plus a level contribution stream at `annualPct`, net of `costPct` per buy. */
function futureValue(
  startUsd: number,
  contributionUsd: number,
  periodsPerYear: number,
  years: number,
  annualPct: number,
  costPct: number,
): number {
  const n = Math.round(periodsPerYear * years);
  const net = contributionUsd * (1 - costPct / 100);
  const rp = Math.pow(1 + annualPct / 100, 1 / periodsPerYear) - 1;
  if (Math.abs(rp) < 1e-12) return startUsd + net * n;
  return startUsd * Math.pow(1 + rp, n) + net * ((Math.pow(1 + rp, n) - 1) / rp);
}

/**
 * Build the plan. Returns null when the budget is not positive or there are no
 * usable targets (the caller supplies holdings-derived fallback targets).
 */
export function planContribution(input: ContributionPlanInput): ContributionPlan | null {
  const budget = Number(input.budgetUsd);
  if (!Number.isFinite(budget) || budget <= 0) return null;
  const targets = normalizeTargets(input.targets);
  if (targets.length === 0) return null;
  const costs = input.costs ?? DEFAULT_TRADE_COST_CONFIG;
  const periodsPerYear = PERIODS_PER_YEAR[input.cadence];

  // Fee-aware batching: never place a buy under the minimum useful trade.
  const minUseful = Math.max(1, costs.minUsefulTradeUsd);
  const batchEveryPeriods = budget >= minUseful ? 1 : Math.ceil(minUseful / budget);
  const buyAmountUsd = budget * batchEveryPeriods;
  const batchingNote =
    batchEveryPeriods === 1
      ? `Each ${input.cadence} contribution is large enough to buy right away.`
      : `$${budget.toFixed(0)} per ${input.cadence.replace('ly', '')} is under the ~$${minUseful.toFixed(0)} minimum useful trade — accumulate and buy every ${batchEveryPeriods} periods ($${buyAmountUsd.toFixed(0)} per buy) so fees and spread don't eat the contribution.`;

  // Drift-correcting schedule: simulate the next few buys, each one going to
  // the target that is most underweight at that moment (prices held constant —
  // this is a schedule illustration, not a forecast).
  const values = new Map<string, number>();
  for (const t of targets) values.set(t.assetId, 0);
  for (const h of input.holdings) {
    if (values.has(h.assetId)) values.set(h.assetId, Math.max(0, h.valueUsd));
    // Held assets outside the targets still count toward total value.
  }
  const offTargetValue = input.holdings
    .filter((h) => !values.has(h.assetId))
    .reduce((s, h) => s + Math.max(0, h.valueUsd), 0);

  const upcomingBuys: PlannedBuy[] = [];
  const buysToPlan = 6;
  for (let b = 0; b < buysToPlan; b++) {
    const total = [...values.values()].reduce((s, v) => s + v, 0) + offTargetValue + buyAmountUsd;
    let best: { assetId: string; gap: number } | null = null;
    for (const t of targets) {
      const gap = t.weight * total - (values.get(t.assetId) ?? 0);
      if (!best || gap > best.gap) best = { assetId: t.assetId, gap };
    }
    if (!best) break;
    const estCostUsd = estimateTurnoverCostUsd(buyAmountUsd, costs);
    upcomingBuys.push({
      period: (b + 1) * batchEveryPeriods,
      assetId: best.assetId,
      amountUsd: buyAmountUsd,
      estCostUsd,
      estCostPct: buyAmountUsd > 0 ? (estCostUsd / buyAmountUsd) * 100 : 0,
    });
    values.set(best.assetId, (values.get(best.assetId) ?? 0) + buyAmountUsd - estCostUsd);
  }

  const buysPerYear = periodsPerYear / batchEveryPeriods;
  const estCostPerBuy = upcomingBuys[0]?.estCostUsd ?? estimateTurnoverCostUsd(buyAmountUsd, costs);
  const estAnnualCostUsd = estCostPerBuy * buysPerYear;
  const annualContributionUsd = budget * periodsPerYear;
  const estAnnualCostPct = annualContributionUsd > 0 ? (estAnnualCostUsd / annualContributionUsd) * 100 : 0;

  const startUsd =
    input.holdings.reduce((s, h) => s + Math.max(0, h.valueUsd), 0);
  const costPct = buyAmountUsd > 0 ? (estCostPerBuy / buyAmountUsd) * 100 : 0;
  const scenarios = [
    { label: 'No growth (contributions only)', annualReturnPct: 0 },
    ...(input.scenarios ?? [])
      .filter((s) => Number.isFinite(s.annualReturnPct))
      .map((s) => ({ label: s.label, annualReturnPct: Math.max(-50, Math.min(60, s.annualReturnPct)) })),
  ];
  const projections: ContributionProjection[] = scenarios.map((s) => ({
    label: s.label,
    annualReturnPct: s.annualReturnPct,
    value1yUsd: futureValue(startUsd, budget, periodsPerYear, 1, s.annualReturnPct, costPct),
    value3yUsd: futureValue(startUsd, budget, periodsPerYear, 3, s.annualReturnPct, costPct),
    value5yUsd: futureValue(startUsd, budget, periodsPerYear, 5, s.annualReturnPct, costPct),
  }));

  return {
    budgetUsd: budget,
    cadence: input.cadence,
    periodsPerYear,
    batchEveryPeriods,
    buyAmountUsd,
    batchingNote,
    upcomingBuys,
    estAnnualCostUsd,
    estAnnualCostPct,
    contributed1yUsd: annualContributionUsd,
    contributed3yUsd: annualContributionUsd * 3,
    contributed5yUsd: annualContributionUsd * 5,
    projections,
  };
}
