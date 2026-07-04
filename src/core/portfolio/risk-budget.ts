/**
 * Risk-budgeting allocation methods — turn a set of assets' price histories into
 * target weights that account for RISK, not just market cap or equal splits.
 *
 * Two pure methods (both free: they run on the daily closes the app already fetches):
 *   - INVERSE-VOL ("naive risk parity"): weight ∝ 1/σ, so calmer assets carry more
 *     of the book and one volatile coin can't dominate portfolio risk. Ignores how
 *     assets move together.
 *   - HRP (Hierarchical Risk Parity, López de Prado 2016): clusters assets by
 *     return correlation, then splits risk across the clusters via recursive
 *     bisection. This is the one that matters for crypto majors, which are highly
 *     correlated — cap/equal weighting silently over-concentrates the BTC-beta bet;
 *     HRP diversifies across the correlation structure instead.
 *
 * Everything here is pure and deterministic (CLAUDE.md §2/§8). A suggestion only —
 * the caller still lets the user review before saving; nothing is executed.
 */

/** Daily simple returns from a close series (length n → n-1 returns). */
export function dailyReturns(closes: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const prev = closes[i - 1]!;
    if (prev > 0 && Number.isFinite(prev) && Number.isFinite(closes[i]!)) {
      out.push(closes[i]! / prev - 1);
    } else {
      out.push(0);
    }
  }
  return out;
}

/**
 * Align per-asset close series to a common recent window and return a returns matrix
 * (row = asset, all rows equal length). Returns null when fewer than two assets have
 * at least `minObs` return observations in common — the caller then falls back.
 */
export function alignReturns(closesByAsset: number[][], minObs = 30): number[][] | null {
  const usable = closesByAsset.filter((c) => c.length >= minObs + 1);
  if (usable.length < 2 || usable.length !== closesByAsset.length) return null;
  const len = Math.min(...closesByAsset.map((c) => c.length));
  const returns = closesByAsset.map((c) => dailyReturns(c.slice(c.length - len)));
  const T = returns[0]!.length;
  if (T < minObs) return null;
  return returns;
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Sample covariance matrix of a returns matrix (rows = assets). */
export function covariance(returnsByAsset: number[][]): number[][] {
  const n = returnsByAsset.length;
  const T = returnsByAsset[0]!.length;
  const means = returnsByAsset.map(mean);
  const cov: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const denom = Math.max(T - 1, 1);
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let s = 0;
      for (let t = 0; t < T; t++) s += (returnsByAsset[i]![t]! - means[i]!) * (returnsByAsset[j]![t]! - means[j]!);
      const v = s / denom;
      cov[i]![j] = v;
      cov[j]![i] = v;
    }
  }
  return cov;
}

/** Correlation matrix from a covariance matrix. */
export function correlation(cov: number[][]): number[][] {
  const sd = cov.map((row, i) => Math.sqrt(Math.max(row[i]!, 0)));
  return cov.map((row, i) =>
    row.map((c, j) => {
      const d = sd[i]! * sd[j]!;
      return d > 0 ? Math.max(-1, Math.min(1, c / d)) : i === j ? 1 : 0;
    }),
  );
}

function normalize(weights: number[]): number[] {
  const s = weights.reduce((a, b) => a + b, 0);
  if (!(s > 0)) return weights.map(() => 1 / weights.length);
  return weights.map((w) => w / s);
}

/** Inverse-volatility ("naive risk parity") weights: wᵢ ∝ 1/σᵢ. */
export function inverseVolWeights(returnsByAsset: number[][]): number[] {
  const cov = covariance(returnsByAsset);
  const inv = cov.map((row, i) => {
    const sd = Math.sqrt(Math.max(row[i]!, 0));
    return sd > 0 ? 1 / sd : 0;
  });
  if (inv.every((v) => v === 0)) return returnsByAsset.map(() => 1 / returnsByAsset.length);
  return normalize(inv);
}

// --- HRP internals ------------------------------------------------------------

type LinkRow = [number, number, number, number]; // [clusterA, clusterB, distance, size]

