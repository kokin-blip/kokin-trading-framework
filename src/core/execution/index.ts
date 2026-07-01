export {
  canExecute,
  planAutoRebalance,
  applyAutoTradeGuardrails,
  DEFAULT_AUTO_TRADE_GUARDRAILS,
  type AutoTradeMode,
  type AutoTradeGuardrails,
  type GuardedAutoRebalance,
  type SkippedAutoTrade,
} from './autotrade';
export {
  assetConviction,
  tiltTargets,
  resolveTiltConfig,
  DEFAULT_TILT_CONFIG,
  TILT_PRESETS,
  type TiltAction,
  type AssetSignal,
  type TiltDetail,
  type TiltResult,
  type TiltConfig,
} from './signal-tilt';
export {
  momentumStat,
  momentumTargets,
  DEFAULT_MOMENTUM_CONFIG,
  type MomentumConfig,
  type MomentumStat,
  type MomentumTargetResult,
} from './momentum';
export {
  simulateRebalance,
  type PaperTrade,
  type PaperPosition,
  type PaperResult,
} from './paper-account';
export {
  estimateTradeCost,
  estimatePlanCosts,
  DEFAULT_TRADE_COST_CONFIG,
  type CostableTrade,
  type TradeCostConfig,
  type TradeCostEstimate,
  type PlanCostEstimate,
} from './trade-costs';
export {
  backtestStrategies,
  type EquityPoint,
  type StrategyMetrics,
  type StrategyCostSummary,
  type TrackResult,
  type StrategyBacktestResult,
  type StrategyBacktestOptions,
  type SignalEvaluator,
} from './strategy-backtest';
export {
  evaluateMomentumResearch,
  type MomentumResearchCandidate,
  type MomentumResearchOptions,
  type MomentumResearchResult,
  type ResearchWindowScore,
} from './research';
export {
  valuePositions,
  backtestPaperWallet,
  type PaperWalletPosition,
  type ValuedPaperPosition,
  type PaperWalletValue,
  type PaperBacktest,
  type PaperBacktestPoint,
  type PaperBacktestOpts,
} from './paper-wallet';
