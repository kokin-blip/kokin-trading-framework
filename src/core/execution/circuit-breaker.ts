/**
 * Daily-loss circuit breaker (BUILD_PLAN 5.6A — protected execution). A trading
 * bot without a drawdown cap can bleed indefinitely; the standard guard is a
 * daily loss limit that halts new entries once breached. Two-tier (research):
 *  - at 50% of the limit → CAUTION (cut risk — only the highest-conviction buys);
 *  - at 100% → TRIPPED (halt new buys + disarm the auto-trader until the day rolls).
 * Pure: a function of the day-start equity, current equity, and the limit only.
 */

/** Where the day's drawdown sits relative to the daily loss limit. */
export type BreakerLevel = 'ok' | 'caution' | 'tripped';

export interface BreakerEval {
  level: BreakerLevel;
  /** Loss from the day-start equity, percent (0 when flat/up). */
  drawdownPct: number;
}

/**
 * Evaluate the breaker. `drawdownPct` is the loss since the day started (a gain
 * reads as 0). CAUTION at ≥50% of the limit, TRIPPED at ≥100%. Degrades to `ok`
 * with a non-positive start equity or limit.
 */
export function evaluateCircuitBreaker(
  startEquity: number,
  currentEquity: number,
  limitPct: number,
): BreakerEval {
  if (!(startEquity > 0) || !(limitPct > 0)) return { level: 'ok', drawdownPct: 0 };
  const drawdownPct = Math.max(0, ((startEquity - currentEquity) / startEquity) * 100);
  const level: BreakerLevel =
    drawdownPct >= limitPct ? 'tripped' : drawdownPct >= limitPct * 0.5 ? 'caution' : 'ok';
  return { level, drawdownPct };
}

/**
 * Whether a buy of the given conviction (0–1) is allowed at this breaker level.
 * Tripped blocks everything; caution admits only above-average conviction (the
 * "cut risk at 50%" tier); ok allows all.
 */
export function breakerAllowsBuy(level: BreakerLevel, conviction: number): boolean {
  if (level === 'tripped') return false;
  if (level === 'caution') return conviction >= 0.5;
  return true;
}
