import { describe, expect, it } from 'vitest';
import {
  valuePositions,
  backtestPaperWallet,
  type PaperWalletPosition,
} from '../src/core/execution/paper-wallet';

const NOW = 1_700_000_000_000;

const POS: PaperWalletPosition[] = [
  { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
  { assetId: 'ETH', symbol: 'ETH', quantity: 10 },
];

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
    expect(backtestPaperWallet(POS, { BTC: [1] }, { rebalanceEveryDays: 7, now: NOW })).toBeNull();
  });

  it('both tracks start equal and a flat market leaves them equal', () => {
    const closes = { BTC: [100, 100, 100, 100], ETH: [10, 10, 10, 10] };
    const bt = backtestPaperWallet(POS, closes, { rebalanceEveryDays: 1, now: NOW })!;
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
    const bt = backtestPaperWallet(pos, closes, { rebalanceEveryDays: 1, now: NOW })!;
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
    const bt = backtestPaperWallet(pos, closes, {
      rebalanceEveryDays: 1,
      now: NOW,
      targets: [{ assetId: 'BTC', weight: 1 }],
    })!;
    // All value forced into BTC at day 0 ($200 → 2 BTC), so end = 2 * 120 = 240.
    expect(bt.algoEndValueUsd).toBeCloseTo(240, 6);
    expect(bt.series[bt.series.length - 1]!.t).toBe(NOW);
    expect(bt.series[0]!.t).toBe(NOW - 86_400_000);
  });

  it('aligns to the shortest series and reports skipped symbols', () => {
    const closes = { BTC: [1, 2, 3, 4], ETH: [10, 11] }; // ETH shorter, NOPE missing
    const pos: PaperWalletPosition[] = [
      { assetId: 'BTC', symbol: 'BTC', quantity: 1 },
      { assetId: 'ETH', symbol: 'ETH', quantity: 1 },
      { assetId: 'NOPE', symbol: 'NOPE', quantity: 1 },
    ];
    const bt = backtestPaperWallet(pos, closes, { rebalanceEveryDays: 7, now: NOW })!;
    expect(bt.days).toBe(2); // min(4, 2)
    expect(bt.includedSymbols).toEqual(['BTC', 'ETH']);
    expect(bt.skippedSymbols).toEqual(['NOPE']);
  });
});
