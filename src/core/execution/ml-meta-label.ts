/**
 * Meta-label research study — ties the supervised pieces together into one honest,
 * purged out-of-sample readout: "does a small model, given today's features, predict
 * whether a long entry pays off — better than the base rate — OUT OF SAMPLE?"
 *
 * Pipeline (all pure): feature rows ({@link ./ml-features}) + triple-barrier labels
 * ({@link ./ml-labeling}) → purged/embargoed K-fold ({@link ./ml-purged-cv}) →
 * logistic regression ({@link ./ml-logistic}) trained per fold, predictions pooled
 * across the held-out folds → rank-AUC, precision, and uplift over the base rate.
 *
 * With little data the honest verdict is usually `no_edge` — and that's the point:
 * the pipeline refuses to manufacture confidence. It improves as history grows.
 */

import { FEATURE_NAMES, FEATURE_WARMUP, featureRow } from './ml-features';
import { DEFAULT_BARRIER, tripleBarrierLabel, type BarrierConfig } from './ml-labeling';
import { purgedKFold, type Span } from './ml-purged-cv';
import { DEFAULT_LOGISTIC, predictProba, trainLogistic, type LogisticOptions } from './ml-logistic';

export type MetaLabelVerdict = 'edge' | 'no_edge' | 'insufficient_data';

export interface FeatureWeight {
  name: string;
  weight: number;
}

export interface MetaLabelResult {
  samples: number;
  folds: number;
  /** Share of entries that were profitable — what a coin-flip "always take" would hit. */
  baseRatePct: number;
  /** Threshold-free rank-AUC over pooled out-of-sample predictions (0.5 = no skill). */
  aucOos: number | null;
  /** Among OOS entries the model flagged (p ≥ 0.5), share that paid off. */
  precisionOos: number | null;
  /** Share of OOS entries the model flagged to take. */
  coveragePct: number | null;
  /** precisionOos − baseRate, in percentage points — the model's edge over "always take". */
  upliftPp: number | null;
  /** Standardized-feature weights from a full-sample fit (for interpretation only). */
  weights: FeatureWeight[];
  verdict: MetaLabelVerdict;
  note: string;
}

export interface MetaLabelOptions {
  barrier?: BarrierConfig;
  logistic?: LogisticOptions;
  folds?: number;
  minSamples?: number;
}

const INSUFFICIENT = (samples: number, note: string): MetaLabelResult => ({
  samples,
  folds: 0,
  baseRatePct: 0,
  aucOos: null,
  precisionOos: null,
  coveragePct: null,
  upliftPp: null,
  weights: [],
  verdict: 'insufficient_data',
  note,
});

/** Mann–Whitney rank AUC of scores vs binary labels; null if one class is absent. */
function rankAuc(scores: number[], labels: number[]): number | null {
  let pos = 0;
  let neg = 0;
  for (const l of labels) {
    if (l === 1) pos += 1;
    else neg += 1;
  }
  if (pos === 0 || neg === 0) return null;
  let concordant = 0;
  for (let i = 0; i < scores.length; i++) {
    if (labels[i] !== 1) continue;
    for (let j = 0; j < scores.length; j++) {
      if (labels[j] !== 0) continue;
      if (scores[i]! > scores[j]!) concordant += 1;
      else if (scores[i]! === scores[j]!) concordant += 0.5;
    }
  }
  return concordant / (pos * neg);
}

/**
 * Run the meta-label study over one close series (e.g. the portfolio's base-mix index).
 */
export function runMetaLabelStudy(closes: number[], opts: MetaLabelOptions = {}): MetaLabelResult {
  const barrier = opts.barrier ?? DEFAULT_BARRIER;
  const logistic = opts.logistic ?? DEFAULT_LOGISTIC;
  const folds = opts.folds ?? 5;
  const minSamples = opts.minSamples ?? 60;

  // Build aligned (features, label, span) samples, look-ahead-free.
  const X: number[][] = [];
  const y: number[] = [];
  const spans: Span[] = [];
  for (let i = FEATURE_WARMUP; i < closes.length - 1; i++) {
    const f = featureRow(closes, i);
    if (!f) continue;
    const lab = tripleBarrierLabel(closes, i, barrier);
    if (!lab) continue;
    X.push(f);
    y.push(lab.label);
    spans.push({ entryIdx: lab.entryIdx, exitIdx: lab.exitIdx });
  }

  if (X.length < minSamples) {
    return INSUFFICIENT(X.length, `Only ${X.length} labeled samples — need ~${minSamples}+ for a purged ${folds}-fold study.`);
  }
  const baseRate = y.reduce((a, b) => a + b, 0) / y.length;

  const cvFolds = purgedKFold(spans, folds);
  const oosScores: number[] = [];
  const oosLabels: number[] = [];
  for (const fold of cvFolds) {
    if (fold.trainIdx.length < 10) continue; // purging can thin a fold; skip if too small
    const trainX = fold.trainIdx.map((i) => X[i]!);
    const trainY = fold.trainIdx.map((i) => y[i]!);
    const model = trainLogistic(trainX, trainY, logistic);
    for (const i of fold.testIdx) {
      oosScores.push(predictProba(model, X[i]!));
      oosLabels.push(y[i]!);
    }
  }

  if (oosScores.length < minSamples / 2) {
    return INSUFFICIENT(X.length, `Purging left too few out-of-sample predictions (${oosScores.length}) to judge. Need more history.`);
  }

  const auc = rankAuc(oosScores, oosLabels);
  let flagged = 0;
  let flaggedHits = 0;
  for (let i = 0; i < oosScores.length; i++) {
    if (oosScores[i]! >= 0.5) {
      flagged += 1;
      if (oosLabels[i] === 1) flaggedHits += 1;
    }
  }
  const precision = flagged > 0 ? flaggedHits / flagged : null;
  const coverage = oosScores.length > 0 ? flagged / oosScores.length : null;
  const uplift = precision !== null ? (precision - baseRate) * 100 : null;

  // Full-sample fit purely for interpretable weights (not used for scoring).
  const full = trainLogistic(X, y, logistic);
  const weights: FeatureWeight[] = FEATURE_NAMES.map((name, j) => ({ name, weight: full.weights[j] ?? 0 }));

  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
  const edge = auc !== null && auc >= 0.55 && uplift !== null && uplift >= 2;
  const verdict: MetaLabelVerdict = edge ? 'edge' : 'no_edge';
  const note = edge
    ? `Out-of-sample the model beats the base rate: AUC ${auc!.toFixed(2)}, precision ${pct(precision)} vs a ${pct(baseRate)} base rate (+${uplift!.toFixed(1)}pp) over ${oosScores.length} held-out entries. Promising — keep validating as data grows.`
    : `No out-of-sample edge yet: AUC ${auc === null ? '—' : auc.toFixed(2)} (0.50 = coin-flip), precision ${pct(precision)} vs ${pct(baseRate)} base rate. Expected on ${X.length} samples — the model is honest infrastructure that will sharpen as history accumulates.`;

  return {
    samples: X.length,
    folds: cvFolds.length,
    baseRatePct: baseRate * 100,
    aucOos: auc,
    precisionOos: precision,
    coveragePct: coverage === null ? null : coverage * 100,
    upliftPp: uplift,
    weights,
    verdict,
    note,
  };
}
