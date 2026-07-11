import { describe, expect, it } from 'vitest';
import { buildCsvImportPlan, parsePortfolioCsv } from '../src/core/portfolio/import-csv';
import type { AssetRef, TaxLot } from '../src/core/types/portfolio';

describe('parsePortfolioCsv', () => {
  it('parses common buy/sell rows and sorts them by date', () => {
    const csv = [
      'Date,Type,Symbol,Quantity,Total USD',
      '2024-02-01,Sell,BTC,0.1,5000',
      '2024-01-01,Buy,BTC,0.2,8000',
    ].join('\n');
    const r = parsePortfolioCsv(csv);
    expect(r.skipped).toEqual([]);
    expect(r.trades.map((t) => t.action)).toEqual(['buy', 'sell']);
    expect(r.trades[0]!.usd).toBe(8000);
  });

  it('handles quoted cells with commas', () => {
    const csv = 'Timestamp,Transaction Type,Asset,Quantity Transacted,Total\n"Jan 1, 2024",Buy,ETH,2,"$4,200.00"';
    const r = parsePortfolioCsv(csv);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.symbol).toBe('ETH');
    expect(r.trades[0]!.usd).toBe(4200);
  });

  it('skips unsupported transfers and malformed rows without failing the file', () => {
    const csv = [
      'Date,Type,Symbol,Quantity,Total USD',
      '2024-01-01,Transfer,BTC,1,100',
      '2024-01-02,Buy,,1,100',
      '2024-01-03,Buy,SOL,2,50',
    ].join('\n');
    const r = parsePortfolioCsv(csv);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.symbol).toBe('SOL');
    expect(r.skipped.map((s) => s.rowNumber)).toEqual([2, 3]);
  });

  it('parses a realistic Coinbase transaction report (BOM + preamble + fee-inclusive totals)', () => {
    const csv =
      '﻿' +
      [
        'Transactions',
        'User,Erick,erick@example.com',
        '"You can use this transaction report to inform your likely tax obligations."',
        '',
        'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes',
        'a1,2024-01-05T10:00:00Z,Buy,BTC,0.05,USD,"$40,000.00","$2,000.00","$2,029.90","$29.90",Bought 0.05 BTC',
        'a2,2024-02-10T10:00:00Z,Advanced Trade Buy,ETH,1.5,USD,"$2,600.00","$3,900.00","$3,912.00","$12.00",',
        'a3,2024-03-01T10:00:00Z,Staking Income,ETH,0.01,USD,"$3,000.00","$30.00","$30.00","$0.00",Received 0.01 ETH from staking',
        'a4,2024-03-15T10:00:00Z,Learning Reward,SOL,0.5,USD,$100.00,$50.00,$50.00,$0.00,',
        'a5,2024-04-01T10:00:00Z,Advanced Trade Sell,BTC,0.02,USD,"$65,000.00","$1,300.00","$1,296.10","$3.90",',
        'a6,2024-04-02T10:00:00Z,Send,BTC,0.01,USD,"$64,000.00","$640.00","$640.00","$0.00",Sent to cold wallet',
        'a7,2024-04-03T10:00:00Z,Convert,ETH,1,USD,"$3,100.00","$3,100.00","$3,100.00","$0.00",Converted 1 ETH to SOL',
        'a8,2024-04-04T10:00:00Z,Receive,USDC,100,USD,$1.00,$100.00,$100.00,$0.00,',
      ].join('\n');

    const r = parsePortfolioCsv(csv);
    expect(r.trades.map((t) => [t.action, t.symbol])).toEqual([
      ['buy', 'BTC'],
      ['buy', 'ETH'],
      ['reward', 'ETH'],
      ['reward', 'SOL'],
      ['sell', 'BTC'],
    ]);
    // Fee-inclusive total wins over subtotal: cost basis for buys, net proceeds for sells.
    expect(r.trades[0]!.usd).toBe(2029.9);
    expect(r.trades[1]!.usd).toBe(3912);
    expect(r.trades[4]!.usd).toBe(1296.1);
    // Rewards import at listed fair market value.
    expect(r.trades[2]!.usd).toBe(30);
    // Send / Convert / Receive skipped with the friendly transfer reason.
    const transferSkips = r.skipped.filter((s) => s.reason.includes("aren't imported"));
    expect(transferSkips).toHaveLength(3);
  });

  it('fails cleanly when no header row exists', () => {
    const r = parsePortfolioCsv('just some prose\nwith,no,headers\n1,2,3');
    expect(r.trades).toEqual([]);
    expect(r.skipped[0]!.reason).toMatch(/header row/i);
  });

  it('derives USD from price × quantity when no total column has a value', () => {
    const csv = ['Date,Side,Asset,Amount,Price', '2024-01-01,BUY,BTC,0.5,60000'].join('\n');
    const r = parsePortfolioCsv(csv);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]!.usd).toBe(30000);
  });

  it('gives identical rows in one file distinct, re-import-stable fingerprints', () => {
    const rows = [
      'Date,Type,Symbol,Quantity,Total USD',
      '2024-01-01,Buy,BTC,0.1,5000',
      '2024-01-01,Buy,BTC,0.1,5000',
      '2024-01-01,Buy,BTC,0.1,5000',
    ].join('\n');
    const a = parsePortfolioCsv(rows);
    const b = parsePortfolioCsv(rows);
    const fps = a.trades.map((t) => t.fingerprint);
    expect(new Set(fps).size).toBe(3);
    expect(fps[1]).toBe(`${fps[0]}#2`);
    expect(b.trades.map((t) => t.fingerprint)).toEqual(fps);
  });
});

