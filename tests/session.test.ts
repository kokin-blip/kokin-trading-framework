import { describe, it, expect } from 'vitest';
import { createPaperSession, DEFAULT_PAPER_EXIT } from '../src/core/execution';
import { createSimAccount } from '../src/core/simulation';
import { openDatabase, loadSimAccount } from '../src/core/storage';
import type { TokenSnapshot } from '../src/core/types/token';
import type { Signal } from '../src/core/types/signal';
import type { FillModel } from '../src/core/types/simulation';

const MINT = 'MINT1111111111111111111111111111111111111111';

const FRICTIONLESS: FillModel = {
  commissionPct: 0,
  priorityFeeSol: 0,
  latencyMs: 0,
  maxPriceImpactPct: 100,
  failOnThinLiquidity: false,
};

function snapshot(overrides: Partial<TokenSnapshot> = {}): TokenSnapshot {
  return {
    mint: MINT,
    name: 'Test',
    symbol: 'TEST',
    createdAt: 0,
    observedAt: 1000,
    priceSol: 0.001,
    marketCapSol: null,
    liquiditySol: 1000,
    totalSupply: '1000000000000000',
    deployerWallet: null,
    mintAuthority: null,
    freezeAuthority: null,
    tokenProgram: 'token',
    riskyExtensions: [],
    source: 'websocket',
    ...overrides,
  };
}

const signal = (type: Signal['type']): Signal => ({
  type,
  mint: MINT,
  reason: type,
  confidence: 0.7,
  createdAt: 1000,
});

function session(db?: ReturnType<typeof openDatabase>) {
  let id = 0;
  return createPaperSession({
    account: createSimAccount({ id: 'paper-live', mode: 'forward', startingBalanceSol: 100 }),
    buySizeSol: 1,
    fillModel: FRICTIONLESS,
    ...(db !== undefined && { db }),
    now: () => 1000,
    generateId: () => `t-${++id}`,
  });
}

