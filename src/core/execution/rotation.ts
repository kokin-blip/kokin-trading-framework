/**
 * Cross-sectional momentum rotation — the "hunt strength" return engine
 * (vault note 28 next-candidates; both research reports list cross-sectional
 * momentum as a core evidenced crypto strategy). Pure (CLAUDE.md §2).
 *
 * Instead of reweighting a fixed base mix (the momentum track), rotation ranks
 * an entire UNIVERSE of coins by risk-adjusted momentum and holds only the
 * strongest few:
 *
 *  - eligibility: enough history for the lookback (young listings join later —
 *    no look-ahead, no survivorship fudge: they simply aren't tradeable yet);
 *  - absolute filter: assets with a negative lookback return are excluded, so
 *    an all-down tape rotates to cash instead of "the least-bad coin";
 *  - selection: top N by momentum ÷ realized vol;
 *  - weighting: equal or inverse-volatility across the selected basket.
 *
 * `backtestRotation` replays this on RAGGED daily-close series (every series
 * ends on the same most-recent day; older coins are longer), charging the
 * shared cost model, against equal-weight-universe and single-asset benchmarks.
 * NOT wired into the app scoreboard — evidence first (the house rule).
 */

import {
  DEFAULT_TRADE_COST_CONFIG,
  estimateTurnoverCostUsd,
  type TradeCostConfig,
} from './trade-costs';

export interface RotationConfig {
  /** How many of the strongest assets to hold. */
  topN: number;
  /** Momentum lookback in daily closes (120 per the 2026-07-04 sweep). */
  lookbackDays: number;
  /** Window for realized volatility, in daily returns. */
  volatilityDays: number;
  /** Exclude assets whose lookback return is negative (defensive cash). */
  absoluteFilter: boolean;
  /** How to weight the selected basket. */
  weighting: 'equal' | 'inverse_vol';
  /**
   * Turnover hysteresis: a currently-held asset stays as long as it still ranks
   * within `topN × holdBufferMultiple` (and passes the absolute filter). 1 =
   * no buffer (churn on every rank change); 2–3 cuts fee bleed dramatically.
   */
  holdBufferMultiple: number;
}

export const DEFAULT_ROTATION_CONFIG: RotationConfig = {
  topN: 5,
  lookbackDays: 120,
  volatilityDays: 30,
  absoluteFilter: true,
  weighting: 'inverse_vol',
  holdBufferMultiple: 2,
};

export interface RotationPick {
  assetId: string;
  weight: number;
  returnPct: number;
  volatilityPct: number;
  riskAdjustedMomentum: number;
}

export interface RotationTargetsResult {
  picks: RotationPick[];
  cashWeight: number;
  /** Assets that had enough history to be considered. */
  eligible: number;
}

const YEAR = 365;

function statsFor(
  closes: number[],
  config: RotationConfig,
): { returnPct: number; volatilityPct: number } | null {
  const lookback = Math.max(1, Math.floor(config.lookbackDays));
  if (closes.length <= lookback) return null;
  const start = closes[closes.length - 1 - lookback]!;
  const end = closes[closes.length - 1]!;
  if (start <= 0 || end <= 0) return null;

  const rets: number[] = [];
  const from = Math.max(1, closes.length - Math.max(2, config.volatilityDays));
  for (let i = from; i < closes.length; i++) {
    const prev = closes[i - 1]!;
    const cur = closes[i]!;
    if (prev > 0 && cur > 0) rets.push(cur / prev - 1);
  }
  if (rets.length < 2) return null;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length;
  return {
    returnPct: end / start - 1,
    volatilityPct: Math.sqrt(variance) * Math.sqrt(YEAR) * 100,
  };
}

/**
 * Rank the universe as of the LAST day of each series and build basket targets.
 * Weights sum to ≤ 1; the remainder (no eligible/positive assets) is cash.
 * `held` (current basket) enables the hold-buffer hysteresis: an incumbent
 * survives while it still ranks within `topN × holdBufferMultiple`.
 */
