import { describe, expect, it } from 'vitest';
import { applyAutoTradeGuardrails, canExecute, planAutoRebalance, DEFAULT_AUTO_TRADE_GUARDRAILS } from '../src/core/execution/autotrade';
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

describe('applyAutoTradeGuardrails — hard caps', () => {
  const passive = (id: string, side: 'buy' | 'sell', amountUsd: number) => ({
    asset: asset(id),
    side,
    amountUsd,
    origin: 'rebalance' as const,
    urgency: 'passive' as const,
  });

  it('rejects a very large order once size-aware impact pushes cost over the cap', () => {
    const holdings = [holding('BTC', 1000, 1000)]; // $1,000,000 book
    // $400k order: 85bps flat + 60*√(400k/25k)=240bps impact = 3.25% > 1.25% cap.
    const guarded = applyAutoTradeGuardrails([passive('BTC', 'sell', 400_000)], holdings);
    expect(guarded.intents).toHaveLength(0);
    expect(guarded.skippedTrades[0]!.reason).toContain('cost');
    // A moderate $10k order on the same book stays under the cap (impact is small).
    const ok = applyAutoTradeGuardrails([passive('BTC', 'sell', 10_000)], holdings);
    expect(ok.intents).toHaveLength(1);
  });

  it('clamps an oversized trade down to maxTradeUsd', () => {
    const res = applyAutoTradeGuardrails([passive('BTC', 'sell', 8000)], [holding('BTC', 10, 1000)], {
      ...DEFAULT_AUTO_TRADE_GUARDRAILS,
      maxTradeUsd: 2000,
    });
    expect(res.intents).toHaveLength(1);
    expect(res.intents[0]!.amountUsd).toBe(2000);
  });

  it('skips a buy that would push a position past the max-position ceiling', () => {
    // $10k book: $4k BTC + $6k cash. Ceiling 50% = $5k; 4k+3k buy = 7k > 5k → skip.
    const holdings = [holding('BTC', 4, 1000), holding('USDC', 6000, 1)];
    const res = applyAutoTradeGuardrails([passive('BTC', 'buy', 3000)], holdings, {
      ...DEFAULT_AUTO_TRADE_GUARDRAILS,
      maxPositionPct: 0.5,
    });
    expect(res.intents).toHaveLength(0);
    expect(res.skippedTrades[0]!.reason).toContain('position cap');
  });

  it('caps aggregate buying at the total-at-risk ceiling (stablecoins are cash)', () => {
    // $10k: $2k BTC risk + $8k USDC cash. Cap 50% = $5k → headroom $3k.
    const holdings = [holding('BTC', 2, 1000), holding('USDC', 8000, 1)];
    const res = applyAutoTradeGuardrails([passive('ETH', 'buy', 2500), passive('SOL', 'buy', 2000)], holdings, {
      ...DEFAULT_AUTO_TRADE_GUARDRAILS,
      maxTotalAtRiskPct: 0.5,
    });
    // ETH 2500 admitted (headroom→500); SOL 2000 > 500 → skipped.
    expect(res.intents.map((i) => i.asset.id)).toEqual(['ETH']);
    expect(res.skippedTrades.some((s) => s.assetId === 'SOL' && /total-at-risk/.test(s.reason))).toBe(true);
  });

  it('a risk-reducing sell frees total-at-risk headroom for a buy', () => {
    // $10k: $5k BTC risk + $5k cash → base headroom 0 at a 50% cap; a $2k sell frees $2k.
    const holdings = [holding('BTC', 5, 1000), holding('USDC', 5000, 1)];
    const res = applyAutoTradeGuardrails([passive('BTC', 'sell', 2000), passive('ETH', 'buy', 1500)], holdings, {
      ...DEFAULT_AUTO_TRADE_GUARDRAILS,
      maxTotalAtRiskPct: 0.5,
    });
    expect(res.intents.some((i) => i.asset.id === 'ETH')).toBe(true);
    expect(res.intents.some((i) => i.asset.id === 'BTC' && i.side === 'sell')).toBe(true);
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

  it('charges modeled costs to simulated cash and caps buys to available proceeds', () => {
    const holdings = [holding('BTC', 2, 1000), holding('ETH', 1, 1000)];
    const res = simulateRebalance(
      holdings,
      [
        { asset: asset('BTC'), side: 'sell', amountUsd: 1000, origin: 'rebalance', urgency: 'passive' },
        { asset: asset('ETH'), side: 'buy', amountUsd: 1000, origin: 'rebalance', urgency: 'passive' },
      ],
      NOW,
      () => 'x',
      { initialCashUsd: 0, enforceCash: true },
    );
    expect(res.cashUsd).toBeGreaterThanOrEqual(0);
    expect(res.trades[1]!.amountUsd).toBeLessThan(1000);
    expect(res.positions.find((position) => position.assetId === 'ETH')!.quantity).toBeLessThan(2);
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