describe('createPaperSession', () => {
  it('opens a position from a live buy signal', async () => {
    const s = session();
    const trades = await s.handleScore(snapshot(), [signal('buy')]);
    expect(trades).toHaveLength(1);
    expect(s.account().positions).toHaveLength(1);
  });

  it('accumulates would-have-won P&L across a buy then a higher-priced sell', async () => {
    const s = session();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    s.mark(2000); // equity point at entry price
    const trades = await s.handleScore(snapshot({ priceSol: 0.002 }), [signal('sell')]);
    expect(trades).toHaveLength(1);
    expect(s.account().positions).toHaveLength(0);
    expect(s.account().realizedPnlSol).toBeGreaterThan(0);
    expect(s.account().cashSol).toBeGreaterThan(100);
  });

  it('marks open positions to the latest seen price for the equity curve', async () => {
    const s = session();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.handleScore(snapshot({ priceSol: 0.002 }), [signal('watch')]); // refresh market, no trade
    s.mark(3000);
    const acct = s.account();
    expect(acct.equityCurve).toHaveLength(1);
    expect(acct.unrealizedPnlSol).toBeGreaterThan(0);
    expect(acct.equityCurve[0]?.equitySol).toBeGreaterThan(100);
  });

  it('opens no position for an unpriced mint (records the attempt as failed)', async () => {
    const s = session();
    const trades = await s.handleScore(snapshot({ priceSol: null }), [signal('buy')]);
    expect(s.account().positions).toHaveLength(0);
    expect(trades.every((t) => t.status === 'failed')).toBe(true);
  });

  it('persists the session so it can be resumed', async () => {
    const db = openDatabase(':memory:');
    try {
      const s = session(db);
      await s.handleScore(snapshot(), [signal('buy')]);
      const resumed = loadSimAccount('paper-live', db);
      expect(resumed?.positions).toHaveLength(1);
      expect(resumed?.trades).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});

describe('createPaperSession exit policy (A3)', () => {
  function exitSession() {
    let id = 0;
    return createPaperSession({
      account: createSimAccount({ id: 'paper-live', mode: 'forward', startingBalanceSol: 100 }),
      buySizeSol: 1,
      fillModel: FRICTIONLESS,
      exitPolicy: DEFAULT_PAPER_EXIT,
      now: () => 1000,
      generateId: () => `t-${++id}`,
    });
  }

  it('does nothing while no exit threshold is reached', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.handleScore(snapshot({ priceSol: 0.0012 }), []); // +20%, below the lowest (1.5×) rung
    const trades = await s.runExits();
    expect(trades).toHaveLength(0);
    expect(s.account().positions).toHaveLength(1);
  });

  it('takes partial profit at the first (+50%) rung and does not refire it', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    const openTokens = Number(s.account().positions[0]?.tokenAmount);

    await s.handleScore(snapshot({ priceSol: 0.0016 }), []); // > 1.5× entry
    const first = await s.runExits();
    expect(first).toHaveLength(1);
    expect(first[0]?.side).toBe('sell');
    const remaining = Number(s.account().positions[0]?.tokenAmount);
    expect(remaining).toBeGreaterThan(0); // only 25% sold
    expect(remaining).toBeLessThan(openTokens);

    // Same price again → the 1.5× rung is spent, nothing new fires.
    const second = await s.runExits();
    expect(second).toHaveLength(0);
  });

  it('exits the remaining position through the upper take-profit rungs', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.handleScore(snapshot({ priceSol: 0.0016 }), []); // +60%
    await s.runExits(); // 1.5× → trim 25%
    await s.handleScore(snapshot({ priceSol: 0.009 }), []); // > 8× entry
    const trades = await s.runExits();
    expect(trades.length).toBeGreaterThan(0);
    expect(s.account().positions).toHaveLength(0); // 2.5× / 4× / 8× rungs close it out
    expect(s.account().realizedPnlSol).toBeGreaterThan(0);
  });

  it('hard-stops the full position on a deep drawdown', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.handleScore(snapshot({ priceSol: 0.0003 }), []); // ~−70%, past the −55% hard stop
    const trades = await s.runExits();
    expect(trades).toHaveLength(1);
    expect(s.account().positions).toHaveLength(0);
    expect(s.account().realizedPnlSol).toBeLessThan(0);
  });

  it('cuts a stagnant position once the max-hold window passes', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.runExits(1000); // seeds openedAt; nothing fires (flat price, within window)
    expect(s.account().positions).toHaveLength(1);
    // Advance past the 24h max hold → the position is cut regardless of price.
    const trades = await s.runExits(1000 + 24 * 60 * 60 * 1000 + 1);
    expect(trades).toHaveLength(1);
    expect(trades[0]?.side).toBe('sell');
    expect(s.account().positions).toHaveLength(0);
  });

  it('is a no-op when no exit policy is armed', async () => {
    const s = session(); // the default factory arms no exit policy
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    await s.handleScore(snapshot({ priceSol: 0.01 }), []);
    const trades = await s.runExits();
    expect(trades).toHaveLength(0);
    expect(s.account().positions).toHaveLength(1);
  });

  it('refreshPrice updates the market so exits fire without a feed re-score', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    // No second handleScore — push the price via the re-pricing seam instead.
    s.refreshPrice(MINT, 0.0016, 1000); // > 1.5× entry
    const trades = await s.runExits();
    expect(trades).toHaveLength(1);
    expect(trades[0]?.side).toBe('sell');
  });

  it('marks a dead (zero-liquidity) mint to a loss but does not try to sell it', async () => {
    const s = exitSession();
    await s.handleScore(snapshot({ priceSol: 0.001 }), [signal('buy')]);
    s.refreshPrice(MINT, 0, 0); // delisted / rugged
    s.mark(2000);
    const trades = await s.runExits();
    expect(trades).toHaveLength(0); // can't sell into no liquidity — no failed-sell spam
    expect(s.account().positions).toHaveLength(1); // still a stuck bag
    expect(s.account().unrealizedPnlSol).toBeLessThan(0); // but the loss is honest
  });
});
