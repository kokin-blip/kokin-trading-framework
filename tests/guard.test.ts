import { describe, it, expect, vi } from 'vitest';
import { createGuardedAdapter, type RejectReason, type TradeAdapter } from '../src/core/execution';
import type { OrderRequest, Trade } from '../src/core/types/trade';
import type { TradeLimits, ApprovalMode } from '../src/core/config/schema';

const MINT = 'MINT1111111111111111111111111111111111111111';

const LIMITS: TradeLimits = { maxSolPerTrade: 1, maxSolPerDay: 2, maxTotalAtRisk: 5 };

/** Inner adapter that records calls and always reports a filled trade. */
function stubInner(): TradeAdapter & { calls: OrderRequest[] } {
  const calls: OrderRequest[] = [];
  return {
    mode: 'paper',
    calls,
    execute(order: OrderRequest): Promise<Trade> {
      calls.push(order);
      return Promise.resolve({
        id: `inner-${calls.length}`,
        mode: 'paper',
        side: order.side,
        mint: order.mint,
        amountSol: order.amountSol,
        tokenAmount: '1',
        feeSol: 0,
        status: 'filled',
        createdAt: 0,
      });
    },
  };
}

function setup(opts: { approvalMode?: ApprovalMode; getAtRiskSol?: () => number; now?: () => number } = {}) {
  const inner = stubInner();
  const onReject = vi.fn<(o: OrderRequest, r: RejectReason, d: string) => void>();
  let id = 0;
  const guard = createGuardedAdapter({
    inner,
    limits: LIMITS,
    approvalMode: opts.approvalMode ?? 'auto',
    ...(opts.getAtRiskSol !== undefined && { getAtRiskSol: opts.getAtRiskSol }),
    now: opts.now ?? (() => 1000),
    generateId: () => `g-${++id}`,
    onReject,
  });
  return { guard, inner, onReject };
}

const buy = (amountSol: number): OrderRequest => ({ side: 'buy', mint: MINT, amountSol });
const sell = (): OrderRequest => ({ side: 'sell', mint: MINT, amountSol: 0, tokenAmount: '1' });

describe('createGuardedAdapter — caps', () => {
  it('passes a buy within all caps through to the inner adapter', async () => {
    const { guard, inner } = setup();
    const trade = await guard.execute(buy(0.5));
    expect(trade.status).toBe('filled');
    expect(inner.calls).toHaveLength(1);
  });

  it('rejects a buy over the per-trade cap', async () => {
    const { guard, inner, onReject } = setup();
    const trade = await guard.execute(buy(2));
    expect(trade.status).toBe('failed');
    expect(inner.calls).toHaveLength(0);
    expect(onReject).toHaveBeenCalledWith(expect.anything(), 'per_trade_cap', expect.any(String));
  });

  it('rejects once the rolling-day spend cap is reached', async () => {
    const { guard, inner, onReject } = setup();
    await guard.execute(buy(1)); // day total 1
    await guard.execute(buy(1)); // day total 2 (== cap, allowed)
    const third = await guard.execute(buy(0.5)); // would be 2.5 > 2
    expect(third.status).toBe('failed');
    expect(onReject).toHaveBeenCalledWith(expect.anything(), 'per_day_cap', expect.any(String));
    expect(inner.calls).toHaveLength(2);
  });

  it('prunes the day window so spend older than 24h no longer counts', async () => {
    let t = 1000;
    const { guard } = setup({ now: () => t });
    await guard.execute(buy(1));
    await guard.execute(buy(1)); // at cap
    t += 25 * 60 * 60 * 1000; // 25h later — earlier buys fall out of the window
    const later = await guard.execute(buy(1));
    expect(later.status).toBe('filled');
  });

  it('rejects a buy over the total-at-risk cap', async () => {
    const { guard, onReject } = setup({ getAtRiskSol: () => 4.8 });
    const trade = await guard.execute(buy(0.5)); // 4.8 + 0.5 > 5
    expect(trade.status).toBe('failed');
    expect(onReject).toHaveBeenCalledWith(expect.anything(), 'total_at_risk_cap', expect.any(String));
  });

  it('lets sells bypass the SOL caps (they reduce risk)', async () => {
    const { guard, inner } = setup({ getAtRiskSol: () => 100 });
    const trade = await guard.execute(sell());
    expect(trade.status).toBe('filled');
    expect(inner.calls).toHaveLength(1);
  });
});

