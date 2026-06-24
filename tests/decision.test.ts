import { describe, it, expect } from 'vitest';
import { evaluate, hasAvoidSignal, topSignals, buyConviction } from '../src/core/decision';
import type { DecisionInput, DecisionOptions } from '../src/core/decision';
import type { TokenSnapshot } from '../src/core/types/token';
import type { RiskReport, RiskCheck } from '../src/core/types/risk';
import type { DeployerProfile } from '../src/core/types/deployer';
import type { TokenMomentum } from '../src/core/ingestion/enricher';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = 1_700_000_000_000;

const THRESHOLDS = {
  holderConcentrationHighPct: 35,
  minLiquiditySol: 5,
  riskScoreAvoidAtOrAbove: 70,
  riskScoreBuyAtOrBelow: 15,
  minLiquiditySolForBuy: 30,
  requireBuyCatalyst: true,
  requireMomentumForBuy: false,
  minPriceChangePctM5: 0,
};

const OPTIONS: DecisionOptions = { thresholds: THRESHOLDS };

function makeSnapshot(overrides: Partial<TokenSnapshot> = {}): TokenSnapshot {
  return {
    mint: 'MINT1111111111111111111111111111111111111111',
    name: 'Test Token',
    symbol: 'TEST',
    createdAt: NOW - 60_000,
    observedAt: NOW,
    priceSol: 0.001,
    marketCapSol: 100,
    liquiditySol: 20,
    totalSupply: '1000000000',
    deployerWallet: 'DEPLOYER11111111111111111111111111111111111',
    mintAuthority: null,
    freezeAuthority: null,
    tokenProgram: 'token',
    riskyExtensions: [],
    source: 'websocket',
    ...overrides,
  };
}

function makeReport(overrides: Partial<RiskReport> = {}): RiskReport {
  return {
    mint: 'MINT1111111111111111111111111111111111111111',
    score: 20,
    tier: 'low',
    checks: [],
    sources: ['onchain'],
    computedAt: NOW,
    ...overrides,
  };
}

function makeCheck(
  id: string,
  status: RiskCheck['status'],
  severity: RiskCheck['severity'],
): RiskCheck {
  return { id, label: `Label for ${id}`, status, severity, detail: 'detail' };
}

function makeDeployer(overrides: Partial<DeployerProfile> = {}): DeployerProfile {
  return {
    wallet: 'DEPLOYER11111111111111111111111111111111111',
    firstSeen: NOW - 86_400_000,
    tokensLaunched: 1,
    knownRugs: 0,
    linkedWallets: [],
    riskScore: 10,
    notes: [],
    ...overrides,
  };
}

