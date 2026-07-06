import { describe, expect, it } from 'vitest';
import { applyAutoTradeGuardrails, canExecute, planAutoRebalance } from '../src/core/execution/autotrade';
import { simulateRebalance } from '../src/core/execution/paper-account';
import type { AllocationPolicy, AssetRef, Holding } from '../src/core/types';

const NOW = 1_700_000_000_000;

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}
function holding(id: string, quantity: number, priceUsd: number | null): Holding {
  const valueUsd = priceUsd !== null ? quantity * priceUsd : null;
  return {
    asset: asset(id),
    quantity,
    avgCostUsd: priceUsd ?? 0,
    priceUsd,
    valueUsd,
    unrealizedPnlUsd: 0,
    unrealizedPnlPct: 0,
  };
}

describe('canExecute', () => {
  it('only executes in paper mode with the kill switch off', () => {
    expect(canExecute('paper', false)).toBe(true);
    expect(canExecute('paper', true)).toBe(false);
    expect(canExecute('off', false)).toBe(false);
    expect(canExecute('live', false)).toBe(false); // live is hard-disabled
  });
});

describe('planAutoRebalance', () => {
  const policy: AllocationPolicy = {
    targets: [
      { assetId: 'BTC', weight: 0.5 },
      { assetId: 'ETH', weight: 0.5 },
    ],
    rebalanceBandPct: 5,
  };

  it('emits passive rebalance intents for holdings past the band', () => {
    // BTC 90% / ETH 10% vs 50/50 → sell BTC, buy ETH.
    const holdings = [holding('BTC', 9, 1000), holding('ETH', 1, 1000)];
    const intents = planAutoRebalance(holdings, policy, NOW);
    expect(intents.length).toBe(2);
    for (const i of intents) {
      expect(i.origin).toBe('rebalance');
      expect(i.urgency).toBe('passive');
    }
    expect(intents.find((i) => i.asset.id === 'BTC')!.side).toBe('sell');
    expect(intents.find((i) => i.asset.id === 'ETH')!.side).toBe('buy');
  });

  it('emits nothing when holdings are within band', () => {
    const holdings = [holding('BTC', 5, 1000), holding('ETH', 5, 1000)];
    expect(planAutoRebalance(holdings, policy, NOW)).toEqual([]);
  });
});

describe('applyAutoTradeGuardrails', () => {
  it('skips trades below the minimum size', () => {
    const intents = [
      { asset: asset('BTC'), side: 'buy' as const, amountUsd: 10, origin: 'rebalance' as const, urgency: 'passive' as const },
      { asset: asset('ETH'), side: 'buy' as const, amountUsd: 100, origin: 'rebalance' as const, urgency: 'passive' as const },
    ];
    const guarded = applyAutoTradeGuardrails(intents, [holding('BTC', 1, 1000), holding('ETH', 1, 1000)]);

    expect(guarded.intents.map((i) => i.asset.id)).toEqual(['ETH']);
    expect(guarded.skippedTrades).toHaveLength(1);
    expect(guarded.skippedTrades[0]!.reason).toContain('minimum trade size');
    expect(guarded.warnings[0]).toContain('skipped');
  });

  it('blocks the run when turnover exceeds the per-run cap', () => {
    const intents = [
      { asset: asset('BTC'), side: 'sell' as const, amountUsd: 900, origin: 'rebalance' as const, urgency: 'passive' as const },
    ];
    const guarded = applyAutoTradeGuardrails(intents, [holding('BTC', 1, 1000)], {
      minTradeUsd: 25,
      maxTurnoverPct: 0.5,
      maxTradeCostPct: 2,
      maxTrades: 8,
    });

    expect(guarded.intents).toEqual([]);
    expect(guarded.skippedTrades[0]!.reason).toContain('turnover exceeds');
    expect(guarded.warnings[0]).toContain('stood down');
  });

  it('stands down completely when portfolio sizing trips a hard block', () => {
    const intents = [
      { asset: asset('BTC'), side: 'buy' as const, amountUsd: 100, origin: 'rebalance' as const, urgency: 'passive' as const },
      { asset: asset('ETH'), side: 'sell' as const, amountUsd: 100, origin: 'rebalance' as const, urgency: 'passive' as const },
    ];
    const guarded = applyAutoTradeGuardrails(intents, [holding('BTC', 1, 1000), holding('ETH', 1, 1000)], {
      minTradeUsd: 25,
      maxTurnoverPct: 0,
      maxTradeCostPct: 2,
      maxTrades: 0,
      blockReason: 'daily loss limit reached',
    });

    expect(guarded.intents).toEqual([]);
    expect(guarded.skippedTrades).toHaveLength(2);
    expect(guarded.skippedTrades[0]!.reason).toBe('daily loss limit reached');
    expect(guarded.warnings[0]).toContain('daily loss limit reached');
  });
});

