import { describe, expect, it } from 'vitest';
import { sma, rsi } from '../src/core/market/indicators';
import { evaluateLongTerm, backtestLongTerm, DEFAULT_LONG_TERM_PARAMS } from '../src/core/market';

describe('indicators', () => {
  it('sma averages the last N values, null when too short', () => {
    expect(sma([1, 2, 3, 4], 2)).toBe(3.5);
    expect(sma([1, 2, 3, 4], 4)).toBe(2.5);
    expect(sma([1, 2], 3)).toBeNull();
  });

  it('rsi is 100 for a monotonic rise and ~low for a fall', () => {
    const rising = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(rising, 14)).toBe(100);
    const falling = Array.from({ length: 30 }, (_, i) => 100 - i);
    expect(rsi(falling, 14)).toBe(0);
    expect(rsi([1, 2, 3], 14)).toBeNull(); // too short
  });
});

// Build a 220-long close series ending at `last`, with all prior values at `base`,
// so SMA200 ≈ base and we control price-vs-trend + the recent RSI move.
function series(base: number, tail: number[]): number[] {
  const head = Array.from({ length: 220 - tail.length }, () => base);
  return [...head, ...tail];
}

// A long uptrend (lifts price well above the lagging 200-day SMA) followed by a
// sharp recent dip (drives RSI low) — i.e. an above-trend, oversold pullback.
function rampThenDip(rampDays: number, rampStep: number, dipDays: number, dipStep: number): number[] {
  const out: number[] = [];
  let v = 50;
  for (let i = 0; i < rampDays; i++) { out.push(v); v += rampStep; }
  for (let i = 0; i < dipDays; i++) { v -= dipStep; out.push(v); }
  return out;
}

describe('evaluateLongTerm (trend + buy-the-dip)', () => {
  it('EXIT when price is below the 200-day trend', () => {
    const closes = series(100, [80, 79, 78, 77, 76]); // well under the ~100 trend
    const a = evaluateLongTerm(closes);
    expect(a.bull).toBe(false);
    expect(a.action).toBe('exit');
  });

  it('ACCUMULATE on an RSI dip while above the trend', () => {
    // Strong uptrend (price ≫ 200-day SMA) with a sharp recent pullback → low RSI.
    const closes = rampThenDip(210, 2, 16, 6); // price≈374, sma200≈296, rsi≈13
    const a = evaluateLongTerm(closes);
    expect(a.bull).toBe(true);
    expect(a.rsi).not.toBeNull();
    expect(a.rsi!).toBeLessThanOrEqual(DEFAULT_LONG_TERM_PARAMS.rsiOversold);
    expect(a.action).toBe('accumulate');
  });

  it('TRIM when above the trend and overbought', () => {
    const closes = series(100, [120, 124, 129, 135, 142, 150, 160]); // strong rally → high RSI
    const a = evaluateLongTerm(closes);
    expect(a.bull).toBe(true);
    expect(a.rsi!).toBeGreaterThanOrEqual(DEFAULT_LONG_TERM_PARAMS.rsiOverbought);
    expect(a.action).toBe('trim');
  });

  it('HOLD when above trend with neutral RSI', () => {
    // Gentle alternating drift above trend → mid RSI.
    const tail = Array.from({ length: 20 }, (_, i) => 120 + (i % 2 === 0 ? 1 : -1));
    const a = evaluateLongTerm(series(100, tail));
    expect(a.bull).toBe(true);
    expect(a.action).toBe('hold');
  });

  it('HOLD with a clear reason when history is too short', () => {
    const a = evaluateLongTerm([100, 101, 102]);
    expect(a.action).toBe('hold');
    expect(a.rationale).toMatch(/insufficient/i);
  });
});

describe('backtestLongTerm', () => {
  it('returns null without enough history', () => {
    expect(backtestLongTerm([1, 2, 3])).toBeNull();
  });

  it('produces a coherent result over a year of data', () => {
    // A steady uptrend then a crash: the strategy should stay in during the rise
    // and exit into the crash, so it beats buy-and-hold and limits drawdown.
    const up = Array.from({ length: 260 }, (_, i) => 50 + i); // 50 → 309
    const crash = Array.from({ length: 60 }, (_, i) => 309 - i * 4); // sharp decline
    const bt = backtestLongTerm([...up, ...crash])!;
    expect(bt).not.toBeNull();
    expect(bt.days).toBe(120); // 320 closes − 200 trend warmup
    expect(bt.equityCurve.length).toBe(120);
    expect(bt.exposurePct).toBeGreaterThan(0);
    expect(bt.exposurePct).toBeLessThanOrEqual(100);
    expect(bt.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    // Timing the trend should beat simply holding through the crash.
    expect(bt.totalReturnPct).toBeGreaterThan(bt.buyHoldReturnPct);
  });

  it('stays flat (no trades, no return) on a permanent downtrend', () => {
    const down = Array.from({ length: 320 }, (_, i) => 1000 - i * 2); // always falling
    const bt = backtestLongTerm(down)!;
    // Below the 200-day average throughout → never invested.
    expect(bt.trades).toBe(0);
    expect(bt.exposurePct).toBe(0);
    expect(bt.totalReturnPct).toBeCloseTo(0, 6);
    expect(bt.buyHoldReturnPct).toBeLessThan(0); // holding would have lost
  });
});
