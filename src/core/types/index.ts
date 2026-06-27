/**
 * The core data model — THE single source of truth (CLAUDE.md §2, §5).
 *
 * kokintrader v1: a long-term, Coinbase-centric portfolio & allocation tool.
 * Everything the app shows is a field on one of these types; the engines
 * read/write these same structures. See src/core/types/portfolio.ts.
 */
export type {
  AssetRef,
  CostBasisMethod,
  AcquisitionSource,
  TaxLot,
  Disposal,
  Holding,
  AllocationSlice,
  Allocation,
  AllocationPolicy,
  RebalancePlan,
  RebalanceTrade,
  Candle,
  PriceSource,
  AccountSource,
  AssetCatalog,
  ExecutionIntent,
  Executor,
} from './portfolio';
