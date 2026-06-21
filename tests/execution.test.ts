import { describe, it, expect } from 'vitest';
import { createNoopTradeAdapter, type TradeAdapter } from '../src/core/execution';
import type { OrderRequest } from '../src/core/types/trade';

const NOW = 1_700_000_000_000;
const MINT = 'MINT1111111111111111111111111111111111111111';

function makeOrder(overrides: Partial<OrderRequest> = {}): OrderRequest {
  return { side: 'buy', mint: MINT, amountSol: 0.5, ...overrides };
}

function makeAdapter(): TradeAdapter {
  let n = 0;
  return createNoopTradeAdapter({ now: () => NOW, generateId: () => `trade-${++n}` });
}

describe('createNoopTradeAdapter — TradeAdapter contract (5.1)', () => {
  it('is a paper adapter', () => {
    expect(makeAdapter().mode).toBe('paper');
  });

  it('round-trips an order into a dry_run paper Trade', async () => {
    const trade = await makeAdapter().execute(makeOrder({ amountSol: 0.5, signalId: 'sig-1' }));
    expect(trade).toMatchObject({
      id: 'trade-1',
      mode: 'paper',
      side: 'buy',
      mint: MINT,
      amountSol: 0.5,
      feeSol: 0,
      status: 'dry_run',
      signalId: 'sig-1',
      createdAt: NOW,
    });
  });

  it('defaults a buy token amount to "0" (no fill model yet)', async () => {
    const trade = await makeAdapter().execute(makeOrder({ side: 'buy' }));
    expect(trade.tokenAmount).toBe('0');
  });

  it('preserves the token amount on a sell', async () => {
    const trade = await makeAdapter().execute(
      makeOrder({ side: 'sell', tokenAmount: '123456789' }),
    );
    expect(trade.side).toBe('sell');
    expect(trade.tokenAmount).toBe('123456789');
  });

  it('omits signalId when the order carries none', async () => {
    const trade = await makeAdapter().execute(makeOrder());
    expect(trade.signalId).toBeUndefined();
  });

  it('generates a distinct id per execution', async () => {
    const adapter = makeAdapter();
    const a = await adapter.execute(makeOrder());
    const b = await adapter.execute(makeOrder());
    expect(a.id).not.toBe(b.id);
  });

  it('uses real defaults (uuid + clock) when no injectables are given', async () => {
    const before = Date.now();
    const trade = await createNoopTradeAdapter().execute(makeOrder());
    expect(trade.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(trade.createdAt).toBeGreaterThanOrEqual(before);
  });
});
