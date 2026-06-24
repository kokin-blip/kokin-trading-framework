import { describe, it, expect } from 'vitest';
import { computeFill, DEFAULT_FILL_MODEL, type MarketState } from '../src/core/execution';
import type { OrderRequest } from '../src/core/types/trade';
import type { FillModel } from '../src/core/types/simulation';

const MINT = 'MINT1111111111111111111111111111111111111111';

// Deep, frictionless model so individual effects can be isolated in a test.
const FRICTIONLESS: FillModel = {
  commissionPct: 0,
  priorityFeeSol: 0,
  latencyMs: 0,
  maxPriceImpactPct: 100,
  failOnThinLiquidity: false,
};

function market(overrides: Partial<MarketState> = {}): MarketState {
  // spot 0.001 SOL/token, 100 SOL reserve, 6-decimal mint (pump.fun standard).
  return { spotPriceSol: 0.001, liquiditySol: 100, decimals: 6, ...overrides };
}

function buy(overrides: Partial<OrderRequest> = {}): OrderRequest {
  return { side: 'buy', mint: MINT, amountSol: 1, ...overrides };
}

function sell(overrides: Partial<OrderRequest> = {}): OrderRequest {
  return { side: 'sell', mint: MINT, amountSol: 0, tokenAmount: '1000000000', ...overrides };
}

describe('computeFill — buy price impact', () => {
  it('fills a buy above spot (own size moves the price)', () => {
    const r = computeFill(buy({ amountSol: 1 }), market(), FRICTIONLESS);
    expect(r.status).toBe('filled');
    expect(r.avgPriceSol).toBeGreaterThan(0.001);
    // dx=1 against x=100 → +1% avg impact.
    expect(r.priceImpactPct).toBeCloseTo(1, 6);
    expect(r.avgPriceSol).toBeCloseTo(0.001 * 1.01, 9);
  });

  it('larger orders eat more impact', () => {
    const small = computeFill(buy({ amountSol: 1 }), market(), FRICTIONLESS);
    const big = computeFill(buy({ amountSol: 10 }), market(), FRICTIONLESS);
    expect(big.priceImpactPct).toBeGreaterThan(small.priceImpactPct);
  });
});

describe('computeFill — fees', () => {
  it('applies commission + priority fee and reflects them in cash flow', () => {
    const model: FillModel = { ...FRICTIONLESS, commissionPct: 0.25, priorityFeeSol: 0.001 };
    const r = computeFill(buy({ amountSol: 1 }), market(), model);
    // budget 1 = curveSpend·(1+0.0025) + 0.001
    const curveSpend = (1 - 0.001) / 1.0025;
    expect(r.notionalSol).toBeCloseTo(curveSpend, 9);
    expect(r.feeSol).toBeCloseTo(curveSpend * 0.0025 + 0.001, 9);
    // Whole budget leaves the wallet.
    expect(r.cashFlowSol).toBeCloseTo(-1, 9);
  });

  it('fails a buy whose budget cannot cover the priority fee', () => {
    const model: FillModel = { ...FRICTIONLESS, priorityFeeSol: 0.01 };
    const r = computeFill(buy({ amountSol: 0.005 }), market(), model);
    expect(r.status).toBe('failed');
    expect(r.tokenAmount).toBe('0');
  });
});

describe('computeFill — latency', () => {
  it('prices the fill at the post-latency price, not the decision price', () => {
    const atSpot = computeFill(buy(), market(), FRICTIONLESS);
    const moved = computeFill(buy(), market({ fillPriceSol: 0.002 }), FRICTIONLESS);
    expect(moved.avgPriceSol).toBeGreaterThan(atSpot.avgPriceSol);
    expect(moved.tokenAmount.length).toBeGreaterThan(0);
    expect(Number(moved.tokenAmount)).toBeLessThan(Number(atSpot.tokenAmount));
  });
});

describe('computeFill — oversized orders', () => {
  it('partially fills at the cap when failOnThinLiquidity is false', () => {
    const model: FillModel = { ...FRICTIONLESS, maxPriceImpactPct: 5 };
    const r = computeFill(buy({ amountSol: 50 }), market(), model); // would be 50% impact
    expect(r.status).toBe('partial');
    expect(r.priceImpactPct).toBeCloseTo(5, 6);
    expect(r.notionalSol).toBeCloseTo(5, 6); // x·m = 100·0.05
    expect(r.reason).toMatch(/capped/);
  });

  it('fails outright when failOnThinLiquidity is true', () => {
    const model: FillModel = { ...FRICTIONLESS, maxPriceImpactPct: 5, failOnThinLiquidity: true };
    const r = computeFill(buy({ amountSol: 50 }), market(), model);
    expect(r.status).toBe('failed');
    expect(r.reason).toMatch(/exceeds cap/);
  });
});