export function rotationTargets(
  closesById: Record<string, number[]>,
  config: RotationConfig = DEFAULT_ROTATION_CONFIG,
  held: string[] = [],
): RotationTargetsResult {
  const scored: RotationPick[] = [];
  let eligible = 0;
  for (const [assetId, closes] of Object.entries(closesById)) {
    const s = statsFor(closes, config);
    if (!s) continue;
    eligible += 1;
    if (config.absoluteFilter && s.returnPct <= 0) continue;
    // Floor the vol at 5% annualized so a near-flat series can't post an
    // absurd risk-adjusted score off floating-point dust.
    const riskAdj = s.returnPct / (Math.max(s.volatilityPct, 5) / 100);
    scored.push({ assetId, weight: 0, ...s, riskAdjustedMomentum: riskAdj });
  }
  scored.sort((a, b) => b.riskAdjustedMomentum - a.riskAdjustedMomentum);

  const topN = Math.max(1, Math.floor(config.topN));
  const bufferRank = topN * Math.max(1, config.holdBufferMultiple);
  const heldSet = new Set(held);
  // Incumbents that still rank inside the buffer keep their seat…
  const keep = scored.filter((p, i) => heldSet.has(p.assetId) && i < bufferRank).slice(0, topN);
  const kept = new Set(keep.map((p) => p.assetId));
  // …and the strongest newcomers fill the remaining seats.
  const picks = [...keep, ...scored.filter((p) => !kept.has(p.assetId))].slice(0, topN);
  if (picks.length === 0) return { picks: [], cashWeight: 1, eligible };

  if (config.weighting === 'inverse_vol') {
    const inv = picks.map((p) => (p.volatilityPct > 0 ? 1 / p.volatilityPct : 0));
    const sum = inv.reduce((s, x) => s + x, 0);
    picks.forEach((p, i) => {
      p.weight = sum > 0 ? inv[i]! / sum : 1 / picks.length;
    });
  } else {
    for (const p of picks) p.weight = 1 / picks.length;
  }
  return { picks, cashWeight: 0, eligible };
}

// ---------------------------------------------------------------------------
// Backtest over a ragged universe
// ---------------------------------------------------------------------------

export interface RotationBacktestOptions {
  rebalanceEveryDays: number;
  /** Leading days reserved so day 0 already has a full lookback. */
  warmup: number;
  config?: RotationConfig;
  tradeCosts?: TradeCostConfig;
}

export interface RotationTrackMetrics {
  totalReturnPct: number;
  annualizedReturnPct: number;
  maxDrawdownPct: number;
  volatilityPct: number;
  sharpe: number | null;
  sortino: number | null;
  totalCostUsd: number;
}

export interface RotationBacktestResult {
  /** Tradeable days simulated. */
  days: number;
  /** Assets in the universe (with any usable history). */
  universe: number;
  rotation: RotationTrackMetrics;
  /** Equal-weight of all currently-eligible assets, same cadence + costs. */
  equalWeight: RotationTrackMetrics;
  /** Buy-and-hold the single longest-history asset (usually BTC). */
  holdAnchor: RotationTrackMetrics;
  anchorId: string | null;
  /** Rotation equity curve (start = 100) for charting. */
  equity: number[];
  /** Selection trail: picks at each rebalance (for inspection). */
  trail: { day: number; picks: string[] }[];
}

const START_VALUE = 10_000;

interface Book {
  cash: number;
  units: Map<string, number>;
  costUsd: number;
}

function bookValue(b: Book, prices: Map<string, number>): number {
  let v = b.cash;
  for (const [id, u] of b.units) v += u * (prices.get(id) ?? 0);
  return v;
}

function rebalanceBook(
  b: Book,
  prices: Map<string, number>,
  weights: Map<string, number>,
  costs: TradeCostConfig,
): Book {
  const v = bookValue(b, prices);
  if (v <= 0) return b;
  let turnover = 0;
  const ids = new Set([...b.units.keys(), ...weights.keys()]);
  for (const id of ids) {
    const price = prices.get(id) ?? 0;
    const oldVal = (b.units.get(id) ?? 0) * price;
    const newVal = (weights.get(id) ?? 0) * v;
    turnover += Math.abs(newVal - oldVal);
  }
  const invested = [...weights.values()].reduce((s, w) => s + w, 0);
  turnover += Math.abs((1 - invested) * v - b.cash);
  const cost = estimateTurnoverCostUsd(turnover, costs);
  const vAfter = Math.max(0, v - cost);
  const units = new Map<string, number>();
  for (const [id, w] of weights) {
    const price = prices.get(id) ?? 0;
    if (price > 0 && w > 0) units.set(id, (w * vAfter) / price);
  }
  return { cash: Math.max(0, (1 - invested) * vAfter), units, costUsd: b.costUsd + cost };
}

function metricsFrom(equity: number[], costUsd: number): RotationTrackMetrics {
  const zero: RotationTrackMetrics = {
    totalReturnPct: 0,
    annualizedReturnPct: 0,
    maxDrawdownPct: 0,
    volatilityPct: 0,
    sharpe: null,
    sortino: null,
    totalCostUsd: costUsd,
  };
  if (equity.length < 2 || equity[0]! <= 0) return zero;
  const rets: number[] = [];
  let peak = equity[0]!;
  let maxDd = 0;
  for (let i = 1; i < equity.length; i++) {
    const prev = equity[i - 1]!;
    const cur = equity[i]!;
    if (prev > 0) rets.push(cur / prev - 1);
    if (cur > peak) peak = cur;
    if (peak > 0) maxDd = Math.min(maxDd, (cur - peak) / peak);
  }
  const n = equity.length - 1;
  const total = equity[equity.length - 1]! / equity[0]! - 1;
  const ann = Math.pow(1 + total, YEAR / n) - 1;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length;
  const sd = Math.sqrt(variance);
  const downside = rets.filter((r) => r < 0);
  const dd =
    downside.length > 0
      ? Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length) * Math.sqrt(YEAR)
      : 0;
  return {
    totalReturnPct: total * 100,
    annualizedReturnPct: ann * 100,
    maxDrawdownPct: maxDd * 100,
    volatilityPct: sd * Math.sqrt(YEAR) * 100,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(YEAR) : null,
    sortino: dd > 0 ? ann / dd : null,
    totalCostUsd: costUsd,
  };
}

