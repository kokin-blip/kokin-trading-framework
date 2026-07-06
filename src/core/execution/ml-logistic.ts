/**
 * L2-regularized logistic regression, trained with plain batch gradient descent.
 * Deliberately the "smaller model than you expect" the research reports recommend for
 * short, noisy financial samples: interpretable weights, no external ML dependency
 * (§1A — pure TS), and stable enough to trust under purged CV. Features are
 * standardized from the training fold only, so there's no leakage from test rows.
 */

export interface LogisticModel {
  weights: number[];
  bias: number;
  mean: number[];
  std: number[];
}

export interface LogisticOptions {
  /** Gradient-descent steps. */
  epochs: number;
  /** Learning rate. */
  lr: number;
  /** L2 penalty strength. */
  l2: number;
}

export const DEFAULT_LOGISTIC: LogisticOptions = { epochs: 400, lr: 0.1, l2: 1.0 };

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function standardizeParams(X: number[][]): { mean: number[]; std: number[] } {
  const d = X[0]!.length;
  const mean = new Array<number>(d).fill(0);
  const std = new Array<number>(d).fill(0);
  for (const row of X) for (let j = 0; j < d; j++) mean[j]! += row[j]!;
  for (let j = 0; j < d; j++) mean[j]! /= X.length;
  for (const row of X) for (let j = 0; j < d; j++) std[j]! += (row[j]! - mean[j]!) ** 2;
  for (let j = 0; j < d; j++) std[j]! = Math.sqrt(std[j]! / X.length) || 1; // guard σ=0
  return { mean, std };
}

function applyStd(x: number[], mean: number[], std: number[]): number[] {
  return x.map((v, j) => (v - mean[j]!) / std[j]!);
}

/** Fit a logistic model. Returns a degenerate constant model if a class is missing. */
export function trainLogistic(
  X: number[][],
  y: number[],
  opts: LogisticOptions = DEFAULT_LOGISTIC,
): LogisticModel {
  const d = X[0]?.length ?? 0;
  const base: LogisticModel = {
    weights: new Array<number>(d).fill(0),
    bias: 0,
    mean: new Array<number>(d).fill(0),
    std: new Array<number>(d).fill(1),
  };
  if (X.length === 0 || d === 0) return base;

  const pos = y.reduce((a, b) => a + b, 0);
  // Only one class present → predict the base rate via bias, no gradient on weights.
  if (pos === 0 || pos === y.length) {
    const p = Math.min(Math.max(pos / y.length, 1e-6), 1 - 1e-6);
    return { ...base, bias: Math.log(p / (1 - p)) };
  }

  const { mean, std } = standardizeParams(X);
  const Xs = X.map((r) => applyStd(r, mean, std));
  const w = new Array<number>(d).fill(0);
  let b = 0;
  const m = Xs.length;

  for (let epoch = 0; epoch < opts.epochs; epoch++) {
    const gradW = new Array<number>(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < m; i++) {
      const row = Xs[i]!;
      let z = b;
      for (let j = 0; j < d; j++) z += w[j]! * row[j]!;
      const err = sigmoid(z) - y[i]!;
      for (let j = 0; j < d; j++) gradW[j]! += err * row[j]!;
      gradB += err;
    }
    for (let j = 0; j < d; j++) w[j]! -= opts.lr * (gradW[j]! / m + (opts.l2 * w[j]!) / m);
    b -= opts.lr * (gradB / m);
  }
  return { weights: w, bias: b, mean, std };
}

/** Predicted P(label = 1) for a raw feature row. */
export function predictProba(model: LogisticModel, x: number[]): number {
  const xs = applyStd(x, model.mean, model.std);
  let z = model.bias;
  for (let j = 0; j < model.weights.length; j++) z += model.weights[j]! * xs[j]!;
  return sigmoid(z);
}
