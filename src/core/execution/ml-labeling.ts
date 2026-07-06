/**
 * Triple-barrier labeling (López de Prado) for the supervised layer. For a long
 * entry at day i, look forward: whichever barrier is touched first decides the label
 * — an upper profit-take (+pt·σ), a lower stop (−sl·σ), or a vertical time barrier.
 * The label is 1 if the position ended up (profit barrier or a positive vertical
 * exit), else 0 — i.e. "would taking a long here have paid off?".
 *
 * Crucially it also returns the EXIT index, so each sample carries a time SPAN
 * [entry, exit]. Those overlapping spans are exactly why plain K-fold leaks and why
 * purged/embargoed CV ({@link ./ml-purged-cv}) is required. Pure, look-ahead-free.
 */

export interface LabeledSpan {
  /** Day the (long) position is entered. */
  entryIdx: number;
  /** Day a barrier was touched (the label's information reaches here). */
  exitIdx: number;
  /** 1 = the long paid off, 0 = it did not. */
  label: 0 | 1;
}

export interface BarrierConfig {
  /** Profit-take barrier as a multiple of realized daily σ. */
  ptSigma: number;
  /** Stop barrier as a multiple of realized daily σ. */
  slSigma: number;
  /** Vertical (time) barrier in days. */
  maxHoldDays: number;
  /** Window for the σ estimate used to scale the barriers. */
  volWindow: number;
}

export const DEFAULT_BARRIER: BarrierConfig = {
  ptSigma: 1.5,
  slSigma: 1.5,
  maxHoldDays: 10,
  volWindow: 20,
};

function dailyVol(closes: number[], end: number, window: number): number | null {
  if (end < window) return null;
  const rs: number[] = [];
  for (let i = end - window + 1; i <= end; i++) {
    const prev = closes[i - 1]!;
    if (prev > 0) rs.push(closes[i]! / prev - 1);
  }
  if (rs.length < 2) return null;
  const m = rs.reduce((a, b) => a + b, 0) / rs.length;
  const v = rs.reduce((a, b) => a + (b - m) ** 2, 0) / (rs.length - 1);
  return Math.sqrt(v);
}

/** Label a single long entry at `entryIdx`; null if there isn't a forward window. */
export function tripleBarrierLabel(
  closes: number[],
  entryIdx: number,
  cfg: BarrierConfig = DEFAULT_BARRIER,
): LabeledSpan | null {
  const n = closes.length;
  if (entryIdx < cfg.volWindow || entryIdx >= n - 1) return null;
  const sigma = dailyVol(closes, entryIdx, cfg.volWindow);
  if (sigma === null || sigma <= 0) return null;
  const entry = closes[entryIdx]!;
  const pt = cfg.ptSigma * sigma;
  const sl = cfg.slSigma * sigma;
  const vertical = Math.min(entryIdx + cfg.maxHoldDays, n - 1);

  for (let t = entryIdx + 1; t <= vertical; t++) {
    const r = closes[t]! / entry - 1;
    if (r >= pt) return { entryIdx, exitIdx: t, label: 1 };
    if (r <= -sl) return { entryIdx, exitIdx: t, label: 0 };
  }
  const finalR = closes[vertical]! / entry - 1;
  return { entryIdx, exitIdx: vertical, label: finalR > 0 ? 1 : 0 };
}

/**
 * Label every eligible entry day in [fromIdx, n). Returns samples in time order,
 * each with its barrier span for purging. `fromIdx` should be past the feature warmup.
 */
export function labelSeries(
  closes: number[],
  fromIdx: number,
  cfg: BarrierConfig = DEFAULT_BARRIER,
): LabeledSpan[] {
  const out: LabeledSpan[] = [];
  for (let i = fromIdx; i < closes.length - 1; i++) {
    const s = tripleBarrierLabel(closes, i, cfg);
    if (s) out.push(s);
  }
  return out;
}
