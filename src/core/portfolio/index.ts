/**
 * Portfolio math — the kokintrader v1 lot-accurate engines. Pure (CLAUDE.md §2):
 * functions of the {@link TaxLot} ledger + a price lookup, so the UI never
 * recomputes money and it's all trivially testable. (The old aggregate
 * `computePortfolio` book was retired once the app moved to the lot ledger.)
 */

export { disposeLots } from './costbasis';
export type { DisposalResult } from './costbasis';
export { holdingsFromLots } from './holdings';
export { computeAllocation } from './allocation';
export { computeRebalancePlan } from './rebalance';
export { summarizeDisposals } from './tax';
export type { TaxSummary } from './tax';
