/**
 * Paper wallet — a persistent, pretend bag of coins the user stocks themselves
 * to ask "how would this have fared if I'd let the rebalancing algorithm run it
 * against the real market?". No real funds; entirely a simulation.
 *
 * Two pure pieces (CLAUDE.md §2), both deterministic — positions/prices in, a
 * result out, no I/O:
 *  - {@link valuePositions}: value the bag at a live price map.
 *  - {@link backtestPaperWallet}: replay real daily closes forward, running a
 *    periodically-rebalanced track against a plain buy-and-hold track, so the
 *    user sees the rebalancing premium (or drag) over the window.
 */

/** One holding in the pretend wallet (quantity only — no cost basis; it's a sim). */
export interface PaperWalletPosition {
  assetId: string;
  symbol: string;
  quantity: number;
}

/** A position valued at a point in time. */
export interface ValuedPaperPosition extends PaperWalletPosition {
  /** Live spot; `null` when unpriced. */
  priceUsd: number | null;
  /** `quantity × priceUsd`; `null` when unpriced. */
  valueUsd: number | null;
}

export interface PaperWalletValue {
  positions: ValuedPaperPosition[];
  totalUsd: number;
  /** Count of positions we couldn't price. */
  unpriced: number;
}

/** Value the wallet at a price map keyed by `assetId`. Never mutates inputs. */
export function valuePositions(
  positions: PaperWalletPosition[],
  priceById: Record<string, number | undefined>,
): PaperWalletValue {
  let totalUsd = 0;
  let unpriced = 0;
  const valued = positions.map((p): ValuedPaperPosition => {
    const price = priceById[p.assetId];
    const priceUsd = typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null;
    const valueUsd = priceUsd === null ? null : p.quantity * priceUsd;
    if (valueUsd === null) unpriced++;
    else totalUsd += valueUsd;
    return { ...p, priceUsd, valueUsd };
  });
  return { positions: valued, totalUsd, unpriced };
}

export interface CandidateRotation {
  /** Positions after rotating a sleeve into the candidate (quantities only). */
  positions: { assetId: string; quantity: number }[];
  /** USD value routed into the candidate. */
  sleeveUsd: number;
  /** Units of the candidate added. */
  addedQty: number;
  /** False when there was nothing to fund from / the candidate price is bad. */
  ok: boolean;
}

/**
 * Rotate a fraction (`sleevePct`) of the pretend wallet's value into a buy
 * candidate — funded by trimming EVERY existing position proportionally, never
 * by injecting fake cash. Value is conserved (what's trimmed = what's bought), so
 * a paper "buy" rotates the bag exactly like the auto layer does. Pure: positions
 * + a price map in, new positions out. `candidateId` may already be held (merges).
 */
export function rotateIntoCandidate(input: {
  positions: { assetId: string; quantity: number }[];
  priceById: Record<string, number | undefined>;
  candidateId: string;
  candidatePriceUsd: number;
  sleevePct: number;
}): CandidateRotation {
  const sleeve = Math.max(0, Math.min(0.5, input.sleevePct));
  let total = 0;
  for (const p of input.positions) {
    const px = input.priceById[p.assetId];
    if (typeof px === 'number' && px > 0) total += p.quantity * px;
  }
  if (total <= 0 || !(input.candidatePriceUsd > 0) || sleeve <= 0) {
    return { positions: input.positions, sleeveUsd: 0, addedQty: 0, ok: false };
  }
  const sleeveUsd = total * sleeve;
  const addedQty = sleeveUsd / input.candidatePriceUsd;
  const out: { assetId: string; quantity: number }[] = [];
  let candidateQty = 0;
  for (const p of input.positions) {
    const trimmed = p.quantity * (1 - sleeve);
    if (p.assetId === input.candidateId) {
      candidateQty = trimmed;
      continue;
    }
    if (trimmed > 0) out.push({ assetId: p.assetId, quantity: trimmed });
  }
  out.push({ assetId: input.candidateId, quantity: candidateQty + addedQty });
  return { positions: out, sleeveUsd, addedQty, ok: true };
}

/** One day of the backtest: the two tracks' values at that close. */
export interface PaperBacktestPoint {
  /** Unix ms of the close. */
  t: number;
  algoValueUsd: number;
  holdValueUsd: number;
}

export interface PaperBacktest {
  /** Window length actually simulated (days of overlapping history). */
  days: number;
  startValueUsd: number;
  algoEndValueUsd: number;
  algoReturnPct: number;
  holdEndValueUsd: number;
  holdReturnPct: number;
  /** Number of rebalance events applied to the algo track. */
  rebalanceCount: number;
  /** Symbols that had enough history to be included. */
  includedSymbols: string[];
  /** Symbols dropped for missing/short price history. */
  skippedSymbols: string[];
  series: PaperBacktestPoint[];
}

