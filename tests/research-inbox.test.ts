import { describe, expect, it } from 'vitest';
import {
  appendResearchHypothesis,
  attachResearchResult,
  createResearchHypothesis,
  runVolFilterValidation,
  sanitizeResearchExcerpt,
  type ResearchInboxState,
} from '../src/core/execution';

function pricesFromReturns(returns: number[], start = 100): number[] {
  const prices = [start];
  for (const r of returns) prices.push(prices[prices.length - 1]! * (1 + r));
  return prices;
}

function repeat(pattern: number[], times: number): number[] {
  return Array.from({ length: times }, () => pattern).flat();
}

function state(): ResearchInboxState {
  return {
    version: 1,
    hypotheses: [],
    results: [],
    redditApi: {
      enabled: false,
      status: 'manual_only',
      message: 'Manual only.',
    },
  };
}

describe('research inbox hypothesis intake', () => {
  it('sanitizes notes and strips reddit-style usernames by default', () => {
    const text = sanitizeResearchExcerpt('u/SomeTrader said @friend had a vol filter idea\nNebrixxx • 13d\nRun it out-of-sample.');

    expect(text).toContain('[user]');
    expect(text).not.toContain('SomeTrader');
    expect(text).not.toContain('@friend');
    expect(text).toContain('out-of-sample');
  });

  it('creates bounded hypotheses from manual notes', () => {
    let inbox = state();
    for (let i = 0; i < 90; i++) {
      inbox = appendResearchHypothesis(
        inbox,
        createResearchHypothesis({
          source: 'screenshot',
          note: `Vol filter may improve signals, but test overfit out-of-sample ${i}.`,
          now: 1_700_000_000_000 + i,
        }),
      );
    }

    expect(inbox.hypotheses).toHaveLength(80);
    expect(inbox.hypotheses[0]?.tags).toContain('vol-filter');
    expect(inbox.hypotheses[0]?.tags).toContain('overfit-risk');
    expect(inbox.hypotheses[0]?.status).toBe('ready_to_test');
  });
});

describe('vol filter validation', () => {
  it('rejects a filter that only improves the tuned period', () => {
    const tuned = repeat([0.08, -0.1, 0.07, -0.09], 45);
    const untouched = repeat([0.14, -0.01, 0.16, -0.005], 45);
    const result = runVolFilterValidation(
      'h1',
      {
        BTC: pricesFromReturns([...tuned, ...untouched]),
        ETH: pricesFromReturns([...tuned, ...untouched], 80),
      },
      [{ assetId: 'BTC', weight: 0.5 }, { assetId: 'ETH', weight: 0.5 }],
      { lookbackDays: 12, annualVolThresholdPct: 65, reducedExposure: 0.25, costBps: 10, now: 1 },
    );

    expect(result.tunedPeriod.edgePct).toBeGreaterThan(0);
    expect(result.untouchedPeriod.edgePct).toBeLessThan(0);
    expect(result.outOfSampleVerdict).toBe('rejected_overfit');
  });

  it('passes only when improvement survives untouched and cross-asset checks after costs', () => {
    const badVol = repeat([0.02, -0.08, 0.015, -0.06], 90);
    const result = runVolFilterValidation(
      'h2',
      {
        BTC: pricesFromReturns(badVol),
        ETH: pricesFromReturns(badVol.map((r, i) => (i % 3 === 0 ? r * 0.8 : r)), 90),
        SOL: pricesFromReturns(badVol.map((r, i) => (i % 4 === 0 ? r * 1.1 : r)), 60),
      },
      [{ assetId: 'BTC', weight: 0.4 }, { assetId: 'ETH', weight: 0.35 }, { assetId: 'SOL', weight: 0.25 }],
      { lookbackDays: 12, annualVolThresholdPct: 55, reducedExposure: 0.2, costBps: 10, now: 2 },
    );

    expect(result.outOfSampleVerdict).toBe('passed');
    expect(result.costSlippageVerdict).toBe('passed');
    expect(result.untouchedPeriod.edgePct).toBeGreaterThan(0);
    expect(result.crossAsset.edgePct).toBeGreaterThan(0);
  });

  it('records research results without changing autonomy fields', () => {
    const hypothesis = createResearchHypothesis({
      source: 'manual_note',
      note: 'Vol filter needs out-of-sample validation.',
      now: 3,
    });
    const inbox = appendResearchHypothesis(state(), hypothesis);
    const result = runVolFilterValidation(hypothesis.id, {}, [], { now: 4 });
    const next = attachResearchResult(inbox, result);

    expect(next.results).toHaveLength(1);
    expect('autonomyEnabled' in next).toBe(false);
    expect(next.hypotheses[0]?.status).toBe('ready_to_test');
  });
});
