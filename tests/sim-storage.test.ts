import { describe, it, expect } from 'vitest';
import { openDatabase, saveSimAccount, loadSimAccount, type Db } from '../src/core/storage';
import { createSimAccount, applyFill, markToMarket, appendEquityPoint } from '../src/core/simulation';
import type { FillResult } from '../src/core/execution';
import type { Trade } from '../src/core/types/trade';

const MINT = 'MINT1111111111111111111111111111111111111111';
const DECIMALS = 6;
const whole = (n: number): string => BigInt(n * 10 ** DECIMALS).toString();

function trade(side: 'buy' | 'sell', id: string): Trade {
  return {
    id,
    mode: 'paper',
    side,
    mint: MINT,
    amountSol: 1,
    tokenAmount: whole(1000),
    feeSol: 0.01,
    status: 'filled',
    signalId: 'sig-1',
    createdAt: 1_700_000_000_000,
  };
}

const buyFill: FillResult = {
  status: 'filled',
  side: 'buy',
  tokenAmount: whole(1000),
  notionalSol: 1,
  avgPriceSol: 0.001,
  priceImpactPct: 1,
  feeSol: 0.01,
  cashFlowSol: -1.01,
  reason: null,
};

function seeded(): ReturnType<typeof createSimAccount> {
  let a = createSimAccount({ id: 'acct-1', mode: 'forward', startingBalanceSol: 10 });
  a = applyFill(a, buyFill, trade('buy', 'trade-1'), DECIMALS);
  a = markToMarket(a, { [MINT]: 0.002 });
  a = appendEquityPoint(a, 1_700_000_000_500);
  return a;
}

describe('SimAccount persistence', () => {
  it('round-trips an account with positions, equity curve, and trades', () => {
    const db: Db = openDatabase(':memory:');
    try {
      const original = seeded();
      saveSimAccount(original, db);
      const loaded = loadSimAccount('acct-1', db);

      expect(loaded).not.toBeNull();
      expect(loaded?.startingBalanceSol).toBe(10);
      expect(loaded?.cashSol).toBeCloseTo(original.cashSol, 9);
      expect(loaded?.realizedPnlSol).toBeCloseTo(original.realizedPnlSol, 9);
      expect(loaded?.unrealizedPnlSol).toBeCloseTo(original.unrealizedPnlSol, 9);
      expect(loaded?.positions).toEqual(original.positions);
      expect(loaded?.equityCurve).toEqual(original.equityCurve);
      expect(loaded?.trades).toHaveLength(1);
      expect(loaded?.trades[0]?.id).toBe('trade-1');
      expect(loaded?.trades[0]?.signalId).toBe('sig-1');
    } finally {
      db.close();
    }
  });

  it('returns null for an unknown account', () => {
    const db = openDatabase(':memory:');
    try {
      expect(loadSimAccount('nope', db)).toBeNull();
    } finally {
      db.close();
    }
  });

  it('updates balances and replaces positions on re-save', () => {
    const db = openDatabase(':memory:');
    try {
      let a = seeded();
      saveSimAccount(a, db);
      // Close the position with a full sell, then re-save.
      const sell: FillResult = {
        status: 'filled',
        side: 'sell',
        tokenAmount: whole(1000),
        notionalSol: 2,
        avgPriceSol: 0.002,
        priceImpactPct: 1,
        feeSol: 0.01,
        cashFlowSol: 1.99,
        reason: null,
      };
      a = applyFill(a, sell, trade('sell', 'trade-2'), DECIMALS);
      a = markToMarket(a, {});
      saveSimAccount(a, db);

      const loaded = loadSimAccount('acct-1', db);
      expect(loaded?.positions).toEqual([]); // replaced, not appended
      expect(loaded?.trades).toHaveLength(2);
      expect(loaded?.cashSol).toBeCloseTo(a.cashSol, 9);
    } finally {
      db.close();
    }
  });
});