export interface PaperBacktestOpts {
  /** Rebalance cadence in days (e.g. 7 = weekly). Clamped to ≥ 1. */
  rebalanceEveryDays: number;
  /**
   * Target weights by `assetId` (need not sum to 1 — renormalized over the
   * included, targeted assets). Empty/omitted → constant-mix: hold the wallet's
   * day-0 value weights, rebalancing back to them each cadence.
   */
  targets?: { assetId: string; weight: number }[];
  /** Unix ms of the most recent close; earlier days are spaced 1 day back. */
  now: number;
}

const DAY_MS = 86_400_000;

/**
 * Replay the wallet against real daily closes (oldest-first, keyed by assetId),
 * comparing a periodically-rebalanced "algo" track to a static buy-and-hold
 * track. Rebalancing conserves total value at current prices, so both tracks
 * start equal; they diverge as the mix is reset over time.
 *
 * Returns `null` when no position has at least 2 overlapping days of history.
 */
export function backtestPaperWallet(
  positions: PaperWalletPosition[],
  closesById: Record<string, number[]>,
  opts: PaperBacktestOpts,
): PaperBacktest | null {
  const cadence = Math.max(1, Math.floor(opts.rebalanceEveryDays));

  const included: { pos: PaperWalletPosition; closes: number[] }[] = [];
  const skippedSymbols: string[] = [];
  for (const pos of positions) {
    const closes = closesById[pos.assetId];
    if (pos.quantity > 0 && Array.isArray(closes) && closes.length >= 2) {
      included.push({ pos, closes });
    } else {
      skippedSymbols.push(pos.symbol);
    }
  }
  if (included.length === 0) return null;

  // Align to the shortest overlapping window (assume daily cadence lines up at
  // the recent end), taking the last L closes of each series.
  const L = Math.min(...included.map((x) => x.closes.length));
  if (L < 2) return null;
  const assets = included.map(({ pos, closes }) => ({
    id: pos.assetId,
    symbol: pos.symbol,
    qty: pos.quantity,
    prices: closes.slice(closes.length - L),
  }));

  // Target weights for the algo track.
  const weight = new Map<string, number>();
  const explicit = (opts.targets ?? []).filter((t) => assets.some((a) => a.id === t.assetId));
  if (explicit.length > 0) {
    const sum = explicit.reduce((s, t) => s + Math.max(0, t.weight), 0);
    for (const a of assets) weight.set(a.id, 0);
    if (sum > 0) for (const t of explicit) weight.set(t.assetId, Math.max(0, t.weight) / sum);
  } else {
    // Constant-mix: day-0 value weights.
    const v0 = assets.map((a) => a.qty * (a.prices[0] ?? 0));
    const total0 = v0.reduce((s, v) => s + v, 0);
    assets.forEach((a, i) => weight.set(a.id, total0 > 0 ? (v0[i] ?? 0) / total0 : 0));
  }

  const holdQty = new Map(assets.map((a) => [a.id, a.qty]));
  const algoQty = new Map(assets.map((a) => [a.id, a.qty]));

  const valueAt = (qty: Map<string, number>, d: number): number =>
    assets.reduce((s, a) => s + (qty.get(a.id) ?? 0) * (a.prices[d] ?? 0), 0);

  const rebalance = (qty: Map<string, number>, d: number): void => {
    const total = valueAt(qty, d);
    for (const a of assets) {
      const price = a.prices[d] ?? 0;
      const targetValue = total * (weight.get(a.id) ?? 0);
      qty.set(a.id, price > 0 ? targetValue / price : (qty.get(a.id) ?? 0));
    }
  };

  const series: PaperBacktestPoint[] = [];
  let rebalanceCount = 0;
  for (let d = 0; d < L; d++) {
    if (d % cadence === 0) {
      rebalance(algoQty, d);
      rebalanceCount++;
    }
    series.push({
      t: opts.now - (L - 1 - d) * DAY_MS,
      algoValueUsd: valueAt(algoQty, d),
      holdValueUsd: valueAt(holdQty, d),
    });
  }

  const start = series[0]!.holdValueUsd;
  const algoEnd = series[L - 1]!.algoValueUsd;
  const holdEnd = series[L - 1]!.holdValueUsd;
  const ret = (end: number): number => (start > 0 ? (end / start - 1) * 100 : 0);

  return {
    days: L,
    startValueUsd: start,
    algoEndValueUsd: algoEnd,
    algoReturnPct: ret(algoEnd),
    holdEndValueUsd: holdEnd,
    holdReturnPct: ret(holdEnd),
    rebalanceCount,
    includedSymbols: assets.map((a) => a.symbol),
    skippedSymbols,
    series,
  };
}
