import { describe, it, expect } from 'vitest';
import {
  createPaperTradeAdapter,
  marketStateFromSnapshot,
  type MarketResolver,
  type MarketState,
} from '../src/core/execution';
import { createSimAccount } from '../src/core/simulation';
import { openDatabase, saveSimAccount, loadSimAccount } from '../src/core/storage';
import type { TokenSnapshot } from '../src/core/types/token';
import type { Signal } from '../src/core/types/signal';
import type { FillModel } from '../src/core/types/simulation';

const MINT = 'MINT1111111111111111111111111111111111111111';

// Frictionless model keeps the arithmetic obvious; impact still applies.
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
    observedAt: 1_700_000_000_000,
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

function signal(type: Signal['type'], mint = MINT): Signal {
  return { type, mint, reason: `${type} signal`, confidence: 0.7, createdAt: 1_700_000_000_000 };
}

/** A market resolver backed by a mutable map of mint → MarketState. */
function resolver(markets: Map<string, MarketState | null>): MarketResolver {
  return (mint) => markets.get(mint) ?? null;
}

function setup(opts: { markets?: Map<string, MarketState | null>; buySizeSol?: number } = {}) {
  const markets =
    opts.markets ??
    new Map<string, MarketState | null>([[MINT, marketStateFromSnapshot(snapshot())]]);
  let id = 0;
  const adapter = createPaperTradeAdapter({
    account: createSimAccount({ id: 'acct-1', mode: 'forward', startingBalanceSol: 100 }),
    getMarket: resolver(markets),
    buySizeSol: opts.buySizeSol ?? 1,
    fillModel: FRICTIONLESS,
    now: () => 1_700_000_000_000,
    generateId: () => `trade-${++id}`,
  });
  return { adapter, markets };
}

describe('marketStateFromSnapshot', () => {
  it('builds a market from a priced snapshot (pump.fun 6 decimals)', () => {
    expect(marketStateFromSnapshot(snapshot())).toEqual({
      spotPriceSol: 0.001,
      liquiditySol: 1000,
      decimals: 6,
    });
  });

  it('returns null when price or liquidity is unknown', () => {
    expect(marketStateFromSnapshot(snapshot({ priceSol: null }))).toBeNull();
    expect(marketStateFromSnapshot(snapshot({ liquiditySol: null }))).toBeNull();
  });
});

describe('PaperTradeAdapter — execute', () => {
  it('is a paper TradeAdapter', () => {
    expect(setup().adapter.mode).toBe('paper');
  });

  it('fills a buy, opens a position, and reduces cash', async () => {
    const { adapter } = setup();
    const trade = await adapter.execute({ side: 'buy', mint: MINT, amountSol: 1 });
    expect(trade.status).toBe('filled');
    expect(trade.mode).toBe('paper');
    const account = adapter.getAccount();
    expect(account.positions).toHaveLength(1);
    expect(account.cashSol).toBeCloseTo(99, 6); // 100 − 1 budget, frictionless
  });

  it('records a failed trade and changes nothing when the mint is unpriced', async () => {
    const { adapter } = setup({ markets: new Map([[MINT, null]]) });
    const trade = await adapter.execute({ side: 'buy', mint: MINT, amountSol: 1 });
    expect(trade.status).toBe('failed');
    expect(adapter.getAccount().positions).toHaveLength(0);
    expect(adapter.getAccount().cashSol).toBe(100);
    expect(adapter.getAccount().trades).toHaveLength(1); // audit trail still records it
  });
});

describe('PaperTradeAdapter — handleSignals', () => {
  it('opens a position on a buy signal when flat', async () => {
    const { adapter } = setup();
    const trades = await adapter.handleSignals(snapshot(), [signal('buy')]);
    expect(trades).toHaveLength(1);
    expect(adapter.getAccount().positions).toHaveLength(1);
  });

  it('does not double-buy a mint it already holds', async () => {
    const { adapter } = setup();
    await adapter.handleSignals(snapshot(), [signal('buy')]);
    const trades = await adapter.handleSignals(snapshot(), [signal('buy')]);
    expect(trades).toHaveLength(0);
    expect(adapter.getAccount().positions).toHaveLength(1);
  });

  it('closes a held position on an avoid signal', async () => {
    const { adapter } = setup();
    await adapter.handleSignals(snapshot(), [signal('buy')]);
    const trades = await adapter.handleSignals(snapshot(), [signal('avoid')]);
    expect(trades).toHaveLength(1);
    expect(adapter.getAccount().positions).toHaveLength(0);
  });

  it('closes a held position on a sell signal', async () => {
    const { adapter } = setup();
    await adapter.handleSignals(snapshot(), [signal('buy')]);
    const trades = await adapter.handleSignals(snapshot(), [signal('sell')]);
    expect(trades).toHaveLength(1);
    expect(adapter.getAccount().positions).toHaveLength(0);
  });

  it('does nothing on a watch-only signal', async () => {
    const { adapter } = setup();
    const trades = await adapter.handleSignals(snapshot(), [signal('watch')]);
    expect(trades).toHaveLength(0);
  });

  it('never opens when an avoid co-occurs with a buy', async () => {
    const { adapter } = setup();
    const trades = await adapter.handleSignals(snapshot(), [signal('buy'), signal('avoid')]);
    expect(trades).toHaveLength(0);
  });
});

