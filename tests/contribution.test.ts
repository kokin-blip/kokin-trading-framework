import { describe, expect, it } from 'vitest';
import { planContribution, type ContributionPlanInput } from '../src/core/portfolio/contribution';

const NO_COST = { feeBps: 0, spreadBps: 0, slippageBps: 0, minUsefulTradeUsd: 25 };

function input(over: Partial<ContributionPlanInput> = {}): ContributionPlanInput {
  return {
    budgetUsd: 50,
    cadence: 'weekly',
    targets: [
      { assetId: 'BTC', weight: 0.6 },
      { assetId: 'ETH', weight: 0.4 },
    ],
    holdings: [],
    costs: NO_COST,
    ...over,
  };
}

describe('planContribution', () => {
  it('returns null for a non-positive budget or empty targets', () => {
    expect(planContribution(input({ budgetUsd: 0 }))).toBeNull();
    expect(planContribution(input({ budgetUsd: -5 }))).toBeNull();
    expect(planContribution(input({ targets: [] }))).toBeNull();
  });

  it('batches a small budget up to the minimum useful trade', () => {
    const plan = planContribution(input({ budgetUsd: 10 }))!;
    // $10/week under a $25 minimum → buy every 3 weeks, $30 per buy.
    expect(plan.batchEveryPeriods).toBe(3);
    expect(plan.buyAmountUsd).toBe(30);
    expect(plan.batchingNote).toContain('every 3 periods');
    expect(plan.upcomingBuys[0]!.period).toBe(3);
  });

  it('does not batch a budget already above the minimum', () => {
    const plan = planContribution(input({ budgetUsd: 50 }))!;
    expect(plan.batchEveryPeriods).toBe(1);
    expect(plan.buyAmountUsd).toBe(50);
  });

  it('drift-corrects: buys flow to the most underweight target first', () => {
    // BTC is already way overweight — the first buys should all be ETH.
    const plan = planContribution(
      input({
        holdings: [
          { assetId: 'BTC', valueUsd: 900 },
          { assetId: 'ETH', valueUsd: 100 },
        ],
      }),
    )!;
    expect(plan.upcomingBuys[0]!.assetId).toBe('ETH');
    expect(plan.upcomingBuys[1]!.assetId).toBe('ETH');
  });

  it('from an empty book, buys alternate toward the target mix', () => {
    const plan = planContribution(input({ budgetUsd: 100 }))!;
    const first = plan.upcomingBuys.slice(0, 5).map((b) => b.assetId);
    // 60/40 targets: BTC first, then keeps both near target (BTC appears more).
    expect(first[0]).toBe('BTC');
    expect(new Set(first)).toEqual(new Set(['BTC', 'ETH']));
    const btcCount = first.filter((a) => a === 'BTC').length;
    expect(btcCount).toBeGreaterThan(first.length - btcCount - 1);
  });

  it('0% scenario is arithmetic: start + contributions (no costs)', () => {
    const plan = planContribution(
      input({ budgetUsd: 100, holdings: [{ assetId: 'BTC', valueUsd: 500 }] }),
    )!;
    const zero = plan.projections.find((p) => p.annualReturnPct === 0)!;
    expect(zero.value1yUsd).toBeCloseTo(500 + 100 * 52, 6);
    expect(zero.value5yUsd).toBeCloseTo(500 + 100 * 52 * 5, 6);
  });

  it('positive scenarios compound above the contribution baseline', () => {
    const plan = planContribution(
      input({ scenarios: [{ label: 'Historical mix', annualReturnPct: 12 }] }),
    )!;
    const grow = plan.projections.find((p) => p.label === 'Historical mix')!;
    expect(grow.value5yUsd).toBeGreaterThan(plan.contributed5yUsd);
    // Insane scenario inputs get clamped to a sane band.
    const wild = planContribution(input({ scenarios: [{ label: 'x', annualReturnPct: 500 }] }))!;
    expect(wild.projections.find((p) => p.label === 'x')!.annualReturnPct).toBe(60);
  });

  it('charges costs: annual cost scales with buys per year and reduces projections', () => {
    const costly = { feeBps: 60, spreadBps: 10, slippageBps: 15, minUsefulTradeUsd: 25 };
    const plan = planContribution(input({ budgetUsd: 50, costs: costly }))!;
    expect(plan.estAnnualCostUsd).toBeGreaterThan(0);
    expect(plan.estAnnualCostPct).toBeCloseTo(0.85, 1); // 85bps round-trip
    const free = planContribution(input({ budgetUsd: 50 }))!;
    const p = plan.projections.find((x) => x.annualReturnPct === 0)!;
    const f = free.projections.find((x) => x.annualReturnPct === 0)!;
    expect(p.value1yUsd).toBeLessThan(f.value1yUsd);
  });

  it('monthly cadence uses 12 periods per year', () => {
    const plan = planContribution(input({ cadence: 'monthly', budgetUsd: 100 }))!;
    expect(plan.periodsPerYear).toBe(12);
    expect(plan.contributed1yUsd).toBe(1200);
  });
});
