import { describe, expect, it } from 'vitest';
import { pickAutoStrategy, MIN_PICK_DAYS } from '../src/core/execution/strategy-pick';
import type {
  StrategyBacktestResult,
  StrategyMetrics,
  TrackResult,
} from '../src/core/execution/strategy-backtest';
import type { ConcreteAutoStrategy, NetProfitabilityReport } from '../src/core/execution';

function metrics(over: Partial<StrategyMetrics>): StrategyMetrics {
  return {
    totalReturnPct: 0,
    annualizedReturnPct: 0,
    maxDrawdownPct: 0,
    volatilityPct: 0,
    sharpe: null,
    sortino: null,
    calmar: null,
    ...over,
  };
}

function track(over: Partial<StrategyMetrics>): TrackResult {
  return {
    equity: [],
    metrics: metrics(over),
    costs: { turnoverUsd: 0, totalCostUsd: 0, costPctOfStart: 0, events: 0 },
  };
}

/** A scoreboard fixture with per-track metric overrides. */
function scoreboard(
  days: number,
  tracks: Partial<Record<'hold' | 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol', Partial<StrategyMetrics>>>,
): StrategyBacktestResult {
  return {
    hold: track(tracks.hold ?? {}),
    passive: track(tracks.passive ?? {}),
    signal: track(tracks.signal ?? {}),
    momentum: track(tracks.momentum ?? {}),
    voltarget: track(tracks.voltarget ?? {}),
    trendvol: track(tracks.trendvol ?? {}),
    significance: {
      trials: 5,
      sampleDays: days,
      leader: 'trendvol',
      leaderSharpe: null,
      psr: null,
      dsr: null,
      verdict: 'inconclusive',
      note: '',
    },
    walkForward: {
      verdict: 'insufficient_data',
      folds: 0,
      oosFolds: 0,
      perFold: [],
      walkForwardReturnPct: 0,
      holdReturnPct: 0,
      passiveReturnPct: 0,
      oracleReturnPct: 0,
      note: '',
    },
    assets: ['BTC'],
    days,
    rebalanceEveryDays: 7,
  };
}

function readiness(
  strategy: ConcreteAutoStrategy,
  over: Partial<NetProfitabilityReport>,
): NetProfitabilityReport {
  return {
    strategy,
    status: 'watching',
    netReturnPct: 0,
    excessVsHoldPct: 0,
    excessVsPassivePct: 0,
    netEdgeAfterCostsPct: 0,
    maxDrawdownPct: 0,
    sortino: null,
    walkForwardVerdict: 'adds_value',
    dsr: null,
    turnoverUsd: 0,
    costUsd: 0,
    annualCostDragPct: 0,
    expectedShortfallPct: 0,
    drawdownState: 'normal',
    volatilityShockCount: 0,
    executionShortfallUsd: 0,
    forwardPaperDays: 0,
    forwardPaperDecisions: 0,
    forwardPaperFills: 0,
    blockedTrades: 0,
    summary: '',
    ...over,
  };
}

describe('pickAutoStrategy', () => {
  it('falls back to passive with no data or a thin window', () => {
    expect(pickAutoStrategy(null)).toMatchObject({ strategy: 'passive', basis: 'fallback' });
    const thin = pickAutoStrategy(scoreboard(MIN_PICK_DAYS - 1, { trendvol: { sortino: 2 } }));
    expect(thin).toMatchObject({ strategy: 'passive', basis: 'fallback' });
    expect(thin.reason).toContain(`${MIN_PICK_DAYS - 1}d`);
  });

  it('picks the best positive-Sortino track (risk-adjusted growth)', () => {
    const pick = pickAutoStrategy(
      scoreboard(400, {
        passive: { sortino: 0.1, annualizedReturnPct: 5 },
        momentum: { sortino: 0.4, annualizedReturnPct: 15, maxDrawdownPct: -35 },
        trendvol: { sortino: 0.48, annualizedReturnPct: 12, maxDrawdownPct: -31 },
      }),
    );
    expect(pick.strategy).toBe('trendvol');
    expect(pick.basis).toBe('risk_adjusted_growth');
    expect(pick.reason).toContain('Trend+Vol');
    expect(pick.sampleDays).toBe(400);
  });

  it('breaks near-ties on Sortino toward the higher annual return (growth need)', () => {
    const pick = pickAutoStrategy(
      scoreboard(400, {
        momentum: { sortino: 0.45, annualizedReturnPct: 15 },
        trendvol: { sortino: 0.48, annualizedReturnPct: 12 },
      }),
    );
    // 0.45 ≥ 0.9 × 0.48 → near-tie → momentum's higher return wins.
    expect(pick.strategy).toBe('momentum');
  });

  it('plays defense in an all-bear window: shallowest drawdown wins', () => {
    const pick = pickAutoStrategy(
      scoreboard(400, {
        passive: { sortino: -0.2, maxDrawdownPct: -70 },
        signal: { sortino: -0.05, maxDrawdownPct: -50 },
        momentum: { sortino: -0.1, maxDrawdownPct: -45 },
        voltarget: { sortino: -0.01, maxDrawdownPct: -40 },
        trendvol: { sortino: -0.02, maxDrawdownPct: -28 },
      }),
    );
    expect(pick.strategy).toBe('trendvol');
    expect(pick.basis).toBe('preservation');
    expect(pick.reason).toContain('preserved');
  });

  it('ignores null-Sortino tracks when a positive one exists', () => {
    const pick = pickAutoStrategy(
      scoreboard(400, {
        signal: { sortino: null },
        voltarget: { sortino: 0.2, annualizedReturnPct: 8 },
      }),
    );
    expect(pick.strategy).toBe('voltarget');
  });

  it('degenerate flat tracks (null Sortino everywhere) fall back to passive, not a fake winner', () => {
    const pick = pickAutoStrategy(scoreboard(400, {}));
    expect(pick).toMatchObject({ strategy: 'passive', basis: 'fallback' });
  });

  it('stands down to passive when readiness rejects a high-return active strategy after costs', () => {
    const pick = pickAutoStrategy(
      scoreboard(400, {
        passive: { totalReturnPct: 8, sortino: 0.2, annualizedReturnPct: 8 },
        trendvol: { totalReturnPct: 25, sortino: 2, annualizedReturnPct: 25 },
      }),
      {
        readiness: {
          trendvol: readiness('trendvol', {
            status: 'not_ready',
            netReturnPct: 25,
            excessVsPassivePct: -1,
            netEdgeAfterCostsPct: -1,
          }),
        },
      },
    );

    expect(pick).toMatchObject({ strategy: 'passive', basis: 'stand_down' });
    expect(pick.reason).toContain('net-after-cost');
  });

  it('selects the best active track only after it clears the profitability gate', () => {
    const pick = pickAutoStrategy(scoreboard(400, {}), {
      readiness: {
        momentum: readiness('momentum', { status: 'watching', netEdgeAfterCostsPct: 2 }),
        trendvol: readiness('trendvol', { status: 'watching', netEdgeAfterCostsPct: 4 }),
      },
    });

    expect(pick).toMatchObject({ strategy: 'trendvol', basis: 'risk_adjusted_growth' });
  });
});
