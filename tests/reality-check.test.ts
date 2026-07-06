import { describe, expect, it } from 'vitest';
import {
  realityCheckNotices,
  smallPortfolioFloorUsd,
  type RealityCheckInput,
} from '../src/core/execution/reality-check';

function input(over: Partial<RealityCheckInput> = {}): RealityCheckInput {
  return {
    portfolioValueUsd: 10_000,
    minTradeUsd: 25,
    roundTripCostBps: 85,
    rebalanceEveryDays: 7,
    topAssetWeight: 0.4,
    topAssetSymbol: 'BTC',
    significanceVerdict: 'significant',
    backtestDays: 900,
    paperArmed: false,
    ...over,
  };
}

const kinds = (notices: { kind: string }[]) => notices.map((n) => n.kind);

describe('realityCheckNotices', () => {
  it('flags a portfolio too small for the strategy to matter', () => {
    const n = realityCheckNotices(input({ portfolioValueUsd: 34 }));
    expect(kinds(n)).toContain('portfolio_too_small');
    const small = n.find((x) => x.kind === 'portfolio_too_small')!;
    expect(small.severity).toBe('warn');
    expect(small.body).toContain('DCA');
    // Small book also skips the fee-drag + tax notices (they assume real size).
    expect(kinds(n)).not.toContain('fee_drag');
    expect(kinds(n)).not.toContain('tax_friction');
  });

  it('floor scales with the minimum trade size ($25 min → $500 floor)', () => {
    expect(smallPortfolioFloorUsd(25)).toBe(500);
    expect(kinds(realityCheckNotices(input({ portfolioValueUsd: 499 })))).toContain('portfolio_too_small');
    expect(kinds(realityCheckNotices(input({ portfolioValueUsd: 500 })))).not.toContain('portfolio_too_small');
  });

  it('warns while the edge is statistically unproven, silent once significant', () => {
    expect(kinds(realityCheckNotices(input({ significanceVerdict: 'inconclusive' })))).toContain('edge_unproven');
    expect(kinds(realityCheckNotices(input({ significanceVerdict: 'no_edge' })))).toContain('edge_unproven');
    expect(kinds(realityCheckNotices(input({ significanceVerdict: 'significant' })))).not.toContain('edge_unproven');
    expect(kinds(realityCheckNotices(input({ significanceVerdict: null })))).not.toContain('edge_unproven');
  });

  it('notes short aligned history and heavy concentration', () => {
    const n = realityCheckNotices(
      input({ backtestDays: 150, topAssetWeight: 0.795, topAssetSymbol: 'BTC' }),
    );
    expect(kinds(n)).toContain('short_history');
    expect(kinds(n)).toContain('concentration');
    expect(n.find((x) => x.kind === 'concentration')!.title).toContain('BTC');
    expect(n.find((x) => x.kind === 'concentration')!.title).toContain('80%');
  });

  it('adds the paper-vs-live gap note only when armed', () => {
    expect(kinds(realityCheckNotices(input({ paperArmed: true })))).toContain('paper_vs_live');
    expect(kinds(realityCheckNotices(input({ paperArmed: false })))).not.toContain('paper_vs_live');
  });

  it('estimates annual fee drag from cadence and flags when material', () => {
    // Daily rebalancing at 85bps round-trip ≈ 31%/yr on 10% turnover — must flag.
    const n = realityCheckNotices(input({ rebalanceEveryDays: 1 }));
    expect(kinds(n)).toContain('fee_drag');
    // Monthly cadence keeps drag ~1%/yr — no notice.
    expect(kinds(realityCheckNotices(input({ rebalanceEveryDays: 30 })))).not.toContain('fee_drag');
  });

  it('sorts warnings before info notices', () => {
    const n = realityCheckNotices(
      input({ portfolioValueUsd: 100, significanceVerdict: 'inconclusive', paperArmed: true }),
    );
    const sevs = n.map((x) => x.severity);
    expect(sevs.indexOf('info')).toBeGreaterThan(sevs.lastIndexOf('warn') === -1 ? -1 : sevs.indexOf('warn'));
    expect(sevs[0]).toBe('warn');
  });

  it('an empty portfolio produces no size notice', () => {
    expect(kinds(realityCheckNotices(input({ portfolioValueUsd: 0 })))).not.toContain('portfolio_too_small');
  });
});
