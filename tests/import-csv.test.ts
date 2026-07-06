import { describe, expect, it } from 'vitest';
import { parsePortfolioCsv } from '../src/core/portfolio/import-csv';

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
});
