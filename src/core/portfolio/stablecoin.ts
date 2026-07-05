/**
 * Stablecoin classification — stablecoins are CASH, not positions. Pure.
 *
 * A held USDC balance must never be treated as a tradeable risk asset: momentum
 * would weight it, and the inverse-vol/HRP suggesters (1/σ with σ≈0) would pour
 * everything into it. Instead, stablecoin value counts as the portfolio's dry
 * powder — the real-world form of the strategy's defensive cash sleeve.
 */

/** USD-pegged symbols treated as cash across the app (upper-case). */
export const STABLECOIN_SYMBOLS = new Set([
  'USDC',
  'USDT',
  'DAI',
  'PYUSD',
  'GUSD',
  'USDP',
  'TUSD',
  'FDUSD',
]);

/** True when the symbol (or an object carrying one) is a USD-pegged stablecoin. */
export function isStablecoin(input: string | { symbol: string }): boolean {
  const symbol = typeof input === 'string' ? input : input.symbol;
  return STABLECOIN_SYMBOLS.has(symbol.trim().toUpperCase());
}