describe('createGuardedAdapter — kill switch', () => {
  it('halts everything when engaged, including sells', async () => {
    const { guard, inner, onReject } = setup();
    guard.engageKillSwitch();
    expect(guard.isKilled()).toBe(true);
    expect((await guard.execute(buy(0.5))).status).toBe('failed');
    expect((await guard.execute(sell())).status).toBe('failed');
    expect(inner.calls).toHaveLength(0);
    expect(onReject).toHaveBeenCalledWith(expect.anything(), 'kill_switch', expect.any(String));
  });

  it('resumes after release', async () => {
    const { guard, inner } = setup();
    guard.engageKillSwitch();
    guard.releaseKillSwitch();
    await guard.execute(buy(0.5));
    expect(inner.calls).toHaveLength(1);
  });
});

describe('createGuardedAdapter — approval modes', () => {
  it('auto executes immediately', async () => {
    const { guard, inner } = setup({ approvalMode: 'auto' });
    await guard.execute(buy(0.5));
    expect(inner.calls).toHaveLength(1);
    expect(guard.pending()).toHaveLength(0);
  });

  it('semi_auto queues buys but executes sells', async () => {
    const { guard, inner } = setup({ approvalMode: 'semi_auto' });
    const buyTrade = await guard.execute(buy(0.5));
    expect(buyTrade.status).toBe('pending');
    expect(inner.calls).toHaveLength(0);
    expect(guard.pending()).toHaveLength(1);

    const sellTrade = await guard.execute(sell());
    expect(sellTrade.status).toBe('filled');
    expect(inner.calls).toHaveLength(1);
  });

  it('manual queues sells too', async () => {
    const { guard, inner } = setup({ approvalMode: 'manual' });
    const sellTrade = await guard.execute(sell());
    expect(sellTrade.status).toBe('pending');
    expect(inner.calls).toHaveLength(0);
    expect(guard.pending()).toHaveLength(1);
  });

  it('approve executes a pending order through the inner adapter', async () => {
    const { guard, inner } = setup({ approvalMode: 'semi_auto' });
    const pending = await guard.execute(buy(0.5));
    const trade = await guard.approve(pending.id);
    expect(trade.status).toBe('filled');
    expect(inner.calls).toHaveLength(1);
    expect(guard.pending()).toHaveLength(0);
  });

  it('approve re-checks caps and can still reject', async () => {
    const { guard, inner, onReject } = setup({ approvalMode: 'manual' });
    const pending = await guard.execute(buy(2)); // over per-trade cap, but queued (no check at queue time)
    expect(pending.status).toBe('pending');
    const trade = await guard.approve(pending.id);
    expect(trade.status).toBe('failed');
    expect(inner.calls).toHaveLength(0);
    expect(onReject).toHaveBeenCalledWith(expect.anything(), 'per_trade_cap', expect.any(String));
  });

  it('reject drops a pending order', async () => {
    const { guard, inner } = setup({ approvalMode: 'manual' });
    const pending = await guard.execute(buy(0.5));
    guard.reject(pending.id);
    expect(guard.pending()).toHaveLength(0);
    expect(inner.calls).toHaveLength(0);
  });

  it('approve throws on an unknown id', async () => {
    const { guard } = setup({ approvalMode: 'manual' });
    await expect(guard.approve('nope')).rejects.toThrow(/no pending order/i);
  });

  it('does not count a kill-switched pending approval against the day cap', async () => {
    const { guard } = setup({ approvalMode: 'manual' });
    const pending = await guard.execute(buy(1));
    guard.engageKillSwitch();
    expect((await guard.approve(pending.id)).status).toBe('failed');
  });
});