/** Single-linkage agglomerative clustering → a scipy-style linkage matrix. O(n³), n≤~30. */
export function singleLinkage(dist: number[][]): LinkRow[] {
  const n = dist.length;
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) members.set(i, [i]);
  const clusterDist = (a: number[], b: number[]): number => {
    let m = Infinity;
    for (const i of a) for (const j of b) m = Math.min(m, dist[i]![j]!);
    return m;
  };
  const link: LinkRow[] = [];
  let nextId = n;
  while (members.size > 1) {
    const ids = [...members.keys()];
    let best = Infinity;
    let bi = ids[0]!;
    let bj = ids[1]!;
    for (let x = 0; x < ids.length; x++) {
      for (let y = x + 1; y < ids.length; y++) {
        const d = clusterDist(members.get(ids[x]!)!, members.get(ids[y]!)!);
        if (d < best) {
          best = d;
          bi = ids[x]!;
          bj = ids[y]!;
        }
      }
    }
    const a = Math.min(bi, bj);
    const b = Math.max(bi, bj);
    const merged = [...members.get(a)!, ...members.get(b)!];
    link.push([a, b, best, merged.length]);
    members.delete(a);
    members.delete(b);
    members.set(nextId, merged);
    nextId++;
  }
  return link;
}

/** Recover the quasi-diagonal leaf ordering (seriation) from a linkage matrix. */
export function quasiDiag(link: LinkRow[], n: number): number[] {
  if (link.length === 0) return n === 1 ? [0] : [];
  let order = [n + link.length - 1]; // top (last-merged) cluster id
  while (order.some((id) => id >= n)) {
    const next: number[] = [];
    for (const id of order) {
      if (id < n) next.push(id);
      else {
        const [a, b] = link[id - n]!;
        next.push(a, b);
      }
    }
    order = next;
  }
  return order;
}

function inverseVarianceWeights(cov: number[][], idxs: number[]): number[] {
  const inv = idxs.map((i) => {
    const v = cov[i]![i]!;
    return v > 0 ? 1 / v : 0;
  });
  const s = inv.reduce((a, b) => a + b, 0);
  return s > 0 ? inv.map((v) => v / s) : idxs.map(() => 1 / idxs.length);
}

function clusterVariance(cov: number[][], idxs: number[]): number {
  const w = inverseVarianceWeights(cov, idxs);
  let v = 0;
  for (let a = 0; a < idxs.length; a++) {
    for (let b = 0; b < idxs.length; b++) v += w[a]! * cov[idxs[a]!]![idxs[b]!]! * w[b]!;
  }
  return v;
}

/**
 * Hierarchical Risk Parity weights. Clusters assets by correlation distance, orders
 * them quasi-diagonally, then allocates by recursive bisection so risk is split
 * across correlated clusters rather than across individual (redundant) assets.
 */
export function hrpWeights(returnsByAsset: number[][]): number[] {
  const n = returnsByAsset.length;
  if (n === 1) return [1];
  const cov = covariance(returnsByAsset);
  const corr = correlation(cov);
  const dist = corr.map((row) => row.map((c) => Math.sqrt(Math.max(0, 0.5 * (1 - c)))));
  const order = quasiDiag(singleLinkage(dist), n);

  const w = new Array<number>(n).fill(0);
  for (const i of order) w[i] = 1;
  let clusters: number[][] = [order];
  while (clusters.length > 0) {
    const next: number[][] = [];
    for (const c of clusters) {
      if (c.length <= 1) continue;
      const half = Math.floor(c.length / 2);
      const left = c.slice(0, half);
      const right = c.slice(half);
      const vLeft = clusterVariance(cov, left);
      const vRight = clusterVariance(cov, right);
      const total = vLeft + vRight;
      const alpha = total > 0 ? 1 - vLeft / total : 0.5;
      for (const i of left) w[i]! *= alpha;
      for (const i of right) w[i]! *= 1 - alpha;
      next.push(left, right);
    }
    clusters = next;
  }
  return normalize(w);
}

export type RiskBudgetMethod = 'inverse_vol' | 'hrp';

/**
 * Top-level entry: per-asset daily closes → risk-budget weights in the SAME order.
 * Returns null when there isn't enough overlapping history to be trustworthy, so the
 * caller can fall back to market-cap / equal weight.
 */
export function riskBudgetWeights(
  closesByAsset: number[][],
  method: RiskBudgetMethod,
  minObs = 30,
): number[] | null {
  if (closesByAsset.length < 2) return null;
  const returns = alignReturns(closesByAsset, minObs);
  if (!returns) return null;
  const weights = method === 'hrp' ? hrpWeights(returns) : inverseVolWeights(returns);
  if (weights.some((w) => !Number.isFinite(w))) return null;
  return weights;
}