/**
 * Replay rotation over ragged series (each ends on the same latest day). At
 * global day `j`, an asset of length `len` has a price when `j ≥ L − len`; its
 * history-so-far is `series.slice(0, j − (L − len) + 1)` — strictly no
 * look-ahead, and young listings become tradeable only once eligible.
 */
export function backtestRotation(
  closesById: Record<string, number[]>,
  opts: RotationBacktestOptions,
): RotationBacktestResult {
  const config = opts.config ?? DEFAULT_ROTATION_CONFIG;
  const costs = opts.tradeCosts ?? DEFAULT_TRADE_COST_CONFIG;
  const entries = Object.entries(closesById).filter(([, s]) => s.length > 1);
  const empty: RotationBacktestResult = {
    days: 0,
    universe: entries.length,
    rotation: metricsFrom([], 0),
    equalWeight: metricsFrom([], 0),
    holdAnchor: metricsFrom([], 0),
    anchorId: null,
    equity: [],
    trail: [],
  };
  if (entries.length === 0) return empty;

  const L = Math.max(...entries.map(([, s]) => s.length));
  const start = Math.max(1, Math.floor(opts.warmup));
  if (L - start < 2) return empty;

  const offset = new Map(entries.map(([id, s]) => [id, L - s.length]));
  const priceAt = (id: string, j: number): number | null => {
    const off = offset.get(id)!;
    if (j < off) return null;
    const p = closesById[id]![j - off]!;
    return p > 0 ? p : null;
  };
  const historyTo = (id: string, j: number): number[] => {
    const off = offset.get(id)!;
    return j < off ? [] : closesById[id]!.slice(0, j - off + 1);
  };
  const pricesAt = (j: number): Map<string, number> => {
    const m = new Map<string, number>();
    for (const [id] of entries) {
      const p = priceAt(id, j);
      if (p !== null) m.set(id, p);
    }
    return m;
  };

  // Anchor benchmark = the longest series (offset 0), typically BTC.
  const anchorId = entries.reduce((a, b) => (b[1].length > a[1].length ? b : a))[0];

  let rotation: Book = { cash: START_VALUE, units: new Map(), costUsd: 0 };
  let equal: Book = { cash: START_VALUE, units: new Map(), costUsd: 0 };
  let anchor: Book = { cash: START_VALUE, units: new Map(), costUsd: 0 };
  anchor = rebalanceBook(anchor, pricesAt(start), new Map([[anchorId, 1]]), costs);

  const rotEq: number[] = [];
  const eqEq: number[] = [];
  const anEq: number[] = [];
  const trail: { day: number; picks: string[] }[] = [];

  for (let j = start; j < L; j++) {
    const t = j - start;
    const prices = pricesAt(j);

    if (t % Math.max(1, opts.rebalanceEveryDays) === 0) {
      // Rotation read from history up to today only.
      const hist: Record<string, number[]> = {};
      for (const [id] of entries) {
        const h = historyTo(id, j);
        if (h.length > 0) hist[id] = h;
      }
      const held = [...rotation.units.keys()].filter((id) => (rotation.units.get(id) ?? 0) > 0);
      const r = rotationTargets(hist, config, held);
      trail.push({ day: t, picks: r.picks.map((p) => p.assetId) });
      rotation = rebalanceBook(rotation, prices, new Map(r.picks.map((p) => [p.assetId, p.weight])), costs);

      // Equal-weight benchmark over the same eligible set (needs the lookback
      // too, so both tracks face the same investable universe).
      const eligibleIds = Object.entries(hist)
        .filter(([, h]) => h.length > config.lookbackDays)
        .map(([id]) => id);
      const w = eligibleIds.length > 0 ? 1 / eligibleIds.length : 0;
      equal = rebalanceBook(equal, prices, new Map(eligibleIds.map((id) => [id, w])), costs);
    }

    rotEq.push(bookValue(rotation, prices));
    eqEq.push(bookValue(equal, prices));
    anEq.push(bookValue(anchor, prices));
  }

  return {
    days: L - start,
    universe: entries.length,
    rotation: metricsFrom(rotEq, rotation.costUsd),
    equalWeight: metricsFrom(eqEq, equal.costUsd),
    holdAnchor: metricsFrom(anEq, anchor.costUsd),
    anchorId,
    equity: rotEq.map((v) => (rotEq[0]! > 0 ? (v / rotEq[0]!) * 100 : 0)),
    trail,
  };
}
