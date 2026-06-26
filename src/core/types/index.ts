/**
 * The core data model — THE single source of truth (CLAUDE.md §2, §5).
 *
 * Everything the app shows the user is a field on one of these types, and the
 * engine reads/writes these same structures. If the UI needs to display
 * something, it becomes a field here first — there is no display-only data.
 */
export type { TokenSnapshot, TokenSource, TokenProgram } from './token';
export type { RiskTier, CheckStatus, Severity, RiskCheck, RiskReport } from './risk';
export type { DeployerProfile } from './deployer';
export type { SentimentScore } from './sentiment';
export type { SignalType, Signal } from './signal';
export type { TradeMode, TradeSide, TradeStatus, Trade, OrderRequest, Relay, SubmissionPlan } from './trade';
export type { ExitTrigger, ExitRung, ExitPlan } from './exit';
export type { FillModel, SimMode, SimPosition, EquityPoint, SimAccount } from './simulation';
export type { WalletCategory, TrackedWallet, WalletTradeSide, WalletHit } from './wallet';

// kokintrader — v1 portfolio model (the pivot; supersedes the memecoin types above
// as those modules retire). See src/core/types/portfolio.ts.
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
