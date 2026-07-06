/**
 * Tax-aware sale preview — what you keep is after-tax. Pure (CLAUDE.md §2).
 *
 * The app is the rare tool holding both the full tax-lot ledger AND the
 * strategy engine, so before any sale is recorded (or a rebalance sell is
 * trusted), it can dry-run the disposal through {@link disposeLots} under
 * EVERY cost-basis method and show the honest consequence of each: how much
 * of the gain lands short-term (taxed at the higher marginal rate) vs
 * long-term, the estimated tax under the user's assumed rates, and which
 * method keeps the most. Losing lots surface as harvest opportunities: a loss
 * realized on a sale you were making anyway is a tax asset.
 *
 * Estimates only — none of this is tax advice, rates are user assumptions,
 * and jurisdictions differ. The preview changes nothing until a sale is
 * actually recorded.
 */

import { disposeLots } from './costbasis';
import type { CostBasisMethod, TaxLot } from '../types';

/** User-assumed marginal rates (%, not fractions). Illustration, not advice. */
export interface TaxRateAssumption {
  /** Marginal rate on short-term gains (ordinary income), e.g. 24. */
  shortTermPct: number;
  /** Rate on long-term gains, e.g. 15. */
  longTermPct: number;
}

export const DEFAULT_TAX_RATES: TaxRateAssumption = { shortTermPct: 24, longTermPct: 15 };

/** One method's dry-run outcome for the proposed sale. */
export interface SaleTaxPreview {
  method: CostBasisMethod;
  /** Realized gain (may be negative = loss) split by holding period. */
  shortTermGainUsd: number;
  longTermGainUsd: number;
  totalGainUsd: number;
  /**
   * Estimated tax at the assumed rates. Losses count as negative tax (an
   * offset against other gains) — a simplification, clearly labeled.
   */
  estTaxUsd: number;
  /** Proceeds minus estimated tax — the honest keep. */
  netProceedsUsd: number;
  /** Unsold remainder when the ledger can't cover the quantity. */
  shortfall: number;
}

export interface SaleTaxComparison {
  previews: SaleTaxPreview[];
  /** The method with the lowest estimated tax for THIS sale. */
  cheapest: CostBasisMethod;
  /** Estimated tax saved by using `cheapest` instead of `currentMethod`. */
  savingsVsCurrentUsd: number;
  currentMethod: CostBasisMethod;
  /** True when the sale realizes a net loss under the current method (harvest). */
  harvestsLoss: boolean;
  /** Plain-English one-liner for the UI. */
  note: string;
}

export const COST_BASIS_METHODS: CostBasisMethod[] = ['fifo', 'lifo', 'hifo', 'average'];

/** Dry-run one method (pure — the ledger is untouched). */
export function previewSaleTax(
  openLots: TaxLot[],
  assetId: string,
  quantity: number,
  proceedsUsd: number,
  method: CostBasisMethod,
  rates: TaxRateAssumption = DEFAULT_TAX_RATES,
  now = Date.now(),
): SaleTaxPreview {
  const r = disposeLots(openLots, assetId, quantity, proceedsUsd, method, now);
  let shortGain = 0;
  let longGain = 0;
  for (const d of r.disposals) {
    if (d.longTerm) longGain += d.realizedPnlUsd;
    else shortGain += d.realizedPnlUsd;
  }
  const estTaxUsd =
    (shortGain * Math.max(0, rates.shortTermPct)) / 100 +
    (longGain * Math.max(0, rates.longTermPct)) / 100;
  return {
    method,
    shortTermGainUsd: shortGain,
    longTermGainUsd: longGain,
    totalGainUsd: shortGain + longGain,
    estTaxUsd,
    netProceedsUsd: proceedsUsd - estTaxUsd,
    shortfall: r.shortfall,
  };
}

const fmtUsd = (n: number): string =>
  `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

/** Compare the sale under every method and name the cheapest (pure). */
export function compareSaleTax(
  openLots: TaxLot[],
  assetId: string,
  quantity: number,
  proceedsUsd: number,
  currentMethod: CostBasisMethod,
  rates: TaxRateAssumption = DEFAULT_TAX_RATES,
  now = Date.now(),
): SaleTaxComparison {
  const previews = COST_BASIS_METHODS.map((m) =>
    previewSaleTax(openLots, assetId, quantity, proceedsUsd, m, rates, now),
  );
  const cheapest = previews.reduce((a, b) => (b.estTaxUsd < a.estTaxUsd ? b : a));
  const current = previews.find((p) => p.method === currentMethod) ?? cheapest;
  const savings = current.estTaxUsd - cheapest.estTaxUsd;
  const harvestsLoss = current.totalGainUsd < 0;

  let note: string;
  if (harvestsLoss) {
    note = `This sale realizes a ${fmtUsd(current.totalGainUsd)} loss under ${currentMethod.toUpperCase()} — a tax-loss harvest that can offset other gains.`;
  } else if (savings > 0.005 * Math.max(1, proceedsUsd)) {
    note = `Switching this sale's method to ${cheapest.method.toUpperCase()} would save an estimated ${fmtUsd(savings)} in tax vs ${currentMethod.toUpperCase()}.`;
  } else {
    note = `${currentMethod.toUpperCase()} is already (near-)optimal for this sale — estimated tax ${fmtUsd(current.estTaxUsd)}.`;
  }

  return {
    previews,
    cheapest: cheapest.method,
    savingsVsCurrentUsd: savings,
    currentMethod,
    harvestsLoss,
    note,
  };
}