function makeInput(overrides: Partial<DecisionInput> = {}): DecisionInput {
  return {
    snapshot: makeSnapshot(),
    report: makeReport(),
    deployer: makeDeployer(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Avoid rules
// ---------------------------------------------------------------------------

describe('ruleCriticalChecks', () => {
  it('emits avoid when a critical-severity check failed', () => {
    const input = makeInput({
      report: makeReport({
        score: 85,
        tier: 'critical',
        checks: [makeCheck('mint_authority_revoked', 'fail', 'critical')],
      }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    const avoids = sigs.filter((s) => s.type === 'avoid');
    expect(avoids.length).toBeGreaterThanOrEqual(1);
    expect(avoids.some((s) => s.reason.includes('Label for mint_authority_revoked'))).toBe(true);
    expect(avoids[0]!.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('does NOT emit for a critical-severity check that passed', () => {
    const input = makeInput({
      report: makeReport({
        checks: [makeCheck('mint_authority_revoked', 'pass', 'critical')],
      }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(
      sigs.filter((s) => s.type === 'avoid' && s.reason.includes('critical risk check')),
    ).toHaveLength(0);
  });

  it('lists all failed critical checks in the reason', () => {
    const input = makeInput({
      report: makeReport({
        score: 95,
        tier: 'critical',
        checks: [
          makeCheck('mint_authority_revoked', 'fail', 'critical'),
          makeCheck('freeze_authority_revoked', 'fail', 'critical'),
        ],
      }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    const avoid = sigs.find((s) => s.reason.includes('Label for mint_authority_revoked'));
    expect(avoid).toBeDefined();
    expect(avoid!.reason).toContain('Label for freeze_authority_revoked');
  });
});

describe('ruleKnownRugger', () => {
  it('emits avoid when deployer has known rugs', () => {
    const input = makeInput({
      deployer: makeDeployer({ tokensLaunched: 5, knownRugs: 2 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('2 known rugs'))).toBe(true);
  });

  it('confidence scales with rug count', () => {
    const one = evaluate(
      makeInput({ deployer: makeDeployer({ tokensLaunched: 2, knownRugs: 1 }) }),
      OPTIONS,
      NOW,
    );
    const three = evaluate(
      makeInput({ deployer: makeDeployer({ tokensLaunched: 4, knownRugs: 3 }) }),
      OPTIONS,
      NOW,
    );
    const confOne = one.find((s) => s.reason.includes('known rug'))!.confidence;
    const confThree = three.find((s) => s.reason.includes('known rug'))!.confidence;
    expect(confThree).toBeGreaterThan(confOne);
  });

  it('does NOT emit avoid when deployer has zero rugs', () => {
    const input = makeInput({ deployer: makeDeployer({ tokensLaunched: 10, knownRugs: 0 }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('known rug'))).toBe(false);
  });
});

describe('ruleHighRiskScore', () => {
  it('emits avoid at exactly the threshold', () => {
    const input = makeInput({
      report: makeReport({ score: 70, tier: 'high' }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('70/100'))).toBe(true);
  });

  it('emits avoid above the threshold', () => {
    const input = makeInput({ report: makeReport({ score: 90, tier: 'critical' }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('90/100'))).toBe(true);
  });

  it('does NOT emit below the threshold', () => {
    const input = makeInput({ report: makeReport({ score: 69, tier: 'medium' }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('/100'))).toBe(false);
  });
});

describe('ruleThinLiquidity', () => {
  it('emits avoid when liquidity below threshold', () => {
    const input = makeInput({ snapshot: makeSnapshot({ liquiditySol: 2 }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'avoid' && s.reason.includes('2.00 SOL'))).toBe(true);
  });

  it('does NOT emit when liquidity exactly meets threshold', () => {
    const input = makeInput({ snapshot: makeSnapshot({ liquiditySol: 5 }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.reason.includes('below the minimum'))).toBe(false);
  });

  it('does NOT emit when liquidity is null (unknown)', () => {
    const input = makeInput({ snapshot: makeSnapshot({ liquiditySol: null }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.reason.includes('below the minimum'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Watch rules
// ---------------------------------------------------------------------------

describe('ruleMediumRisk', () => {
  it('emits watch for medium tier below avoid threshold', () => {
    const input = makeInput({
      report: makeReport({ score: 50, tier: 'medium' }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'watch' && s.reason.includes('50/100'))).toBe(true);
  });

  it('does NOT emit for low tier', () => {
    const input = makeInput({ report: makeReport({ score: 20, tier: 'low' }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'watch' && s.reason.includes('Medium risk'))).toBe(false);
  });

  it('includes warning check labels in reason when present', () => {
    const input = makeInput({
      report: makeReport({
        score: 45,
        tier: 'medium',
        checks: [makeCheck('holder_concentration', 'warn', 'medium')],
      }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.reason.includes('Label for holder_concentration'))).toBe(true);
  });
});

describe('ruleRepeatCleanDeployer', () => {
  it('emits watch for repeat deployer with no rugs', () => {
    const input = makeInput({
      deployer: makeDeployer({ tokensLaunched: 5, knownRugs: 0 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'watch' && s.reason.includes('5 launches'))).toBe(true);
  });

  it('does NOT emit for a single-launch deployer', () => {
    const input = makeInput({
      deployer: makeDeployer({ tokensLaunched: 1, knownRugs: 0 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.reason.includes('5 launches'))).toBe(false);
  });
});

describe('ruleFreshDeployer', () => {
  it('emits watch for first-ever launch', () => {
    const input = makeInput({ deployer: makeDeployer({ tokensLaunched: 1 }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(
      sigs.some((s) => s.type === 'watch' && s.reason.includes('only 1 observed launch')),
    ).toBe(true);
  });
});

describe('ruleUnknownDeployer', () => {
  it('emits watch when deployer is null', () => {
    const input = makeInput({ deployer: null });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'watch' && s.reason.includes('could not be resolved'))).toBe(
      true,
    );
  });

  it('does NOT emit when deployer is known', () => {
    const input = makeInput({ deployer: makeDeployer() });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.reason.includes('could not be resolved'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Buy rule
// ---------------------------------------------------------------------------

describe('ruleLowRiskBuy', () => {
  it('emits buy for a low-score, deep-liquidity token with a clean-deployer catalyst', () => {
    const input = makeInput({
      report: makeReport({ score: 12, tier: 'low', checks: [] }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(true);
  });

  it('includes the catalyst in the reason when clean repeat deployer', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 4, knownRugs: 0 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    const buy = sigs.find((s) => s.type === 'buy');
    expect(buy?.reason).toContain('4 clean launches');
  });

  it('does NOT emit buy for medium tier', () => {
    const input = makeInput({ report: makeReport({ score: 45, tier: 'medium' }) });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT emit buy when liquidity is thin', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 2 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  // NEW conviction gates ------------------------------------------------------

  it('does NOT emit buy when the score is low-tier but above the buy ceiling', () => {
    const input = makeInput({
      report: makeReport({ score: 18, tier: 'low' }), // low tier, but > riskScoreBuyAtOrBelow (15)
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    expect(evaluate(input, OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT emit buy when liquidity clears the watchlist floor but not the buy floor', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 20 }), // > minLiquiditySol (5), < minLiquiditySolForBuy (30)
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    expect(evaluate(input, OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT emit buy without a catalyst when one is required', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 1, knownRugs: 0 }), // no track record
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
    expect(sigs.some((s) => s.type === 'watch')).toBe(true); // still surfaced, just not bought
  });

  it('emits buy on a sentiment catalyst even with no deployer track record', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 1, knownRugs: 0 }),
      sentiment: {
        subject: 'TEST',
        velocity: 80,
        authenticityScore: 0.8,
        sampleSize: 400,
        computedAt: NOW,
      },
    });
    expect(evaluate(input, OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(true);
  });

  it('does NOT emit buy into concentrated supply', () => {
    const input = makeInput({
      report: makeReport({
        score: 10,
        tier: 'low',
        checks: [makeCheck('holder_concentration', 'warn', 'medium')],
      }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    expect(evaluate(input, OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT emit buy when deployer is a known rugger', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 1 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT emit buy when a critical or high check failed', () => {
    const input = makeInput({
      report: makeReport({
        score: 25,
        tier: 'low',
        checks: [makeCheck('mint_authority_revoked', 'fail', 'high')],
      }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Momentum / early-demand entry gate
// ---------------------------------------------------------------------------

describe('momentum entry gate', () => {
  // Same thresholds, but with the demand gate armed.
  const MOM_OPTIONS: DecisionOptions = {
    thresholds: { ...THRESHOLDS, requireMomentumForBuy: true, minPriceChangePctM5: 0 },
  };

  function momentum(over: Partial<TokenMomentum> = {}): TokenMomentum {
    return {
      priceChangePctM5: 10,
      priceChangePctH1: 25,
      buysM5: 40,
      sellsM5: 12,
      volumeM5Usd: 8000,
      ...over,
    };
  }

  // A token that clears every conviction gate; only momentum is in question.
  function qualified(momentumIn: TokenMomentum | null): DecisionInput {
    return makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 1, knownRugs: 0 }), // no deployer catalyst
      momentum: momentumIn,
    });
  }

  it('buys on confirmed early demand even with no other catalyst', () => {
    const sigs = evaluate(qualified(momentum()), MOM_OPTIONS, NOW);
    const buy = sigs.find((s) => s.type === 'buy');
    expect(buy).toBeTruthy();
    expect(buy?.reason).toContain('early demand');
  });

  it('does NOT buy when momentum data is absent (fresh mint, unconfirmed)', () => {
    expect(evaluate(qualified(null), MOM_OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT buy a launch that is fading (negative 5-min change)', () => {
    const sigs = evaluate(qualified(momentum({ priceChangePctM5: -8 })), MOM_OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  it('does NOT buy without net buy pressure (sells ≥ buys)', () => {
    const sigs = evaluate(qualified(momentum({ buysM5: 10, sellsM5: 25 })), MOM_OPTIONS, NOW);
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  it('falls back to the 1-hour change when m5 is absent', () => {
    // No 5-min change reported (common just after launch), but up over the hour
    // with net buying → still confirmed demand.
    const sigs = evaluate(
      qualified(momentum({ priceChangePctM5: null, priceChangePctH1: 18 })),
      MOM_OPTIONS,
      NOW,
    );
    expect(sigs.some((s) => s.type === 'buy')).toBe(true);
  });

  it('does NOT buy when both m5 is absent and the 1-hour change is negative', () => {
    const sigs = evaluate(
      qualified(momentum({ priceChangePctM5: null, priceChangePctH1: -20 })),
      MOM_OPTIONS,
      NOW,
    );
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
  });

  it('still buys without momentum when the gate is disabled (default OPTIONS)', () => {
    // OPTIONS has requireMomentumForBuy:false; a clean repeat deployer is the catalyst.
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 40 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    expect(evaluate(input, OPTIONS, NOW).some((s) => s.type === 'buy')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Multi-signal scenarios
// ---------------------------------------------------------------------------

describe('multi-signal scenarios', () => {
  it('critical token emits multiple avoid signals', () => {
    const input = makeInput({
      report: makeReport({
        score: 90,
        tier: 'critical',
        checks: [makeCheck('mint_authority_revoked', 'fail', 'critical')],
      }),
      deployer: makeDeployer({ tokensLaunched: 2, knownRugs: 1 }),
      snapshot: makeSnapshot({ liquiditySol: 2 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    expect(sigs.filter((s) => s.type === 'avoid').length).toBeGreaterThanOrEqual(3);
    expect(hasAvoidSignal(sigs)).toBe(true);
  });

  it('low-risk token with unknown deployer and no catalyst watches, does not buy', () => {
    const input = makeInput({
      report: makeReport({ score: 10, tier: 'low' }),
      deployer: null,
      snapshot: makeSnapshot({ liquiditySol: 40 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    // No track record and no sentiment → the absence of red flags is not enough.
    expect(sigs.some((s) => s.type === 'buy')).toBe(false);
    expect(sigs.some((s) => s.type === 'watch')).toBe(true);
    expect(hasAvoidSignal(sigs)).toBe(false);
  });

  it('hasAvoidSignal is false for a clean low-risk token', () => {
    const input = makeInput({
      report: makeReport({ score: 15, tier: 'low' }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
    });
    expect(hasAvoidSignal(evaluate(input, OPTIONS, NOW))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// topSignals
// ---------------------------------------------------------------------------

describe('topSignals', () => {
  it('deduplicates to one signal per type, highest confidence wins', () => {
    const input = makeInput({
      report: makeReport({
        score: 90,
        tier: 'critical',
        checks: [makeCheck('mint_authority_revoked', 'fail', 'critical')],
      }),
      deployer: makeDeployer({ knownRugs: 1 }),
    });
    const sigs = evaluate(input, OPTIONS, NOW);
    const top = topSignals(sigs);
    const types = top.map((s) => s.type);
    expect(new Set(types).size).toBe(types.length); // no duplicate types
    for (let i = 1; i < top.length; i++) {
      expect(top[i - 1]!.confidence).toBeGreaterThanOrEqual(top[i]!.confidence);
    }
  });

  it('returns empty array for empty input', () => {
    expect(topSignals([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Deterministic output (clock is injectable)
// ---------------------------------------------------------------------------

describe('clock injection', () => {
  it('uses provided now value for all createdAt timestamps', () => {
    const sigs = evaluate(makeInput(), OPTIONS, 999_999);
    expect(sigs.every((s) => s.createdAt === 999_999)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Buy conviction (drives position sizing)
// ---------------------------------------------------------------------------

describe('buyConviction', () => {
  const mom = (o: Partial<TokenMomentum> = {}): TokenMomentum => ({
    priceChangePctM5: 25,
    priceChangePctH1: 25,
    buysM5: 80,
    sellsM5: 20,
    volumeM5Usd: 10_000,
    ...o,
  });

  it('rates a strong entry (low score, deep liquidity, strong momentum, clean deployer) high', () => {
    const input = makeInput({
      report: makeReport({ score: 2, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 90 }),
      deployer: makeDeployer({ tokensLaunched: 3, knownRugs: 0 }),
      momentum: mom(),
    });
    expect(buyConviction(input, THRESHOLDS)).toBeGreaterThan(0.7);
  });

  it('rates a marginal entry (score at the ceiling, thin-ish liquidity, no momentum) near the floor', () => {
    const input = makeInput({
      report: makeReport({ score: 15, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 31 }),
      deployer: makeDeployer({ tokensLaunched: 1, knownRugs: 0 }),
      momentum: null,
    });
    const c = buyConviction(input, THRESHOLDS);
    expect(c).toBeLessThan(0.4);
    expect(c).toBeGreaterThanOrEqual(0.1); // never zero — it still cleared the buy gate
  });

  it('is monotonic: a stronger setup outscores a weaker one, and stays within [0.1, 1]', () => {
    const strong = buyConviction(
      makeInput({
        report: makeReport({ score: 2 }),
        snapshot: makeSnapshot({ liquiditySol: 90 }),
        momentum: mom(),
      }),
      THRESHOLDS,
    );
    const weak = buyConviction(
      makeInput({
        report: makeReport({ score: 14 }),
        snapshot: makeSnapshot({ liquiditySol: 31 }),
        momentum: null,
      }),
      THRESHOLDS,
    );
    expect(strong).toBeGreaterThan(weak);
    for (const c of [strong, weak]) {
      expect(c).toBeGreaterThanOrEqual(0.1);
      expect(c).toBeLessThanOrEqual(1);
    }
  });

  it('the emitted buy signal carries the conviction as its confidence', () => {
    const input = makeInput({
      report: makeReport({ score: 5, tier: 'low' }),
      snapshot: makeSnapshot({ liquiditySol: 80 }),
      deployer: makeDeployer({ tokensLaunched: 4, knownRugs: 0 }),
      momentum: mom(),
    });
    const buy = evaluate(input, OPTIONS, NOW).find((s) => s.type === 'buy');
    expect(buy?.confidence).toBeCloseTo(buyConviction(input, THRESHOLDS), 5);
  });
});