describe('PaperTradeAdapter — mark-to-market & a full cycle', () => {
  it('marks open positions and appends an equity point', async () => {
    const markets = new Map<string, MarketState | null>([
      [MINT, marketStateFromSnapshot(snapshot())],
    ]);
    const { adapter } = setup({ markets });
    await adapter.handleSignals(snapshot(), [signal('buy')]);
    markets.set(MINT, marketStateFromSnapshot(snapshot({ priceSol: 0.002 }))); // price doubles
    adapter.markToMarket(1_700_000_001_000);
    const account = adapter.getAccount();
    expect(account.equityCurve).toHaveLength(1);
    expect(account.unrealizedPnlSol).toBeGreaterThan(0);
    expect(account.equityCurve[0]?.equitySol).toBeGreaterThan(100);
  });

  it('realizes a profit over buy → price up → close', async () => {
    const markets = new Map<string, MarketState | null>([
      [MINT, marketStateFromSnapshot(snapshot())],
    ]);
    const { adapter } = setup({ markets });
    await adapter.handleSignals(snapshot(), [signal('buy')]);
    markets.set(MINT, marketStateFromSnapshot(snapshot({ priceSol: 0.002 })));
    await adapter.handleSignals(snapshot({ priceSol: 0.002 }), [signal('sell')]);
    const account = adapter.getAccount();
    expect(account.positions).toHaveLength(0);
    expect(account.realizedPnlSol).toBeGreaterThan(0);
    expect(account.cashSol).toBeGreaterThan(100);
  });
});

describe('PaperTradeAdapter — persistence', () => {
  it('persists the account after each trade when a db is given', async () => {
    const db = openDatabase(':memory:');
    try {
      const account = createSimAccount({ id: 'acct-db', mode: 'forward', startingBalanceSol: 50 });
      saveSimAccount(account, db); // ensure the row exists first
      let id = 0;
      const adapter = createPaperTradeAdapter({
        account,
        getMarket: resolver(new Map([[MINT, marketStateFromSnapshot(snapshot())]])),
        buySizeSol: 1,
        fillModel: FRICTIONLESS,
        db,
        now: () => 1_700_000_000_000,
        generateId: () => `t-${++id}`,
      });
      await adapter.handleSignals(snapshot(), [signal('buy')]);

      const loaded = loadSimAccount('acct-db', db);
      expect(loaded?.positions).toHaveLength(1);
      expect(loaded?.trades).toHaveLength(1);
      expect(loaded?.cashSol).toBeCloseTo(49, 6);
    } finally {
      db.close();
    }
  });
});

describe('PaperTradeAdapter — conviction sizing', () => {
  function convictionAdapter(opts: { convictionSizing?: boolean; minBuyFraction?: number }) {
    let id = 0;
    return createPaperTradeAdapter({
      account: createSimAccount({ id: 'acct-c', mode: 'forward', startingBalanceSol: 100 }),
      getMarket: resolver(new Map([[MINT, marketStateFromSnapshot(snapshot())]])),
      buySizeSol: 1, // the cap
      convictionSizing: opts.convictionSizing ?? false,
      ...(opts.minBuyFraction !== undefined && { minBuyFraction: opts.minBuyFraction }),
      fillModel: FRICTIONLESS,
      now: () => 1_700_000_000_000,
      generateId: () => `c-${++id}`,
    });
  }

  function buyWithConfidence(confidence: number): Signal {
    return { type: 'buy', mint: MINT, reason: 'buy', confidence, createdAt: 1_700_000_000_000 };
  }

  it('scales the buy budget between floor and cap by the signal confidence', async () => {
    const adapter = convictionAdapter({ convictionSizing: true, minBuyFraction: 0.25 });
    // floor = 1 * 0.25 = 0.25; size = 0.25 + 0.7 * (1 - 0.25) = 0.775
    const [trade] = await adapter.handleSignals(snapshot(), [buyWithConfidence(0.7)]);
    expect(trade?.amountSol).toBeCloseTo(0.775, 6);
  });

  it('commits the full cap at conviction 1', async () => {
    const adapter = convictionAdapter({ convictionSizing: true, minBuyFraction: 0.25 });
    const [trade] = await adapter.handleSignals(snapshot(), [buyWithConfidence(1)]);
    expect(trade?.amountSol).toBeCloseTo(1, 6);
  });

  it('commits the fixed buySizeSol when conviction sizing is off (default)', async () => {
    const adapter = convictionAdapter({ convictionSizing: false });
    const [trade] = await adapter.handleSignals(snapshot(), [buyWithConfidence(0.3)]);
    expect(trade?.amountSol).toBeCloseTo(1, 6); // ignores confidence
  });
});