const btc: AssetRef = { id: 'BTC', symbol: 'BTC', name: 'Bitcoin', coinbaseProductId: 'BTC-USD', coingeckoId: 'bitcoin' };
const eth: AssetRef = { id: 'ETH', symbol: 'ETH', name: 'Ethereum', coinbaseProductId: 'ETH-USD', coingeckoId: 'ethereum' };
const resolver = async (symbol: string): Promise<AssetRef | null> =>
  symbol === 'BTC' ? btc : symbol === 'ETH' ? eth : null;

function parseTrades(csv: string) {
  return parsePortfolioCsv(csv).trades;
}

describe('buildCsvImportPlan', () => {
  const csv = [
    'Date,Type,Symbol,Quantity,Total USD',
    '2024-01-01,Buy,BTC,0.2,8000',
    '2024-02-01,Staking Income,ETH,0.05,150',
    '2024-03-01,Sell,BTC,0.1,5000',
  ].join('\n');

  it('turns buys and rewards into lots and sells into disposals', async () => {
    const plan = await buildCsvImportPlan(parseTrades(csv), [], new Set(), 'fifo', resolver);
    expect(plan.newLotCount).toBe(2);
    expect(plan.newDisposals).toHaveLength(1);
    expect(plan.newDisposals[0]!.proceedsUsd).toBe(5000);
    const openBtc = plan.updatedOpenLots.find((l) => l.asset.id === 'BTC');
    expect(openBtc?.remaining).toBeCloseTo(0.1);
    const rewardLot = plan.updatedOpenLots.find((l) => l.asset.id === 'ETH');
    expect(rewardLot?.costUsd).toBe(150);
    expect(plan.importedFingerprints).toHaveLength(3);
    expect(plan.skipped).toEqual([]);
  });

  it('skips every row on re-import of the same file (duplicate protection)', async () => {
    const first = await buildCsvImportPlan(parseTrades(csv), [], new Set(), 'fifo', resolver);
    const second = await buildCsvImportPlan(
      parseTrades(csv),
      first.updatedOpenLots,
      new Set(first.importedFingerprints),
      'fifo',
      resolver,
    );
    expect(second.newLotCount).toBe(0);
    expect(second.newDisposals).toEqual([]);
    expect(second.deletedLotIds).toEqual([]);
    expect(second.updatedOpenLots).toEqual(first.updatedOpenLots);
    expect(second.skipped.map((s) => s.reason)).toEqual([
      'Already imported in a previous run (duplicate skipped).',
      'Already imported in a previous run (duplicate skipped).',
      'Already imported in a previous run (duplicate skipped).',
    ]);
  });

  it('imports only the new rows from an overlapping file', async () => {
    const first = await buildCsvImportPlan(parseTrades(csv), [], new Set(), 'fifo', resolver);
    const overlapping = `${csv}\n2024-04-01,Buy,ETH,1,3000`;
    const second = await buildCsvImportPlan(
      parseTrades(overlapping),
      first.updatedOpenLots,
      new Set(first.importedFingerprints),
      'fifo',
      resolver,
    );
    expect(second.newLotCount).toBe(1);
    expect(second.skipped).toHaveLength(3);
    expect(second.importedFingerprints).toHaveLength(1);
  });

  it('keeps the shortfall skip when a sell exceeds open lots and reports unknown symbols', async () => {
    const trades = parseTrades(
      ['Date,Type,Symbol,Quantity,Total USD', '2024-01-01,Sell,BTC,1,50000', '2024-01-02,Buy,DOGE,10,5'].join('\n'),
    );
    const openLots: TaxLot[] = [
      {
        id: 'lot-1',
        asset: btc,
        quantity: 0.4,
        remaining: 0.4,
        costUsd: 10000,
        acquiredAt: Date.parse('2023-01-01'),
        source: 'manual',
        externalId: null,
      },
    ];
    const plan = await buildCsvImportPlan(trades, openLots, new Set(), 'fifo', resolver);
    expect(plan.skipped.some((s) => s.reason.includes('Sell exceeded open BTC lots'))).toBe(true);
    expect(plan.skipped.some((s) => s.reason.includes('DOGE'))).toBe(true);
    expect(plan.newDisposals).toHaveLength(1);
    expect(plan.deletedLotIds).toEqual(['lot-1']);
  });

  it('dedupes a re-imported sell even after its lot was fully consumed and deleted', async () => {
    const sellOnly = ['Date,Type,Symbol,Quantity,Total USD', '2024-03-01,Sell,BTC,0.2,10000'].join('\n');
    const lot: TaxLot = {
      id: 'lot-1',
      asset: btc,
      quantity: 0.2,
      remaining: 0.2,
      costUsd: 8000,
      acquiredAt: Date.parse('2023-01-01'),
      source: 'manual',
      externalId: null,
    };
    const first = await buildCsvImportPlan(parseTrades(sellOnly), [lot], new Set(), 'fifo', resolver);
    expect(first.deletedLotIds).toEqual(['lot-1']);
    // The lot is gone from the book; only the fingerprint ledger can catch the re-import.
    const second = await buildCsvImportPlan(
      parseTrades(sellOnly),
      first.updatedOpenLots,
      new Set(first.importedFingerprints),
      'fifo',
      resolver,
    );
    expect(second.newDisposals).toEqual([]);
    expect(second.skipped[0]!.reason).toMatch(/already imported/i);
  });
});
