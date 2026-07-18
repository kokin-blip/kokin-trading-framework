import { describe, expect, it } from 'vitest';
import {
  valuePositions,
  backtestPaperWallet,
  rotateIntoCandidate,
  type PaperWalletPosition,
} from '../src/core/execution/paper-wallet';
import {
  buildDecisionMarketDataset,
  type DecisionMarketDataset,
  type MarketBar,
} from '../src/core/execution/market-bars';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const END = Math.floor(NOW / DAY) * DAY;

const POS: PaperWalletPosition[] = [
  { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
  { assetId: 'ETH', symbol: 'ETH', quantity: 10 },
];

function dataset(closesById: Record<string, number[]>): DecisionMarketDataset {
  const barsById: Record<string, MarketBar[]> = {};
  for (const [assetId, closes] of Object.entries(closesById)) {
    barsById[assetId] = closes.map((close, index) => {
      const endTimeMs = END - (closes.length - 1 - index) * DAY;
      return {
        assetId,
        source: 'fixture',
        interval: '1d',
        startTimeMs: endTimeMs - DAY,
        endTimeMs,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
        isComplete: true,
        retrievedAtMs: NOW,
        quality: 'reported_ohlc',
      };
    });
  }
  return buildDecisionMarketDataset(barsById, Object.keys(closesById), { nowMs: NOW });
}

describe('valuePositions', () => {
  it('values priced positions and flags unpriced ones', () => {
    const v = valuePositions(POS, { BTC: 60000, ETH: undefined });
    expect(v.totalUsd).toBe(60000);
    expect(v.unpriced).toBe(1);
    expect(v.positions[0]).toMatchObject({ assetId: 'BTC', priceUsd: 60000, valueUsd: 60000 });
    expect(v.positions[1]).toMatchObject({ assetId: 'ETH', priceUsd: null, valueUsd: null });
  });

  it('treats non-positive / non-finite prices as unpriced', () => {
    const v = valuePositions([{ assetId: 'X', symbol: 'X', quantity: 5 }], { X: 0 });
    expect(v.totalUsd).toBe(0);
    expect(v.unpriced).toBe(1);
  });
});

describe('backtestPaperWallet', () => {
  it('returns null when nothing has enough history', () => {
    expect(backtestPaperWallet(POS, dataset({ BTC: [1] }), { rebalanceEveryDays: 7 })).toBeNull();
  });

  it('both tracks start equal and a flat market leaves them equal', () => {
    const closes = { BTC: [100, 100, 100, 100], ETH: [10, 10, 10, 10] };
    const bt = backtestPaperWallet(POS, dataset(closes), { rebalanceEveryDays: 1 })!;
    expect(bt.days).toBe(4);
    expect(bt.startValueUsd).toBe(200); // 1*100 + 10*10
    expect(bt.algoEndValueUsd).toBeCloseTo(200, 6);
    expect(bt.holdEndValueUsd).toBeCloseTo(200, 6);
    expect(bt.series[0]!.algoValueUsd).toBeCloseTo(bt.series[0]!.holdValueUsd, 6);
  });

  it('constant-mix rebalancing diverges from buy-and-hold (sells the winner)', () => {
    // BTC moons then mean-reverts; ETH flat. Rebalancing trims BTC at the top,
    // so the algo should end ahead of hold over the round trip.
    const closes = {
      BTC: [100, 200, 100],
      ETH: [100, 100, 100],
    };
    const pos: PaperWalletPosition[] = [
      { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
      { assetId: 'ETH', symbol: 'ETH', quantity: 1 },
    ];
    const bt = backtestPaperWallet(pos, dataset(closes), { rebalanceEveryDays: 1 })!;
    // Hold round-trips back to start (200 → 400 → 200).
    expect(bt.holdEndValueUsd).toBeCloseTo(200, 6);
    // Algo trimmed BTC at 200 into ETH, so the BTC crash hurts less → ends above hold.
    expect(bt.algoEndValueUsd).toBeGreaterThan(bt.holdEndValueUsd);
  });

  it('honors explicit targets (100% into one asset) and reports timestamps', () => {
    const closes = { BTC: [100, 120], ETH: [100, 80] };
    const pos: PaperWalletPosition[] = [
      { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
      { assetId: 'ETH', symbol: 'ETH', quantity: 1 },
    ];
    const bt = backtestPaperWallet(pos, dataset(closes), {
      rebalanceEveryDays: 1,
      targets: [{ assetId: 'BTC', weight: 1 }],
    })!;
    // All value forced into BTC at day 0 ($200 → 2 BTC), so end = 2 * 120 = 240.
    expect(bt.algoEndValueUsd).toBeCloseTo(240, 6);
    expect(bt.series[bt.series.length - 1]!.t).toBe(END);
    expect(bt.series[0]!.t).toBe(END - DAY);
  });

  it('aligns to the shortest series and reports skipped symbols', () => {
    const closes = { BTC: [1, 2, 3, 4], ETH: [10, 11] }; // ETH shorter, NOPE missing
    const pos: PaperWalletPosition[] = [
      { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
      { assetId: 'ETH', symbol: 'ETH', quantity: 1 },
      { assetId: 'NOPE', symbol: 'NOPE', quantity: 1 },
    ];
    const bt = backtestPaperWallet(pos, dataset(closes), { rebalanceEveryDays: 7 })!;
    expect(bt.days).toBe(2); // min(4, 2)
    expect(bt.includedSymbols).toEqual(['BTC', 'ETH']);
    expect(bt.skippedSymbols).toEqual(['NOPE']);
  });
});

describe('rotateIntoCandidate', () => {
  const priceById = { BTC: 100, ETH: 50, SOL: 10 };
  const positions = [
    { assetId: 'BTC', quantity: 6 }, // $600
    { assetId: 'ETH', quantity: 8 }, // $400
  ]; // total $1000

  it('routes a sleeve into the candidate, conserving total value', () => {
    const r = rotateIntoCandidate({ positions, priceById, candidateId: 'SOL', candidatePriceUsd: 10, sleevePct: 0.1 });
    expect(r.ok).toBe(true);
    expect(r.sleeveUsd).toBeCloseTo(100); // 10% of $1000
    expect(r.addedQty).toBeCloseTo(10); // $100 / $10
    // BTC/ETH trimmed 10%, SOL added
    const byId = Object.fromEntries(r.positions.map((p) => [p.assetId, p.quantity]));
    expect(byId.BTC).toBeCloseTo(5.4);
    expect(byId.ETH).toBeCloseTo(7.2);
    expect(byId.SOL).toBeCloseTo(10);
    // value conserved
    const total = r.positions.reduce((s, p) => s + p.quantity * (priceById[p.assetId as keyof typeof priceById] ?? 0), 0);
    expect(total).toBeCloseTo(1000);
  });

  it('merges into an already-held candidate without conjuring value', () => {
    const withSol = [...positions, { assetId: 'SOL', quantity: 5 }]; // +$50 → $1050
    const r = rotateIntoCandidate({ positions: withSol, priceById, candidateId: 'SOL', candidatePriceUsd: 10, sleevePct: 0.2 });
    const total = r.positions.reduce((s, p) => s + p.quantity * (priceById[p.assetId as keyof typeof priceById] ?? 0), 0);
    expect(total).toBeCloseTo(1050);
    expect(r.positions.find((p) => p.assetId === 'SOL')!.quantity).toBeGreaterThan(5);
  });

  it('is a no-op when there is nothing to fund from or the price is bad', () => {
    expect(rotateIntoCandidate({ positions: [], priceById, candidateId: 'SOL', candidatePriceUsd: 10, sleevePct: 0.1 }).ok).toBe(false);
    expect(rotateIntoCandidate({ positions, priceById, candidateId: 'SOL', candidatePriceUsd: 0, sleevePct: 0.1 }).ok).toBe(false);
  });
});
