import { describe, expect, it } from 'vitest';
import { previewSaleTax, compareSaleTax, DEFAULT_TAX_RATES } from '../src/core/portfolio/tax-aware';
import type { AssetRef, TaxLot } from '../src/core/types';

const YEAR = 365 * 24 * 60 * 60 * 1000;
const NOW = 2_000_000_000_000;

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}

function lot(id: string, quantity: number, costUsd: number, acquiredAt: number): TaxLot {
  return { id, asset: asset('BTC'), quantity, remaining: quantity, costUsd, acquiredAt, source: 'manual', externalId: null };
}

// Old + cheap (long-term, big embedded gain) vs recent + expensive (short-term, small gain).
const longCheap = () => lot('A', 1, 10_000, NOW - 2 * YEAR);
const shortPricey = () => lot('B', 1, 28_000, NOW - 30 * 24 * 60 * 60 * 1000);

describe('previewSaleTax', () => {
  it('splits gains by holding period and estimates tax at the assumed rates', () => {
    // Sell 1 BTC for $30k, FIFO draws the long-term $10k lot → $20k long gain.
    const p = previewSaleTax([longCheap(), shortPricey()], 'BTC', 1, 30_000, 'fifo', DEFAULT_TAX_RATES, NOW);
    expect(p.longTermGainUsd).toBeCloseTo(20_000, 6);
    expect(p.shortTermGainUsd).toBeCloseTo(0, 6);
    expect(p.estTaxUsd).toBeCloseTo(20_000 * 0.15, 6);
    expect(p.netProceedsUsd).toBeCloseTo(30_000 - 3_000, 6);
    expect(p.shortfall).toBe(0);
  });

  it('LIFO draws the short-term lot instead — higher rate on a smaller gain', () => {
    const p = previewSaleTax([longCheap(), shortPricey()], 'BTC', 1, 30_000, 'lifo', DEFAULT_TAX_RATES, NOW);
    expect(p.shortTermGainUsd).toBeCloseTo(2_000, 6);
    expect(p.longTermGainUsd).toBeCloseTo(0, 6);
    expect(p.estTaxUsd).toBeCloseTo(2_000 * 0.24, 6);
  });

  it('losses produce negative estimated tax (an offset), and shortfall is reported', () => {
    const p = previewSaleTax([shortPricey()], 'BTC', 1, 20_000, 'fifo', DEFAULT_TAX_RATES, NOW);
    expect(p.totalGainUsd).toBeCloseTo(-8_000, 6);
    expect(p.estTaxUsd).toBeLessThan(0);
    const over = previewSaleTax([shortPricey()], 'BTC', 3, 60_000, 'fifo', DEFAULT_TAX_RATES, NOW);
    expect(over.shortfall).toBeCloseTo(2, 6);
  });
});

describe('compareSaleTax', () => {
  it('names the cheapest method and quantifies savings vs the current one', () => {
    // Selling 1 BTC at $30k: LIFO ($480 tax) beats FIFO ($3,000 tax).
    const c = compareSaleTax([longCheap(), shortPricey()], 'BTC', 1, 30_000, 'fifo', DEFAULT_TAX_RATES, NOW);
    expect(c.previews).toHaveLength(4);
    expect(c.cheapest).toBe('lifo');
    expect(c.savingsVsCurrentUsd).toBeCloseTo(3_000 - 480, 6);
    expect(c.note).toContain('LIFO');
    expect(c.harvestsLoss).toBe(false);
  });

  it('flags a harvest when the current method realizes a net loss', () => {
    const c = compareSaleTax([shortPricey()], 'BTC', 1, 20_000, 'fifo', DEFAULT_TAX_RATES, NOW);
    expect(c.harvestsLoss).toBe(true);
    expect(c.note).toContain('tax-loss harvest');
  });

  it('says so when the current method is already optimal', () => {
    const c = compareSaleTax([longCheap(), shortPricey()], 'BTC', 1, 30_000, 'lifo', DEFAULT_TAX_RATES, NOW);
    expect(c.cheapest).toBe('lifo');
    expect(c.savingsVsCurrentUsd).toBeCloseTo(0, 6);
    expect(c.note).toContain('near-)optimal');
  });
});
