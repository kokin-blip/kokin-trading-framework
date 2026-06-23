import { describe, expect, it } from 'vitest';
import { computeWalletStats, rankWallets } from '../src/core/wallets';
import type { WalletHit } from '../src/core/types/wallet';

const A = 'Wa11etAAAA1111111111111111111111111111111111';
const B = 'Wa11etBBBB2222222222222222222222222222222222';
const MINT1 = 'Mint1111111111111111111111111111111111111111';
const MINT2 = 'Mint2222222222222222222222222222222222222222';

let seq = 0;
function hit(over: Partial<WalletHit> = {}): WalletHit {
  return {
    id: `h-${++seq}`,
    address: A,
    label: 'Whale A',
    mint: MINT1,
    tokenName: null,
    tokenSymbol: null,
    side: 'buy',
    amountSol: 1,
    tokenAmount: 1000,
    marketCapSol: null,
    txSignature: null,
    at: ++seq, // monotonically increasing so order is well-defined
    ...over,
  };
}

describe('computeWalletStats', () => {
  it('scores a profitable round-trip as a win with correct realized P&L', () => {
    const hits = [
      hit({ side: 'buy', amountSol: 1, tokenAmount: 1000 }),
      hit({ side: 'sell', amountSol: 3, tokenAmount: 1000 }),
    ];
    const s = computeWalletStats(A, 'Whale A', hits);
    expect(s.realizedPnlSol).toBeCloseTo(2, 9); // 3 proceeds − 1 cost
    expect(s.buyCount).toBe(1);
    expect(s.sellCount).toBe(1);
    expect(s.closedSells).toBe(1);
    expect(s.wins).toBe(1);
    expect(s.winRate).toBe(1);
    expect(s.openPositions).toBe(0);
    expect(s.investedSol).toBe(1);
  });

  it('uses average cost across adds and counts a losing exit', () => {
    const hits = [
      hit({ side: 'buy', amountSol: 1, tokenAmount: 1000 }), // 0.001/token
      hit({ side: 'buy', amountSol: 3, tokenAmount: 1000 }), // 0.003/token → avg 0.002
      hit({ side: 'sell', amountSol: 1, tokenAmount: 1000 }), // proceeds 1 vs cost 2 → −1
    ];
    const s = computeWalletStats(A, 'Whale A', hits);
    expect(s.realizedPnlSol).toBeCloseTo(-1, 9);
    expect(s.wins).toBe(0);
    expect(s.closedSells).toBe(1);
    expect(s.openPositions).toBe(1); // 1000 tokens still held
  });

  it('does not score a sell of a mint it never saw bought', () => {
    const s = computeWalletStats(A, 'Whale A', [hit({ side: 'sell', mint: MINT2, amountSol: 5, tokenAmount: 500 })]);
    expect(s.sellCount).toBe(1);
    expect(s.closedSells).toBe(0); // no basis → activity, not a round-trip
    expect(s.realizedPnlSol).toBe(0);
  });

  it('ignores other wallets’ hits and sorts chronologically', () => {
    const hits = [
      hit({ side: 'sell', amountSol: 3, tokenAmount: 1000, at: 100 }), // out-of-order sell
      hit({ side: 'buy', amountSol: 1, tokenAmount: 1000, at: 50 }),
      hit({ address: B, label: 'Whale B', side: 'buy', amountSol: 99, tokenAmount: 1, at: 60 }),
    ];
    const s = computeWalletStats(A, 'Whale A', hits);
    expect(s.realizedPnlSol).toBeCloseTo(2, 9); // buy@50 then sell@100 nets +2
    expect(s.investedSol).toBe(1); // B's buy excluded
  });
});

describe('rankWallets', () => {
  it('ranks by realized P&L desc and includes untraded wallets at zero', () => {
    const hits = [
      hit({ address: A, side: 'buy', amountSol: 1, tokenAmount: 1000 }),
      hit({ address: A, side: 'sell', amountSol: 5, tokenAmount: 1000 }), // +4
      hit({ address: B, side: 'buy', amountSol: 2, tokenAmount: 1000 }),
      hit({ address: B, side: 'sell', amountSol: 1, tokenAmount: 1000 }), // −1
    ];
    const ranked = rankWallets(
      [
        { address: B, label: 'Whale B' },
        { address: A, label: 'Whale A' },
        { address: 'Wa11etCCCC3333333333333333333333333333333333', label: 'Whale C' },
      ],
      hits,
    );
    // +4 (A) > 0 (untraded C) > −1 (B)
    expect(ranked.map((r) => r.label)).toEqual(['Whale A', 'Whale C', 'Whale B']);
    expect(ranked[0]?.realizedPnlSol).toBeCloseTo(4, 9);
    expect(ranked[1]?.closedSells).toBe(0); // untraded wallet still represented, ranked above the loser
    expect(ranked[2]?.realizedPnlSol).toBeCloseTo(-1, 9);
  });
});
