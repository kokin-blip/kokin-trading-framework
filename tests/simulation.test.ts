import { describe, it, expect } from 'vitest';
import {
  createSimAccount,
  applyFill,
  markToMarket,
  appendEquityPoint,
  equitySol,
  costBasisSol,
  simInvariantDrift,
  summarizeSimAccount,
  closedTrades,
} from '../src/core/simulation';
import type { FillResult } from '../src/core/execution';
import type { Trade } from '../src/core/types/trade';

const MINT = 'MINT1111111111111111111111111111111111111111';
const DECIMALS = 6;
const whole = (n: number): string => BigInt(Math.round(n * 10 ** DECIMALS)).toString();

let tradeSeq = 0;
function trade(side: 'buy' | 'sell', overrides: Partial<Trade> = {}): Trade {
  return {
    id: `t-${++tradeSeq}`,
    mode: 'paper',
    side,
    mint: MINT,
    amountSol: 1,
    tokenAmount: '0',
    feeSol: 0,
    status: 'filled',
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

function buyFill(overrides: Partial<FillResult> = {}): FillResult {
  const notionalSol = overrides.notionalSol ?? 1;
  const feeSol = overrides.feeSol ?? 0;
  return {
    status: 'filled',
    side: 'buy',
    tokenAmount: whole(1000),
    notionalSol,
    avgPriceSol: 0.001,
    priceImpactPct: 1,
    feeSol,
    cashFlowSol: -(notionalSol + feeSol),
    reason: null,
    ...overrides,
  };
}

function sellFill(overrides: Partial<FillResult> = {}): FillResult {
  const notionalSol = overrides.notionalSol ?? 1.5;
  const feeSol = overrides.feeSol ?? 0;
  return {
    status: 'filled',
    side: 'sell',
    tokenAmount: whole(500),
    notionalSol,
    avgPriceSol: 0.003,
    priceImpactPct: 1,
    feeSol,
    cashFlowSol: notionalSol - feeSol,
    reason: null,
    ...overrides,
  };
}

function account() {
  return createSimAccount({ id: 'acct-1', mode: 'forward', startingBalanceSol: 10 });
}

describe('createSimAccount', () => {
  it('starts fully in cash with a balanced book', () => {
    const a = account();
    expect(a.cashSol).toBe(10);
    expect(a.positions).toEqual([]);
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });
});

describe('applyFill — buys', () => {
  it('opens a position and books fees as realized loss', () => {
    const a = applyFill(account(), buyFill({ feeSol: 0.01 }), trade('buy'), DECIMALS);
    expect(a.cashSol).toBeCloseTo(8.99, 9); // 10 − (1 + 0.01)
    expect(a.realizedPnlSol).toBeCloseTo(-0.01, 9);
    expect(a.positions).toHaveLength(1);
    expect(a.positions[0]?.avgEntrySol).toBe(0.001);
    expect(costBasisSol(a)).toBeCloseTo(1, 9); // 0.001 × 1000
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });

  it('weighted-averages the entry when adding to a long', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS); // 1000 @ 0.001
    a = applyFill(a, buyFill({ tokenAmount: whole(500), avgPriceSol: 0.002 }), trade('buy'), DECIMALS);
    expect(Number(a.positions[0]?.tokenAmount)).toBe(Number(whole(1500)));
    expect(a.positions[0]?.avgEntrySol).toBeCloseTo(2 / 1500, 9); // (1000·.001 + 500·.002)/1500
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });
});

