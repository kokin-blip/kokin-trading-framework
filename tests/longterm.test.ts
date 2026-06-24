import { describe, expect, it } from 'vitest';
import { sma, rsi } from '../src/core/market/indicators';
import {
  evaluateLongTerm,
  backtestLongTerm,
  realizedVolatilityPct,
  DEFAULT_LONG_TERM_PARAMS,
} from '../src/core/market';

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
function rampThenDip(
  rampDays: number,
  rampStep: number,
  dipDays: number,
  dipStep: number,
): number[] {
  const out: number[] = [];
  let v = 50;
  for (let i = 0; i < rampDays; i++) {
    out.push(v);
    v += rampStep;
  }
  for (let i = 0; i < dipDays; i++) {
    v -= dipStep;
    out.push(v);
  }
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

describe('realizedVolatilityPct', () => {
  it('is ~0 for a flat series and positive for a choppy one', () => {
    expect(realizedVolatilityPct(Array(40).fill(100))).toBeCloseTo(0, 6);
    const choppy = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 100 : 110));
    expect(realizedVolatilityPct(choppy)!).toBeGreaterThan(50);
  });

  it('is null without enough history', () => {
    expect(realizedVolatilityPct([100, 101, 102], 30)).toBeNull();
  });
});

describe('evaluateLongTerm — Fear & Greed + volatility overlay', () => {
  // Build an above-trend tail (length 35, so the 30-day vol window is clean of the
  // head→tail jump) that alternates +up / −down each day to control RSI & volatility.
  function build(start: number, up: number, down: number, n = 35): number[] {
    let v = start;
    const tail = [v];
    for (let i = 0; i < n; i++) {
      v += i % 2 === 0 ? up : -down;
      tail.push(v);
    }
    return series(100, tail);
  }

  const fearHold = build(125, 0.8, 1.4); // calm, bull, RSI ~46 (≤50) → base HOLD
  const greedHold = build(120, 1.5, 1.0); // calm, bull, RSI ~65 (≥55, <70) → base HOLD
  const volatileHold = build(120, 12, 12); // volatile, bull, RSI ~53 → base HOLD

  it('with no context, behaves exactly like the base model (HOLD)', () => {
    expect(evaluateLongTerm(fearHold).action).toBe('hold');
    expect(evaluateLongTerm(greedHold).action).toBe('hold');
    expect(evaluateLongTerm(volatileHold).action).toBe('hold');
  });

  it('exposes volatility + regime fields', () => {
    expect(evaluateLongTerm(greedHold).volatilityPct).not.toBeNull();
    expect(evaluateLongTerm(greedHold).regime).toBe('calm');
    expect(evaluateLongTerm(volatileHold).regime).toBe('volatile');
  });

  it('extreme fear in a bull uptrend nudges a HOLD to ACCUMULATE', () => {
    const base = evaluateLongTerm(fearHold);
    expect(base.regime).toBe('calm');
    expect(base.rsi!).toBeLessThanOrEqual(50);
    const a = evaluateLongTerm(fearHold, DEFAULT_LONG_TERM_PARAMS, { fearGreed: 10 });
    expect(a.action).toBe('accumulate');
    expect(a.rationale).toMatch(/fear/i);
  });

  it('extreme greed while extended nudges a HOLD to TRIM', () => {
    const base = evaluateLongTerm(greedHold);
    expect(base.rsi!).toBeGreaterThanOrEqual(55);
    const a = evaluateLongTerm(greedHold, DEFAULT_LONG_TERM_PARAMS, { fearGreed: 90 });
    expect(a.action).toBe('trim');
    expect(a.rationale).toMatch(/greed/i);
  });

  it('leaves a HOLD alone at neutral sentiment', () => {
    expect(evaluateLongTerm(fearHold, DEFAULT_LONG_TERM_PARAMS, { fearGreed: 50 }).action).toBe(
      'hold',
    );
  });

  it('does NOT override a broken trend (EXIT) regardless of fear', () => {
    const bear = series(100, [80, 79, 78, 77, 76]);
    expect(evaluateLongTerm(bear, DEFAULT_LONG_TERM_PARAMS, { fearGreed: 5 }).action).toBe('exit');
  });

  it('a volatile tape demands a stronger lean before the sentiment nudge fires', () => {
    const a = evaluateLongTerm(volatileHold);
    expect(a.regime).toBe('volatile');
    expect(a.action).toBe('hold');
    // RSI ~53 > the volatile fear threshold (45) → the fear nudge is gated out.
    expect(evaluateLongTerm(volatileHold, DEFAULT_LONG_TERM_PARAMS, { fearGreed: 10 }).action).toBe(
      'hold',
    );
  });
});
