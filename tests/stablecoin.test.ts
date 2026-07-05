import { describe, expect, it } from 'vitest';
import { isStablecoin, STABLECOIN_SYMBOLS } from '../src/core/portfolio/stablecoin';

describe('isStablecoin', () => {
  it('recognizes the pegged set case-insensitively, by string or asset', () => {
    expect(isStablecoin('USDC')).toBe(true);
    expect(isStablecoin('usdc')).toBe(true);
    expect(isStablecoin(' usdt ')).toBe(true);
    expect(isStablecoin({ symbol: 'DAI' })).toBe(true);
  });

  it('does not flag risk assets', () => {
    for (const s of ['BTC', 'ETH', 'SOL', 'XRP', 'LINK', 'USD']) {
      expect(isStablecoin(s)).toBe(false);
    }
  });

  it('the set itself is upper-case (guards accidental case drift)', () => {
    for (const s of STABLECOIN_SYMBOLS) expect(s).toBe(s.toUpperCase());
  });
});
