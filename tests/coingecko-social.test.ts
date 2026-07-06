import { describe, expect, it } from 'vitest';
import { coinGeckoSocialSignal } from '../src/core/market/coingecko-social';

describe('coinGeckoSocialSignal', () => {
  it('maps a bullish up-vote % to a positive signal', () => {
    const s = coinGeckoSocialSignal({ symbol: 'sol', upVotePct: 77, watchlistUsers: 1_300_000, trendingRank: null });
    expect(s).not.toBeNull();
    expect(s!.symbol).toBe('SOL');
    expect(s!.source).toBe('coingecko');
    expect(s!.galaxyScore).toBe(77);
    expect(s!.sentiment).toBeCloseTo((77 - 50) / 50, 5);
    expect(s!.socialVolume).toBe(1_300_000);
    expect(s!.score).toBeGreaterThan(0);
  });

  it('maps a bearish up-vote % to a negative signal', () => {
    const s = coinGeckoSocialSignal({ symbol: 'foo', upVotePct: 20, watchlistUsers: null, trendingRank: null });
    expect(s!.score).toBeLessThan(0);
    expect(s!.sentiment).toBeCloseTo((20 - 50) / 50, 5);
  });

  it('50% votes with no other signal is neutral (~0)', () => {
    const s = coinGeckoSocialSignal({ symbol: 'btc', upVotePct: 50, watchlistUsers: 10, trendingRank: null });
    expect(s!.score).toBeCloseTo(0, 5);
  });

  it('being trending adds a positive tilt over the same votes', () => {
    const base = coinGeckoSocialSignal({ symbol: 'x', upVotePct: 50, watchlistUsers: null, trendingRank: null });
    const trending = coinGeckoSocialSignal({ symbol: 'x', upVotePct: 50, watchlistUsers: null, trendingRank: 1 });
    expect(trending!.altRank).toBe(1);
    expect(trending!.score).toBeGreaterThan(base!.score);
  });

  it('returns null when there is no usable metric', () => {
    expect(coinGeckoSocialSignal({ symbol: 'x', upVotePct: null, watchlistUsers: null, trendingRank: null })).toBeNull();
  });

  it('ignores a non-finite / non-positive trending rank', () => {
    const s = coinGeckoSocialSignal({ symbol: 'x', upVotePct: 60, watchlistUsers: null, trendingRank: 0 });
    expect(s!.altRank).toBeNull();
  });
});