describe('applyFill — sells', () => {
  it('realizes P&L on a partial sell and reduces the position', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS); // 1000 @ 0.001
    a = applyFill(a, sellFill({ feeSol: 0.015 }), trade('sell'), DECIMALS); // sell 500 @ 0.003
    // realized = (0.003 − 0.001)·500 − 0.015 = 1 − 0.015
    expect(a.realizedPnlSol).toBeCloseTo(1 - 0.015, 9);
    expect(Number(a.positions[0]?.tokenAmount)).toBe(Number(whole(500)));
    expect(a.positions[0]?.avgEntrySol).toBe(0.001); // entry unchanged on a reduce
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });

  it('closes the position on a full sell', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS);
    a = applyFill(a, sellFill({ tokenAmount: whole(1000), notionalSol: 3 }), trade('sell'), DECIMALS);
    expect(a.positions).toHaveLength(0);
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });

  it('clamps an oversell to the held size', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS); // hold 1000
    // Try to sell 2000 (notional/fee for 2000); should scale to 1000 and close out.
    a = applyFill(a, sellFill({ tokenAmount: whole(2000), notionalSol: 6, feeSol: 0.06 }), trade('sell'), DECIMALS);
    expect(a.positions).toHaveLength(0);
    expect(simInvariantDrift(a)).toBeCloseTo(0, 9);
  });

  it('is a no-op on a mint we do not hold', () => {
    const a = applyFill(account(), sellFill(), trade('sell', { mint: 'OTHER' }), DECIMALS);
    expect(a.cashSol).toBe(10);
    expect(a.realizedPnlSol).toBe(0);
  });
});

describe('applyFill — bookkeeping', () => {
  it('logs failed fills without moving balances', () => {
    const a = applyFill(account(), buyFill({ status: 'failed' }), trade('buy', { status: 'failed' }), DECIMALS);
    expect(a.trades).toHaveLength(1);
    expect(a.cashSol).toBe(10);
    expect(a.positions).toEqual([]);
  });

  it('throws when a fill breaks the fund invariant', () => {
    // cashFlow inconsistent with notional+fee → books cannot reconcile.
    const bogus = buyFill({ cashFlowSol: -5, notionalSol: 1, feeSol: 0 });
    expect(() => applyFill(account(), bogus, trade('buy'), DECIMALS)).toThrow(/invariant/);
  });
});

describe('mark-to-market & equity', () => {
  it('marks open positions and rolls them into equity', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS); // 1000 @ 0.001
    a = markToMarket(a, { [MINT]: 0.002 }); // +0.001 × 1000 = +1 unrealized
    expect(a.unrealizedPnlSol).toBeCloseTo(1, 9);
    expect(equitySol(a)).toBeCloseTo(11, 9); // 10 starting + 0 realized + 1 unrealized
  });

  it('ignores positions without a mark', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS);
    a = markToMarket(a, {});
    expect(a.unrealizedPnlSol).toBe(0);
  });

  it('appends equity-curve points', () => {
    let a = appendEquityPoint(account(), 1);
    a = appendEquityPoint(a, 2);
    expect(a.equityCurve).toHaveLength(2);
    expect(a.equityCurve[0]?.equitySol).toBe(10);
  });
});

describe('summarizeSimAccount', () => {
  it('reports a flat, untraded account with zeroed P&L and no trades', () => {
    const s = summarizeSimAccount(account(), 1_700_000_000_000);
    expect(s.id).toBe('acct-1');
    expect(s.mode).toBe('forward');
    expect(s.equitySol).toBe(10);
    expect(s.totalPnlSol).toBe(0);
    expect(s.pnlPct).toBe(0);
    expect(s.openPositions).toBe(0);
    expect(s.filledTrades).toBe(0);
    expect(s.lastTradeAt).toBeNull();
    expect(s.recentTrades).toEqual([]);
  });

  it('counts only filled trades and splits buys/sells, newest-first recents', () => {
    let a = account();
    a = applyFill(a, buyFill({ feeSol: 0.01 }), trade('buy', { createdAt: 100 }), DECIMALS);
    // A failed order is logged but moves no money and must not count.
    a = applyFill(
      a,
      { status: 'failed', side: 'buy', tokenAmount: '0', notionalSol: 0, avgPriceSol: 0, priceImpactPct: 0, feeSol: 0, cashFlowSol: 0, reason: 'thin' },
      trade('buy', { status: 'failed', createdAt: 200 }),
      DECIMALS,
    );
    a = applyFill(a, sellFill({ notionalSol: 1.5, feeSol: 0.01 }), trade('sell', { createdAt: 300 }), DECIMALS);
    const s = summarizeSimAccount(a, 1_700_000_000_000, 2);
    expect(s.filledTrades).toBe(2);
    expect(s.buyCount).toBe(1);
    expect(s.sellCount).toBe(1);
    expect(s.lastTradeAt).toBe(300); // last trade overall, even though it was the sell
    expect(s.recentTrades).toHaveLength(2); // capped; failed order excluded
    expect(s.recentTrades[0]?.side).toBe('sell'); // newest filled first
  });

  it('derives pnlPct from the starting balance', () => {
    let a = applyFill(account(), buyFill(), trade('buy'), DECIMALS);
    a = markToMarket(a, { [MINT]: 0.002 }); // +1 SOL unrealized on 1000 tokens
    const s = summarizeSimAccount(a);
    expect(s.totalPnlSol).toBeCloseTo(1, 9);
    expect(s.pnlPct).toBeCloseTo(10, 9); // 1 SOL on a 10 SOL book
    expect(s.openPositions).toBe(1);
  });
});

