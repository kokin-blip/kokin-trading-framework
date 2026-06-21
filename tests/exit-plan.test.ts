import { describe, it, expect } from 'vitest';
import { evaluateExitPlan, type PositionMark } from '../src/core/decision';
import type { ExitPlan, ExitRung } from '../src/core/types/exit';

const NOW = 1_700_000_000_000;
const MINT = 'MINT1111111111111111111111111111111111111111';

function makeRung(overrides: Partial<ExitRung> = {}): ExitRung {
  return { trigger: 'take_profit', threshold: 2, sellFraction: 0.5, ...overrides };
}

function makePlan(overrides: Partial<ExitPlan> = {}): ExitPlan {
  return {
    mint: MINT,
    rungs: [],
    hardStopLossPct: null,
    active: true,
    createdAt: NOW - 60_000,
    ...overrides,
  };
}

function makeMark(overrides: Partial<PositionMark> = {}): PositionMark {
  return { avgEntrySol: 1, remainingFraction: 1, peakPriceSol: 1, ...overrides };
}

const NONE: ReadonlySet<number> = new Set();

describe('evaluateExitPlan — gating', () => {
  it('returns nothing for an inactive plan', () => {
    const plan = makePlan({ active: false, rungs: [makeRung()] });
    const out = evaluateExitPlan(plan, makeMark(), 5, NONE, NOW);
    expect(out.actions).toEqual([]);
    expect(out.hardStopFired).toBe(false);
  });

  it('returns nothing when the position is already closed', () => {
    const plan = makePlan({ rungs: [makeRung()] });
    const out = evaluateExitPlan(plan, makeMark({ remainingFraction: 0 }), 5, NONE, NOW);
    expect(out.actions).toEqual([]);
  });
});

describe('evaluateExitPlan — take-profit', () => {
  it('fires when price reaches the entry multiple', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'take_profit', threshold: 2, sellFraction: 0.5 })] });
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 2, NONE, NOW);
    expect(out.actions).toHaveLength(1);
    expect(out.actions[0]?.signal.type).toBe('sell');
    expect(out.actions[0]?.sellFraction).toBe(0.5);
    expect(out.actions[0]?.source).toBe(0);
    expect(out.firedRungs).toEqual([0]);
    expect(out.actions[0]?.signal.reason).toContain('2× entry');
  });

  it('does not fire below the multiple', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'take_profit', threshold: 3 })] });
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 2, NONE, NOW);
    expect(out.actions).toEqual([]);
  });

  it('skips rungs already spent so they do not refire', () => {
    const plan = makePlan({ rungs: [makeRung({ threshold: 2 })] });
    const out = evaluateExitPlan(plan, makeMark(), 5, new Set([0]), NOW);
    expect(out.actions).toEqual([]);
  });
});

describe('evaluateExitPlan — laddered exits', () => {
  it('fires every unspent rung that the price has passed, in order', () => {
    const plan = makePlan({
      rungs: [
        makeRung({ trigger: 'take_profit', threshold: 2, sellFraction: 0.5 }),
        makeRung({ trigger: 'take_profit', threshold: 5, sellFraction: 0.5 }),
        makeRung({ trigger: 'take_profit', threshold: 10, sellFraction: 1 }),
      ],
    });
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 6, NONE, NOW);
    expect(out.firedRungs).toEqual([0, 1]); // 2× and 5× fired, 10× not yet
    expect(out.actions.map((a) => a.sellFraction)).toEqual([0.5, 0.5]);
  });

  it('fires only the next rung once an earlier one is spent', () => {
    const plan = makePlan({
      rungs: [
        makeRung({ trigger: 'take_profit', threshold: 2, sellFraction: 0.5 }),
        makeRung({ trigger: 'take_profit', threshold: 5, sellFraction: 1 }),
      ],
    });
    const out = evaluateExitPlan(plan, makeMark(), 6, new Set([0]), NOW);
    expect(out.firedRungs).toEqual([1]);
    expect(out.actions[0]?.sellFraction).toBe(1);
  });
});

describe('evaluateExitPlan — stop-loss & trailing', () => {
  it('fires a stop-loss when price falls to the multiple', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'stop_loss', threshold: 0.5, sellFraction: 1 })] });
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 0.4, NONE, NOW);
    expect(out.actions).toHaveLength(1);
    expect(out.actions[0]?.signal.confidence).toBe(0.9);
    expect(out.actions[0]?.signal.reason).toContain('Stop-loss');
  });

  it('fires a trailing stop on drawdown from peak', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'trailing_stop', threshold: 0.2, sellFraction: 1 })] });
    // peak 10, 20% drawdown line = 8; price 7.5 is below it
    const out = evaluateExitPlan(plan, makeMark({ peakPriceSol: 10 }), 7.5, NONE, NOW);
    expect(out.actions).toHaveLength(1);
    expect(out.actions[0]?.signal.reason).toContain('below peak');
  });

  it('does not trail-fire while price holds near the peak', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'trailing_stop', threshold: 0.2 })] });
    const out = evaluateExitPlan(plan, makeMark({ peakPriceSol: 10 }), 9, NONE, NOW);
    expect(out.actions).toEqual([]);
  });
});

describe('evaluateExitPlan — time & manual', () => {
  it('fires a time exit once the timestamp is reached', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'time', threshold: NOW - 1, sellFraction: 1 })] });
    expect(evaluateExitPlan(plan, makeMark(), 1, NONE, NOW).actions).toHaveLength(1);
  });

  it('never auto-fires a manual rung', () => {
    const plan = makePlan({ rungs: [makeRung({ trigger: 'manual', threshold: 0, sellFraction: 1 })] });
    expect(evaluateExitPlan(plan, makeMark(), 999, NONE, NOW).actions).toEqual([]);
  });
});

describe('evaluateExitPlan — hard stop-loss', () => {
  it('exits the full position and pre-empts the ladder', () => {
    const plan = makePlan({
      hardStopLossPct: -60,
      rungs: [makeRung({ trigger: 'take_profit', threshold: 2 })],
    });
    // entry 1, price 0.3 => -70% move, past the -60% hard stop
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 0.3, NONE, NOW);
    expect(out.hardStopFired).toBe(true);
    expect(out.actions).toHaveLength(1);
    expect(out.actions[0]?.sellFraction).toBe(1);
    expect(out.actions[0]?.source).toBe('hard_stop');
    expect(out.firedRungs).toEqual([]);
  });

  it('does not fire the hard stop above the limit', () => {
    const plan = makePlan({ hardStopLossPct: -60 });
    const out = evaluateExitPlan(plan, makeMark({ avgEntrySol: 1 }), 0.5, NONE, NOW); // -50%
    expect(out.hardStopFired).toBe(false);
    expect(out.actions).toEqual([]);
  });
});
