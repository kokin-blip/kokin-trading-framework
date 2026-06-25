import { describe, expect, it } from 'vitest';
import { evaluateCircuitBreaker, breakerAllowsBuy } from '../src/core/execution';

describe('evaluateCircuitBreaker', () => {
  it('is ok when up or down less than half the limit', () => {
    expect(evaluateCircuitBreaker(100, 105, 5).level).toBe('ok'); // up
    expect(evaluateCircuitBreaker(100, 98, 5)).toMatchObject({ level: 'ok', drawdownPct: 2 });
  });

  it('cautions at half the limit, trips at the limit', () => {
    expect(evaluateCircuitBreaker(100, 97.4, 5).level).toBe('caution'); // 2.6% ≥ 2.5%
    expect(evaluateCircuitBreaker(100, 95, 5).level).toBe('tripped'); // 5% ≥ 5%
    expect(evaluateCircuitBreaker(100, 90, 5).level).toBe('tripped');
  });

  it('reports a gain as 0 drawdown and degrades safely', () => {
    expect(evaluateCircuitBreaker(100, 120, 5).drawdownPct).toBe(0);
    expect(evaluateCircuitBreaker(0, 50, 5).level).toBe('ok');
    expect(evaluateCircuitBreaker(100, 50, 0).level).toBe('ok');
  });
});

describe('breakerAllowsBuy', () => {
  it('blocks everything when tripped, only high conviction when cautious, all when ok', () => {
    expect(breakerAllowsBuy('tripped', 0.9)).toBe(false);
    expect(breakerAllowsBuy('caution', 0.4)).toBe(false);
    expect(breakerAllowsBuy('caution', 0.6)).toBe(true);
    expect(breakerAllowsBuy('ok', 0.1)).toBe(true);
  });
});
