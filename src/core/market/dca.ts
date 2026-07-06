/**
 * Dollar-cost-averaging planner — a look-ahead-free backtest over daily closes:
 * "what if I'd put $X into <coin> every N days since the start of this history?"
 * Reports what you'd have invested, what it's worth now, your average cost, and
 * how DCA compares to dropping the same total in as a lump sum on day one. Pure
 * (CLAUDE.md §2): a function of the close series + the two knobs only.
 */

/** Outcome of a DCA backtest. */
export interface DcaResult {
  /** Number of buys made. */
  contributions: number;
  /** Total USD put in. */
  investedUsd: number;
  /** Coins accumulated. */
  units: number;
  /** Current value of the accumulated coins. */
  valueUsd: number;
  /** Average cost per coin (investedUsd / units). */
  avgCostUsd: number;
  /** Total return, percent. */
  returnPct: number;
  /** Value if the same total had been invested on day one instead. */
  lumpSumValueUsd: number;
  /** Lump-sum return, percent. */
  lumpSumReturnPct: number;
  /** Days the backtest spans. */
  days: number;
}

/**
 * Backtest investing `contribUsd` every `everyNDays` (≥1) at that day's close,
 * over oldest-first daily `closes`. Returns `null` without at least two closes
 * or with non-positive inputs.
 */
export function dcaBacktest(
  closes: number[],
  contribUsd: number,
  everyNDays: number,
): DcaResult | null {
  const step = Math.max(1, Math.floor(everyNDays));
  if (closes.length < 2 || !(contribUsd > 0)) return null;
  const last = closes[closes.length - 1]!;
  if (!(last > 0)) return null;

  let units = 0;
  let investedUsd = 0;
  let contributions = 0;
  for (let i = 0; i < closes.length; i += step) {
    const price = closes[i]!;
    if (!(price > 0)) continue;
    units += contribUsd / price;
    investedUsd += contribUsd;
    contributions += 1;
  }
  if (contributions === 0 || units <= 0) return null;

  const valueUsd = units * last;
  const lumpUnits = investedUsd / closes[0]!;
  const lumpSumValueUsd = lumpUnits * last;

  return {
    contributions,
    investedUsd,
    units,
    valueUsd,
    avgCostUsd: investedUsd / units,
    returnPct: ((valueUsd - investedUsd) / investedUsd) * 100,
    lumpSumValueUsd,
    lumpSumReturnPct: ((lumpSumValueUsd - investedUsd) / investedUsd) * 100,
    days: closes.length,
  };
}
