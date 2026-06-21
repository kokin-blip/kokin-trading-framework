import { describe, it, expect, vi } from 'vitest';
import {
  createProtectedAdapter,
  computeSlippageBps,
  planSubmission,
  DEFAULT_PROTECTION_POLICY,
  type ProtectionPolicy,
  type MarketResolver,
  type MarketState,
  type TradeAdapter,
} from '../src/core/execution';
import type { OrderRequest, Trade } from '../src/core/types/trade';

const MINT = 'MINT1111111111111111111111111111111111111111';

const market = (overrides: Partial<MarketState> = {}): MarketState => ({
  spotPriceSol: 0.001,
  liquiditySol: 1000,
  decimals: 6,
  ...overrides,
});

const buy = (amountSol: number): OrderRequest => ({ side: 'buy', mint: MINT, amountSol });
const sell = (tokenAmount: string): OrderRequest => ({ side: 'sell', mint: MINT, amountSol: 0, tokenAmount });

function stubInner(): TradeAdapter & { calls: OrderRequest[] } {
  const calls: OrderRequest[] = [];
  return {
    mode: 'live',
    calls,
    execute(order: OrderRequest): Promise<Trade> {
      calls.push(order);
      return Promise.resolve({
        id: `inner-${calls.length}`,
        mode: 'live',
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

describe('computeSlippageBps', () => {
  it('scales with a buy order price impact', () => {
    const small = computeSlippageBps(buy(1), market()); // ~0.1% impact
    const big = computeSlippageBps(buy(50), market()); // ~5% impact
    expect(big).toBeGreaterThan(small);
  });

  it('never returns below the policy floor', () => {
    expect(computeSlippageBps(buy(0.0001), market())).toBe(DEFAULT_PROTECTION_POLICY.minSlippageBps);
  });

  it('clamps to the policy ceiling for an enormous order', () => {
    expect(computeSlippageBps(buy(100000), market())).toBe(DEFAULT_PROTECTION_POLICY.maxSlippageBps);
  });

  it('computes slippage for sells from the token amount', () => {
    // y = 1000/0.001 = 1,000,000 whole tokens; sell 100k → ~9% impact → clamps high.
    const out = computeSlippageBps(sell(String(100_000 * 1e6)), market());
    expect(out).toBeGreaterThan(DEFAULT_PROTECTION_POLICY.minSlippageBps);
  });
});

describe('planSubmission', () => {
  it('defaults to Jito with dontFront on', () => {
    const plan = planSubmission(buy(1), market());
    expect(plan.relay).toBe('jito');
    expect(plan.dontFront).toBe(true);
    expect(plan.slippageBps).toBeGreaterThan(0);
  });

  it('forces the private relay when policy says so', () => {
    const policy: ProtectionPolicy = { ...DEFAULT_PROTECTION_POLICY, privateRelayOnly: true };
    expect(planSubmission(buy(1), market(), policy).relay).toBe('private');
  });

  it('carries the malicious-leader avoid list', () => {
    const policy: ProtectionPolicy = { ...DEFAULT_PROTECTION_POLICY, maliciousLeaders: ['BadLeader1'] };
    expect(planSubmission(buy(1), market(), policy).avoidLeaders).toEqual(['BadLeader1']);
  });
});

describe('createProtectedAdapter', () => {
  const resolver = (m: MarketState | null): MarketResolver => () => m;

  it('attaches a submission plan and delegates to the live adapter', async () => {
    const inner = stubInner();
    const adapter = createProtectedAdapter({ inner, getMarket: resolver(market()) });
    const trade = await adapter.execute(buy(1));
    expect(trade.status).toBe('filled');
    expect(inner.calls).toHaveLength(1);
    expect(inner.calls[0]?.protection).toBeDefined();
    expect(inner.calls[0]?.protection?.relay).toBe('jito');
    expect(inner.calls[0]?.protection?.slippageBps).toBeGreaterThan(0);
  });

  it('refuses (fails safe) when the mint is unpriced — no unprotected submission', async () => {
    const inner = stubInner();
    const onBlocked = vi.fn();
    const adapter = createProtectedAdapter({ inner, getMarket: resolver(null), onBlocked });
    const trade = await adapter.execute(buy(1));
    expect(trade.status).toBe('failed');
    expect(inner.calls).toHaveLength(0);
    expect(onBlocked).toHaveBeenCalledOnce();
  });

  it('protects sells too', async () => {
    const inner = stubInner();
    const adapter = createProtectedAdapter({ inner, getMarket: resolver(market()) });
    await adapter.execute(sell('1000000'));
    expect(inner.calls[0]?.protection).toBeDefined();
  });

  it('inherits the inner adapter mode', () => {
    const adapter = createProtectedAdapter({ inner: stubInner(), getMarket: resolver(market()) });
    expect(adapter.mode).toBe('live');
  });
});