describe('closedTrades', () => {
  it('emits one row per sell with economically-complete realized P&L', () => {
    const a = {
      ...account(),
      trades: [
        trade('buy', { mint: MINT, amountSol: 1, tokenAmount: whole(1000), feeSol: 0.01, createdAt: 100 }),
        trade('sell', { mint: MINT, amountSol: 3, tokenAmount: whole(1000), feeSol: 0.02, createdAt: 300 }),
      ],
    };
    const rows = closedTrades(a);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.costSol).toBeCloseTo(1, 9);
    expect(r.proceedsSol).toBeCloseTo(3, 9);
    expect(r.feeSol).toBeCloseTo(0.03, 9); // 0.02 sell + 0.01 attributed entry
    expect(r.realizedPnlSol).toBeCloseTo(1.97, 9);
    expect(r.pnlPct).toBeCloseTo(197, 6);
    expect(r.fullClose).toBe(true);
    expect(r.holdMs).toBe(200);
  });

  it('apportions cost and fees on a partial close (decimals-free)', () => {
    const a = {
      ...account(),
      trades: [
        trade('buy', { mint: MINT, amountSol: 2, tokenAmount: whole(1000), feeSol: 0.02, createdAt: 100 }),
        trade('sell', { mint: MINT, amountSol: 1.5, tokenAmount: whole(500), feeSol: 0.01, createdAt: 200 }),
      ],
    };
    const rows = closedTrades(a);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.costSol).toBeCloseTo(1, 9); // half of 2
    expect(r.feeSol).toBeCloseTo(0.02, 9); // 0.01 sell + half of 0.02 entry
    expect(r.realizedPnlSol).toBeCloseTo(0.48, 9); // 1.5 - 1 - 0.02
    expect(r.fullClose).toBe(false);
  });

  it('ignores failed trades and sells with no recorded basis', () => {
    const a = {
      ...account(),
      trades: [
        trade('buy', { mint: MINT, amountSol: 1, tokenAmount: whole(1000), status: 'failed', createdAt: 100 }),
        trade('sell', { mint: MINT, amountSol: 5, tokenAmount: whole(500), createdAt: 200 }),
      ],
    };
    expect(closedTrades(a)).toHaveLength(0);
  });
});

describe('round-trip P&L over a sequence', () => {
  it('keeps the book balanced through buy → add → partial → close', () => {
    let a = account();
    a = applyFill(a, buyFill({ feeSol: 0.01 }), trade('buy'), DECIMALS);
    a = applyFill(a, buyFill({ tokenAmount: whole(500), avgPriceSol: 0.002, feeSol: 0.01 }), trade('buy'), DECIMALS);
    a = applyFill(a, sellFill({ tokenAmount: whole(700), notionalSol: 2.1, feeSol: 0.02 }), trade('sell'), DECIMALS);
    a = applyFill(a, sellFill({ tokenAmount: whole(800), notionalSol: 2.4, feeSol: 0.02 }), trade('sell'), DECIMALS);
    expect(a.positions).toHaveLength(0);
    expect(simInvariantDrift(a)).toBeCloseTo(0, 6);
    // With no positions, equity == cash and unrealized is irrelevant.
    expect(equitySol(a)).toBeCloseTo(a.cashSol, 6);
  });
});