describe('computeFill — sell', () => {
  it('fills a sell below spot and returns SOL net of fees', () => {
    const model: FillModel = { ...FRICTIONLESS, commissionPct: 0.25, priorityFeeSol: 0.001 };
    const r = computeFill(sell({ tokenAmount: '1000000000' }), market(), model); // 1000 tokens
    expect(r.status).toBe('filled');
    expect(r.avgPriceSol).toBeLessThan(0.001);
    expect(r.priceImpactPct).toBeGreaterThan(0);
    expect(r.cashFlowSol).toBeGreaterThan(0);
    expect(r.cashFlowSol).toBeCloseTo(r.notionalSol - r.feeSol, 9);
  });

  it('caps an oversized sell at the impact limit', () => {
    const model: FillModel = { ...FRICTIONLESS, maxPriceImpactPct: 5 };
    // y = 100/0.001 = 100k tokens; sell 50k → ~33% impact, should cap.
    const r = computeFill(sell({ tokenAmount: '50000000000' }), market(), model);
    expect(r.status).toBe('partial');
    expect(r.priceImpactPct).toBeCloseTo(5, 6);
    expect(Number(r.tokenAmount)).toBeLessThan(50_000_000_000);
  });
});

describe('computeFill — degrade safe', () => {
  it('fails (does not throw) with no price', () => {
    expect(
      computeFill(buy(), market({ spotPriceSol: 0, fillPriceSol: 0 }), FRICTIONLESS).status,
    ).toBe('failed');
  });

  it('fails (does not throw) with zero liquidity', () => {
    expect(computeFill(buy(), market({ liquiditySol: 0 }), FRICTIONLESS).status).toBe('failed');
  });

  it('fails a sell missing tokenAmount', () => {
    const r = computeFill({ side: 'sell', mint: MINT, amountSol: 0 }, market(), FRICTIONLESS);
    expect(r.status).toBe('failed');
  });

  it('exposes a usable DEFAULT_FILL_MODEL', () => {
    const r = computeFill(buy({ amountSol: 1 }), market());
    expect(DEFAULT_FILL_MODEL.commissionPct).toBe(0.25);
    expect(r.feeSol).toBeGreaterThan(0);
  });
});

// Regression guard for the #5 audit finding: slippage is SIZE- and LIQUIDITY-
// dependent (constant-product impact), never a fixed haircut. This is the property
// that keeps paper P&L honest on thin pump.fun pools (the dogwifhat-slippage case).
describe('computeFill — slippage scales with size and liquidity', () => {
  it('a bigger buy suffers more price impact than a smaller one', () => {
    const small = computeFill(buy({ amountSol: 1 }), market(), FRICTIONLESS);
    const big = computeFill(buy({ amountSol: 10 }), market(), FRICTIONLESS);
    expect(big.priceImpactPct).toBeGreaterThan(small.priceImpactPct);
    // dx/x is linear: 10 SOL on a 100-SOL pool ≈ 10× the impact of 1 SOL.
    expect(big.priceImpactPct).toBeCloseTo(small.priceImpactPct * 10, 4);
  });

  it('the same order impacts a thinner pool more', () => {
    const deep = computeFill(buy({ amountSol: 5 }), market({ liquiditySol: 100 }), FRICTIONLESS);
    const thin = computeFill(buy({ amountSol: 5 }), market({ liquiditySol: 20 }), FRICTIONLESS);
    expect(thin.priceImpactPct).toBeGreaterThan(deep.priceImpactPct);
  });

  it('a bigger sell suffers more price impact than a smaller one', () => {
    const small = computeFill(sell({ tokenAmount: '1000000000' }), market(), FRICTIONLESS); // 1000 tokens
    const big = computeFill(sell({ tokenAmount: '10000000000' }), market(), FRICTIONLESS); // 10000 tokens
    expect(big.priceImpactPct).toBeGreaterThan(small.priceImpactPct);
  });
});
