import { describe, expect, it } from 'vitest';
import {
  combineSocialConsensus,
  socialSignalScore,
  type SocialSignal,
  type SocialJudgment,
} from '../src/core/social';
import { parseSocialJudgment } from '../src/core/social/judge';

function signal(score: number): SocialSignal {
  return { symbol: 'BTC', galaxyScore: null, altRank: null, socialVolume: null, sentiment: null, score, source: 'coingecko' };
}
function judgment(stance: SocialJudgment['stance'], confidence: number): SocialJudgment {
  return { symbol: 'BTC', stance, confidence, rationale: '', source: 'gemini' };
}

describe('socialSignalScore', () => {
  it('maps Galaxy Score around its 50 midpoint', () => {
    expect(socialSignalScore({ galaxyScore: 50, altRank: null, socialVolume: null, sentiment: null })).toBeCloseTo(0);
    expect(socialSignalScore({ galaxyScore: 100, altRank: null, socialVolume: null, sentiment: null })!).toBeGreaterThan(0.5);
    expect(socialSignalScore({ galaxyScore: 0, altRank: null, socialVolume: null, sentiment: null })!).toBeLessThan(-0.5);
  });
  it('returns null when no metric is usable', () => {
    expect(socialSignalScore({ galaxyScore: null, altRank: null, socialVolume: null, sentiment: null })).toBeNull();
  });
});

describe('combineSocialConsensus', () => {
  it('uses social metrics as primary and amplifies a strong AI-confirmed agreement', () => {
    const c = combineSocialConsensus('BTC', signal(0.7), judgment('bullish', 0.8));
    expect(c.verdict).toBe('strong_agree');
    expect(c.modifier).toBeCloseTo(0.9125, 5); // (0.7*0.7 + 0.8*0.3) * 1.25
    expect(c.confidence).toBeGreaterThan(0.6);
  });

  it('keeps the primary read weighted but damps hard when the AI check disagrees', () => {
    const c = combineSocialConsensus('BTC', signal(0.8), judgment('bearish', 0.8));
    expect(c.verdict).toBe('mixed');
    expect(c.modifier).toBeCloseTo(0.08, 5); // (0.8*0.7 + -0.8*0.3) * 0.25
    expect(c.confidence).toBeLessThanOrEqual(0.2);
  });

  it('allows a primary-only read (no AI) to carry useful but capped weight', () => {
    const c = combineSocialConsensus('BTC', signal(0.8), null);
    expect(c.verdict).toBe('single_source');
    expect(c.modifier).toBeCloseTo(0.56, 5); // 0.8 × 0.7 primary-only weight
    expect(c.summary).toContain('Primary social read');
  });

  it('keeps an AI-only read secondary and low weight', () => {
    const c = combineSocialConsensus('BTC', null, judgment('bullish', 0.8));
    expect(c.verdict).toBe('single_source');
    expect(c.modifier).toBeCloseTo(0.2, 5); // 0.8 × 0.25 AI-only weight
    expect(c.summary).toContain('AI-only');
  });

  it('is inert (zero modifier) when neither source is connected', () => {
    const c = combineSocialConsensus('BTC', null, null);
    expect(c.verdict).toBe('none');
    expect(c.modifier).toBe(0);
    expect(c.confidence).toBe(0);
  });

  it('a neutral AI check never pushes conviction on its own', () => {
    const c = combineSocialConsensus('BTC', null, judgment('neutral', 0.9));
    expect(c.modifier).toBe(0);
  });
});

describe('parseSocialJudgment', () => {
  it('parses a clean JSON reply', () => {
    const j = parseSocialJudgment('btc', '{"stance":"bullish","confidence":0.7,"rationale":"Trend + social lining up."}');
    expect(j).toEqual({ symbol: 'BTC', stance: 'bullish', confidence: 0.7, rationale: 'Trend + social lining up.', source: 'gemini' });
  });
  it('strips ```json fences', () => {
    const j = parseSocialJudgment('ETH', '```json\n{"stance":"bearish","confidence":0.4,"rationale":"x"}\n```');
    expect(j?.stance).toBe('bearish');
  });
  it('defaults an unknown stance to neutral and clamps confidence', () => {
    const j = parseSocialJudgment('BTC', '{"stance":"moon","confidence":5}');
    expect(j?.stance).toBe('neutral');
    expect(j?.confidence).toBe(1);
  });
  it('returns null on non-JSON or empty', () => {
    expect(parseSocialJudgment('BTC', 'not json')).toBeNull();
    expect(parseSocialJudgment('BTC', undefined)).toBeNull();
  });
});
