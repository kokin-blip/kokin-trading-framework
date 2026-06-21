import { describe, it, expect } from 'vitest';
import { runBacktest, loadBacktestTicks, type BacktestTick } from '../src/core/execution';
import { marketStateFromSnapshot } from '../src/core/execution';
import {
  openDatabase,
  upsertTokenSnapshot,
  insertTokenHistory,
  insertSignals,
  loadSimAccount,
} from '../src/core/storage';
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

function signal(type: Signal['type'], createdAt: number): Signal {
  return { type, mint: MINT, reason: `${type}`, confidence: 0.7, createdAt };
}

function tick(t: number, priceSol: number, signals: Signal[]): BacktestTick {
  const snap = snapshot({ observedAt: t, priceSol, liquiditySol: 1000 });
  return { t, snapshot: snap, signals, market: marketStateFromSnapshot(snap)! };
}

const SCENARIO: BacktestTick[] = [
  tick(1000, 0.001, [signal('buy', 900)]),
  tick(2000, 0.002, []),
  tick(3000, 0.002, [signal('sell', 2500)]),
];

describe('runBacktest', () => {
  it('replays to a profit and fills the equity curve', async () => {
    const account = await runBacktest(SCENARIO, {
      startingBalanceSol: 100,
      buySizeSol: 1,
      fillModel: FRICTIONLESS,
    });
    expect(account.mode).toBe('backtest');
    expect(account.positions).toHaveLength(0); // bought then closed
    expect(account.realizedPnlSol).toBeGreaterThan(0);
    expect(account.cashSol).toBeGreaterThan(100);
    expect(account.equityCurve).toHaveLength(3); // one mark per tick
  });

  it('is deterministic — identical input yields an identical account', async () => {
    const a = await runBacktest(SCENARIO, { startingBalanceSol: 100, buySizeSol: 1, fillModel: FRICTIONLESS });
    const b = await runBacktest(SCENARIO, { startingBalanceSol: 100, buySizeSol: 1, fillModel: FRICTIONLESS });
    expect(a).toEqual(b);
  });

  it('does nothing with no ticks', async () => {
    const account = await runBacktest([], { startingBalanceSol: 100, buySizeSol: 1 });
    expect(account.cashSol).toBe(100);
    expect(account.trades).toHaveLength(0);
    expect(account.equityCurve).toHaveLength(0);
  });

  it('persists the final account when persistTo is given', async () => {
    const db = openDatabase(':memory:');
    try {
      await runBacktest(SCENARIO, {
        startingBalanceSol: 100,
        buySizeSol: 1,
        fillModel: FRICTIONLESS,
        accountId: 'bt-run-1',
        persistTo: db,
      });
      const loaded = loadSimAccount('bt-run-1', db);
      expect(loaded).not.toBeNull();
      expect(loaded?.mode).toBe('backtest');
      expect(loaded?.trades).toHaveLength(2); // buy + sell
    } finally {
      db.close();
    }
  });
});

describe('loadBacktestTicks', () => {
  function seed(db: ReturnType<typeof openDatabase>) {
    upsertTokenSnapshot(snapshot({ observedAt: 1000, priceSol: 0.001 }), db);
    insertTokenHistory(MINT, snapshot({ observedAt: 1000, priceSol: 0.001 }), 10, db);
    insertTokenHistory(MINT, snapshot({ observedAt: 2000, priceSol: 0.002 }), 10, db);
    insertTokenHistory(MINT, snapshot({ observedAt: 3000, priceSol: 0.002 }), 10, db);
    insertSignals([signal('buy', 900), signal('sell', 2500)], db);
  }

  it('builds one tick per priced history point with static fields carried over', () => {
    const db = openDatabase(':memory:');
    try {
      seed(db);
      const ticks = loadBacktestTicks(MINT, db);
      expect(ticks).toHaveLength(3);
      expect(ticks.map((t) => t.t)).toEqual([1000, 2000, 3000]);
      expect(ticks[0]?.snapshot.symbol).toBe('TEST'); // static field from the tokens row
      expect(ticks[0]?.market.spotPriceSol).toBe(0.001);
      expect(ticks[1]?.market.spotPriceSol).toBe(0.002);
    } finally {
      db.close();
    }
  });

  it('attaches each signal to the first observation at/after its time', () => {
    const db = openDatabase(':memory:');
    try {
      seed(db);
      const ticks = loadBacktestTicks(MINT, db);
      expect(ticks[0]?.signals.map((s) => s.type)).toEqual(['buy']); // createdAt 900 → tick 1000
      expect(ticks[1]?.signals).toHaveLength(0);
      expect(ticks[2]?.signals.map((s) => s.type)).toEqual(['sell']); // createdAt 2500 → tick 3000
    } finally {
      db.close();
    }
  });

  it('returns nothing for an unknown mint', () => {
    const db = openDatabase(':memory:');
    try {
      expect(loadBacktestTicks('nope', db)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('end-to-end: loaded ticks replay through the same engine to a profit', async () => {
    const db = openDatabase(':memory:');
    try {
      seed(db);
      const ticks = loadBacktestTicks(MINT, db);
      const account = await runBacktest(ticks, { startingBalanceSol: 100, buySizeSol: 1, fillModel: FRICTIONLESS });
      expect(account.positions).toHaveLength(0);
      expect(account.realizedPnlSol).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });
});
