/**
 * Portfolio math — the kokincrypto v1 lot-accurate engines. Pure (CLAUDE.md §2):
 * functions of the {@link TaxLot} ledger + a price lookup, so the UI never
 * recomputes money and it's all trivially testable. (The old aggregate
 * `computePortfolio` book was retired once the app moved to the lot ledger.)
 */

export { disposeLots, lotFromReversedDisposal } from './costbasis';
export type { DisposalResult } from './costbasis';
export { holdingsFromLots } from './holdings';
export { computeAllocation } from './allocation';
export { computeRebalancePlan } from './rebalance';
export { summarizeDisposals, disposalsToCsv, disposalYears } from './tax';
export type { TaxSummary } from './tax';
export { harvestOpportunities } from './harvest';
export type { HarvestOpportunity, HarvestSummary } from './harvest';
export { summarizePerformance, dayKey } from './performance';
export type { PortfolioSnapshot, PerformanceSummary } from './performance';
export { riskBudgetWeights } from './risk-budget';
export type { RiskBudgetMethod } from './risk-budget';
export { planContribution, PERIODS_PER_YEAR } from './contribution';
export type {
  ContributionCadence,
  ContributionPlan,
  ContributionPlanInput,
  ContributionProjection,
  PlannedBuy,
} from './contribution';
export { previewSaleTax, compareSaleTax, DEFAULT_TAX_RATES } from './tax-aware';
export type { SaleTaxPreview, SaleTaxComparison, TaxRateAssumption } from './tax-aware';
export { isStablecoin, STABLECOIN_SYMBOLS } from './stablecoin';
export { parsePortfolioCsv, buildCsvImportPlan } from './import-csv';
export type { CsvTradeAction, CsvTradeRow, CsvImportSkip, CsvImportParseResult, CsvImportPlan } from './import-csv';
