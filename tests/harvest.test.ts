import { describe, expect, it } from 'vitest';
import { harvestOpportunities } from '../src/core/portfolio/harvest';
import { disposalsToCsv, disposalYears } from '../src/core/portfolio/tax';
import type { AssetRef, TaxLot, Disposal } from '../src/core/types';

const NOW = new Date('2026-06-15T00:00:00Z').getTime();
const ONE_YEAR = 365 * 24 * 60 * 60 * 1000;

function asset(id: string): AssetRef {
  return { id, symbol: id, name: `${id} coin`, coinbaseProductId: `${id}-USD`, coingeckoId: id.toLowerCase() };
}

function lot(id: string, assetId: string, qty: number, costUsd: number, acquiredAt: number): TaxLot {
  return {
    id,
    asset: asset(assetId),
    quantity: qty,
    remaining: qty,
    costUsd,
    acquiredAt,
    source: 'manual',
    externalId: null,
  };
}

describe('harvestOpportunities', () => {
  it('finds nothing when everything is in the green', () => {
    const lots = [lot('1', 'BTC', 1, 50_000, NOW - ONE_YEAR)];
    const s = harvestOpportunities(lots, { BTC: 60_000 }, NOW);
    expect(s.opportunities).toHaveLength(0);
    expect(s.totalHarvestableLossUsd).toBe(0);
  });

  it('surfaces a losing position with the unrealized loss', () => {
    const lots = [lot('1', 'BTC', 1, 60_000, NOW)];
    const s = harvestOpportunities(lots, { BTC: 50_000 }, NOW);
    expect(s.opportunities).toHaveLength(1);
    expect(s.opportunities[0]!.unrealizedLossUsd).toBeCloseTo(-10_000, 5);
    expect(s.totalHarvestableLossUsd).toBeCloseTo(-10_000, 5);
  });

  it('splits the loss into short- vs long-term by holding period', () => {
    const lots = [
      lot('long', 'ETH', 1, 4000, NOW - ONE_YEAR - 86_400_000), // > 1y → long
      lot('short', 'ETH', 1, 4000, NOW - 1000), // < 1y → short
    ];
    const s = harvestOpportunities(lots, { ETH: 3000 }, NOW);
    expect(s.opportunities).toHaveLength(1);
    expect(s.opportunities[0]!.longTermLossUsd).toBeCloseTo(-1000, 5);
    expect(s.opportunities[0]!.shortTermLossUsd).toBeCloseTo(-1000, 5);
    expect(s.totalLongTermLossUsd).toBeCloseTo(-1000, 5);
    expect(s.totalShortTermLossUsd).toBeCloseTo(-1000, 5);
  });

  it('counts only the losing lots within a mixed position', () => {
    const lots = [
      lot('win', 'SOL', 10, 500, NOW), // cost 50/u, now 100 → winner, excluded
      lot('lose', 'SOL', 10, 2000, NOW), // cost 200/u, now 100 → -1000 loss
    ];
    const s = harvestOpportunities(lots, { SOL: 100 }, NOW);
    expect(s.opportunities).toHaveLength(1);
    expect(s.opportunities[0]!.quantity).toBe(10);
    expect(s.opportunities[0]!.unrealizedLossUsd).toBeCloseTo(-1000, 5);
  });

  it('skips unpriced assets', () => {
    const lots = [lot('1', 'XYZ', 1, 100, NOW)];
    const s = harvestOpportunities(lots, {}, NOW);
    expect(s.opportunities).toHaveLength(0);
  });
});

function disposal(id: string, pnl: number, longTerm: boolean, disposedAt: number): Disposal {
  return {
    id,
    asset: asset('BTC'),
    quantity: 0.5,
    proceedsUsd: 1000 + pnl,
    costBasisUsd: 1000,
    realizedPnlUsd: pnl,
    longTerm,
    disposedAt,
    method: 'fifo',
    source: 'manual',
  };
}

describe('disposalsToCsv', () => {
  const d2026 = disposal('a', 250, true, new Date('2026-03-01T00:00:00Z').getTime());
  const d2025 = disposal('b', -100, false, new Date('2025-08-01T00:00:00Z').getTime());

  it('emits a header plus one row per disposal, oldest-first', () => {
    const csv = disposalsToCsv([d2026, d2025]);
    const lines = csv.split('\n');
    expect(lines[0]).toContain('Asset,Symbol,Quantity,Date Sold');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('2025-08-01'); // oldest first
    expect(lines[2]).toContain('2026-03-01');
  });

  it('filters to a calendar year', () => {
    const csv = disposalsToCsv([d2026, d2025], 2026);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Long');
    expect(lines[1]).toContain('250.00');
  });

  it('quotes cells containing commas', () => {
    const tricky: Disposal = { ...d2026, asset: { ...asset('BTC'), name: 'Bitcoin, the OG' } };
    const csv = disposalsToCsv([tricky]);
    expect(csv).toContain('"Bitcoin, the OG"');
  });
});

describe('disposalYears', () => {
  it('returns distinct years, newest first', () => {
    const years = disposalYears([
      disposal('a', 1, true, new Date('2024-06-15T12:00:00Z').getTime()),
      disposal('b', 1, true, new Date('2026-06-15T12:00:00Z').getTime()),
      disposal('c', 1, true, new Date('2026-09-15T12:00:00Z').getTime()),
    ]);
    expect(years).toEqual([2026, 2024]);
  });
});
