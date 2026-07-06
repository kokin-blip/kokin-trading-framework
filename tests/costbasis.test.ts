import { describe, expect, it } from 'vitest';
import { disposeLots, lotFromReversedDisposal } from '../src/core/portfolio/costbasis';
import type { AssetRef, Disposal, TaxLot } from '../src/core/types';

const YEAR = 365 * 24 * 60 * 60 * 1000;
const NOW = 2_000_000_000_000;

function asset(id: string): AssetRef {
  return { id, symbol: id, name: id, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}

function lot(
  id: string,
  assetId: string,
  quantity: number,
  costUsd: number,
  acquiredAt: number,
  remaining = quantity,
): TaxLot {
  return { id, asset: asset(assetId), quantity, remaining, costUsd, acquiredAt, source: 'manual', externalId: null };
}

// BTC lots: A is old (long-term) + cheap; B is recent (short-term) + expensive.
const lotA = () => lot('A', 'BTC', 1, 10_000, NOW - 2 * YEAR); // long, $10k/unit
const lotB = () => lot('B', 'BTC', 1, 20_000, NOW - 30 * 24 * 60 * 60 * 1000); // short, $20k/unit

describe('disposeLots — source', () => {
  it('defaults disposals to manual and accepts an explicit source', () => {
    expect(disposeLots([lotA()], 'BTC', 1, 30_000, 'fifo', NOW).disposals[0]!.source).toBe('manual');
    expect(
      disposeLots([lotA()], 'BTC', 1, 30_000, 'fifo', NOW, 'coinbase').disposals[0]!.source,
    ).toBe('coinbase');
  });
});

describe('lotFromReversedDisposal', () => {
  const disp = (over: Partial<Disposal> = {}): Disposal => ({
    id: 'BTC-123-short',
    asset: asset('BTC'),
    quantity: 0.5,
    proceedsUsd: 15_000,
    costBasisUsd: 8_000,
    realizedPnlUsd: 7_000,
    longTerm: false,
    disposedAt: NOW,
    method: 'fifo',
    source: 'manual',
    ...over,
  });

  it('restores quantity + cost basis exactly, as an open manual lot', () => {
    const lotOut = lotFromReversedDisposal(disp(), 'new-id');
    expect(lotOut.id).toBe('new-id');
    expect(lotOut.quantity).toBe(0.5);
    expect(lotOut.remaining).toBe(0.5);
    expect(lotOut.costUsd).toBe(8_000);
    expect(lotOut.source).toBe('manual');
    expect(lotOut.externalId).toBeNull();
  });

  it('reconstructs acquiredAt to preserve the holding-period class', () => {
    // A restored long-term disposal must date > 1 year before the sale…
    const long = lotFromReversedDisposal(disp({ longTerm: true }), 'x');
    expect(NOW - long.acquiredAt).toBeGreaterThan(YEAR);
    // …and re-disposing it stays long-term.
    expect(disposeLots([long], 'BTC', 0.5, 100, 'fifo', NOW).disposals[0]!.longTerm).toBe(true);
    // A short-term one dates at the sale (< 1 year).
    const short = lotFromReversedDisposal(disp({ longTerm: false }), 'y');
    expect(short.acquiredAt).toBe(NOW);
  });

  it('round-trips a $0-cost lot (the on-chain-import case) without conjuring value', () => {
    const lotOut = lotFromReversedDisposal(disp({ costBasisUsd: 0, quantity: 0.000439 }), 'z');
    expect(lotOut.costUsd).toBe(0);
    expect(lotOut.quantity).toBe(0.000439);
  });
});

describe('disposeLots — method ordering', () => {
  it('FIFO consumes the oldest lot first', () => {
    const { disposals, updatedLots, shortfall } = disposeLots([lotA(), lotB()], 'BTC', 1, 30_000, 'fifo', NOW);
    expect(shortfall).toBe(0);
    expect(disposals).toHaveLength(1);
    expect(disposals[0]).toMatchObject({ quantity: 1, costBasisUsd: 10_000, realizedPnlUsd: 20_000, longTerm: true });
    // A fully consumed (dropped), B intact.
    expect(updatedLots.map((l) => l.id)).toEqual(['B']);
    expect(updatedLots[0]!.remaining).toBe(1);
  });

  it('LIFO consumes the newest lot first', () => {
    const { disposals, updatedLots } = disposeLots([lotA(), lotB()], 'BTC', 1, 30_000, 'lifo', NOW);
    expect(disposals[0]).toMatchObject({ costBasisUsd: 20_000, realizedPnlUsd: 10_000, longTerm: false });
    expect(updatedLots.map((l) => l.id)).toEqual(['A']);
  });

  it('HIFO consumes the highest cost-per-unit lot first', () => {
    const { disposals, updatedLots } = disposeLots([lotA(), lotB()], 'BTC', 1, 30_000, 'hifo', NOW);
    expect(disposals[0]).toMatchObject({ costBasisUsd: 20_000, longTerm: false }); // B is pricier
    expect(updatedLots.map((l) => l.id)).toEqual(['A']);
  });

  it('average uses a single pooled cost per unit', () => {
    const { disposals } = disposeLots([lotA(), lotB()], 'BTC', 1, 30_000, 'average', NOW);
    // pooled = (10k + 20k) / 2 = 15k/unit
    expect(disposals[0]!.costBasisUsd).toBe(15_000);
    expect(disposals[0]!.realizedPnlUsd).toBe(15_000);
  });
});

describe('disposeLots — holding-period split', () => {
  it('splits one sale into short- and long-term disposals with pro-rata proceeds', () => {
    const { disposals, updatedLots, shortfall } = disposeLots([lotA(), lotB()], 'BTC', 2, 60_000, 'fifo', NOW);
    expect(shortfall).toBe(0);
    expect(disposals).toHaveLength(2);

    const long = disposals.find((d) => d.longTerm)!;
    const short = disposals.find((d) => !d.longTerm)!;
    expect(long).toMatchObject({ quantity: 1, costBasisUsd: 10_000, proceedsUsd: 30_000, realizedPnlUsd: 20_000 });
    expect(short).toMatchObject({ quantity: 1, costBasisUsd: 20_000, proceedsUsd: 30_000, realizedPnlUsd: 10_000 });
    expect(updatedLots).toHaveLength(0); // both consumed
  });

  it('treats exactly one year as short-term (IRS: long needs MORE than a year)', () => {
    const exactlyOneYear = lot('E', 'BTC', 1, 100, NOW - YEAR);
    expect(disposeLots([exactlyOneYear], 'BTC', 1, 200, 'fifo', NOW).disposals[0]!.longTerm).toBe(false);
    const oneMsOver = lot('E', 'BTC', 1, 100, NOW - YEAR - 1);
    expect(disposeLots([oneMsOver], 'BTC', 1, 200, 'fifo', NOW).disposals[0]!.longTerm).toBe(true);
  });
});

describe('disposeLots — partial + edge cases', () => {
  it('partially consumes a lot, reducing remaining', () => {
    const big = lot('C', 'ETH', 10, 1_000, NOW - 2 * YEAR); // $100/unit
    const { disposals, updatedLots } = disposeLots([big], 'ETH', 3, 600, 'fifo', NOW);
    expect(disposals[0]).toMatchObject({ quantity: 3, costBasisUsd: 300, realizedPnlUsd: 300, longTerm: true });
    expect(updatedLots).toHaveLength(1);
    expect(updatedLots[0]!.remaining).toBe(7);
  });

  it('reports a shortfall when lots are exhausted', () => {
    const { disposals, shortfall, updatedLots } = disposeLots([lotA()], 'BTC', 3, 90_000, 'fifo', NOW);
    expect(shortfall).toBe(2); // only 1 unit was available
    expect(disposals[0]!.quantity).toBe(1);
    expect(updatedLots).toHaveLength(0);
  });

  it('passes through lots of other assets untouched', () => {
    const eth = lot('E', 'ETH', 5, 5_000, NOW - 2 * YEAR);
    const { updatedLots } = disposeLots([lotA(), eth], 'BTC', 1, 30_000, 'fifo', NOW);
    const ethOut = updatedLots.find((l) => l.id === 'E')!;
    expect(ethOut.remaining).toBe(5);
  });

  it('does nothing for a non-positive quantity', () => {
    const { disposals, shortfall } = disposeLots([lotA()], 'BTC', 0, 0, 'fifo', NOW);
    expect(disposals).toHaveLength(0);
    expect(shortfall).toBe(0);
  });

  it('does nothing when no lots match the asset', () => {
    const { disposals, shortfall } = disposeLots([lotA()], 'SOL', 1, 100, 'fifo', NOW);
    expect(disposals).toHaveLength(0);
    expect(shortfall).toBe(1);
  });
});