describe('simulateRebalance', () => {
  it('applies intents to current holdings, clamps sells, logs trades', () => {
    let n = 0;
    const genId = () => `t${++n}`;
    const holdings = [holding('BTC', 9, 1000), holding('ETH', 1, 1000)];
    const intents = [
      { asset: asset('BTC'), side: 'sell' as const, amountUsd: 4000, origin: 'rebalance' as const, urgency: 'passive' as const, reason: 'overweight +40.0pp vs 50% target' },
      { asset: asset('ETH'), side: 'buy' as const, amountUsd: 4000, origin: 'rebalance' as const, urgency: 'passive' as const, reason: 'underweight -40.0pp vs 50% target' },
    ];
    const res = simulateRebalance(holdings, intents, NOW, genId);

    expect(res.trades).toHaveLength(2);
    expect(res.turnoverUsd).toBe(8000);
    expect(res.costEstimate.turnoverUsd).toBe(8000);
    expect(res.costEstimate.totalCostUsd).toBeCloseTo(68, 6);
    expect(res.skippedTrades).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.trades.map((t) => t.reason)).toEqual([
      'overweight +40.0pp vs 50% target',
      'underweight -40.0pp vs 50% target',
    ]);
    const btc = res.positions.find((p) => p.assetId === 'BTC')!;
    const eth = res.positions.find((p) => p.assetId === 'ETH')!;
    expect(btc.quantity).toBeCloseTo(5, 6); // 9 - 4000/1000
    expect(eth.quantity).toBeCloseTo(5, 6); // 1 + 4000/1000
  });

  it('clamps a sell to the held quantity (long-only)', () => {
    const holdings = [holding('BTC', 1, 1000)];
    const res = simulateRebalance(
      holdings,
      [{ asset: asset('BTC'), side: 'sell', amountUsd: 5000, origin: 'rebalance', urgency: 'passive' }],
      NOW,
      () => 'x',
    );
    expect(res.positions[0]!.quantity).toBe(0); // can't go negative
    // Only $1000 of BTC was actually held, so the fill — and every value derived
    // from it (logged amount, turnover, cost) — reflects $1000, not the $5000 ask.
    expect(res.trades[0]!.amountUsd).toBe(1000);
    expect(res.turnoverUsd).toBe(1000);
    expect(res.costEstimate.turnoverUsd).toBe(1000);
  });

  it('keeps the requested amount when the asset is unpriced (quantity stays 0)', () => {
    const holdings = [holding('BTC', 1, null)];
    const res = simulateRebalance(
      holdings,
      [{ asset: asset('BTC'), side: 'sell', amountUsd: 500, origin: 'rebalance', urgency: 'passive' }],
      NOW,
      () => 'x',
    );
    expect(res.trades[0]!.quantity).toBe(0); // unpriced → no derivable quantity
    expect(res.trades[0]!.amountUsd).toBe(500); // falls back to the request
    expect(res.turnoverUsd).toBe(500);
  });
});
