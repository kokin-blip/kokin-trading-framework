import { describe, expect, it } from 'vitest';
import {
  buildBuyCandidateOverlay,
  scoreBuyCandidate,
  type BuyCandidateMarket,
} from '../src/core/execution/buy-candidates';
import { simulateRebalance } from '../src/core/execution/paper-account';
import type { AllocationPolicy, AssetRef, Holding } from '../src/core/types';

const NOW = 1_700_000_000_000;

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}

function holding(id: string, quantity: number, priceUsd: number): Holding {
  return {
    asset: asset(id),
    quantity,
    avgCostUsd: priceUsd,
    priceUsd,
    valueUsd: quantity * priceUsd,
    unrealizedPnlUsd: 0,
    unrealizedPnlPct: 0,
  };
}

function entryCloses(): number[] {
  return Array.from({ length: 45 }, (_, i) => 100 + i * 0.35 + (i % 2 === 0 ? 2 : -1.5));
}

function candidate(overrides: Partial<BuyCandidateMarket> = {}): BuyCandidateMarket {
  const closes = entryCloses();
  return {
    asset: asset('LINK'),
    priceUsd: closes[closes.length - 1]!,
    volume24hUsd: 50_000_000,
    marketCapUsd: 8_000_000_000,
    rank: 20,
    change24hPct: 2,
    change7dPct: 5.3,
    closes,
    ...overrides,
  };
}

describe('scoreBuyCandidate', () => {
  it('confirms an entry when trend, momentum, liquidity, RSI, and volatility agree', () => {
    const scored = scoreBuyCandidate(candidate(), new Set());

    expect(scored.action).toBe('BUY');
    expect(scored.reasonCode).toBe('BUY_CANDIDATE_SCORE_CONFIRMED');
    expect(scored.score).toBeGreaterThanOrEqual(70);
    expect(scored.checks.trendConfirmed).toBe(true);
    expect(scored.checks.momentumConfirmed).toBe(true);
    expect(scored.checks.liquidityOk).toBe(true);
  });

  it('holds a candidate when liquidity is below the minimum', () => {
    const scored = scoreBuyCandidate(candidate({ volume24hUsd: 20_000 }), new Set());

    expect(scored.action).toBe('HOLD');
    expect(scored.reasonCode).toBe('HOLD_LIQUIDITY_BELOW_MINIMUM');
    expect(scored.checks.liquidityOk).toBe(false);
  });
});

describe('buildBuyCandidateOverlay', () => {
  it('adds a small candidate sleeve and scales existing targets instead of injecting cash', () => {
    const policy: AllocationPolicy = {
      targets: [
        { assetId: 'BTC', weight: 0.6 },
        { assetId: 'ETH', weight: 0.4 },
      ],
      rebalanceBandPct: 5,
    };
    const overlay = buildBuyCandidateOverlay(policy, [holding('BTC', 1, 1000)], [candidate()]);

    expect(overlay.selected).toHaveLength(1);
    expect(overlay.targets.find((t) => t.assetId === 'LINK')!.weight).toBeCloseTo(0.08, 6);
    expect(overlay.targets.find((t) => t.assetId === 'BTC')!.weight).toBeCloseTo(0.552, 6);
    expect(overlay.targets.find((t) => t.assetId === 'ETH')!.weight).toBeCloseTo(0.368, 6);
    expect(overlay.candidateHoldings[0]!.asset.id).toBe('LINK');
    expect(overlay.candidateHoldings[0]!.quantity).toBe(0);
  });

  it('caps each candidate target by the sizing policy', () => {
    const policy: AllocationPolicy = {
      targets: [
        { assetId: 'BTC', weight: 0.6 },
        { assetId: 'ETH', weight: 0.4 },
      ],
      rebalanceBandPct: 5,
    };
    const overlay = buildBuyCandidateOverlay(policy, [holding('BTC', 1, 1000)], [candidate()], {
      minScore: 70,
      minVolume24hUsd: 2_000_000,
      minMarketCapUsd: 50_000_000,
      maxRank: 250,
      minHistoryDays: 35,
      maxRsi: 74,
      maxDailyMovePct: 20,
      maxVolatilityPct: 160,
      sleevePct: 0.1,
      maxCandidates: 1,
      maxCandidateWeightPct: 0.04,
    });

    expect(overlay.selected[0]!.targetWeight).toBeCloseTo(0.04, 6);
    expect(overlay.targets.find((t) => t.assetId === 'LINK')!.weight).toBeCloseTo(0.04, 6);
    expect(overlay.targets.find((t) => t.assetId === 'BTC')!.weight).toBeCloseTo(0.576, 6);
    expect(overlay.targets.find((t) => t.assetId === 'ETH')!.weight).toBeCloseTo(0.384, 6);
  });
});

describe('simulateRebalance candidate buys', () => {
  it('uses the intent reference price for assets not already held', () => {
    const res = simulateRebalance(
      [holding('BTC', 1, 1000)],
      [{
        asset: asset('LINK'),
        side: 'buy',
        amountUsd: 120,
        origin: 'rule',
        urgency: 'standard',
        referencePriceUsd: 12,
        reason: 'Candidate passed the entry filter.',
      }],
      NOW,
      () => 't1',
    );

    expect(res.trades[0]!.quantity).toBe(10);
    expect(res.positions.find((p) => p.assetId === 'LINK')!.quantity).toBe(10);
    expect(res.positions.find((p) => p.assetId === 'LINK')!.asset?.coinbaseProductId).toBe('LINK-USD');
  });
});
