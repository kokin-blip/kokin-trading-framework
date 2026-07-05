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
  volTargetTargets,
  volTargetExposure,
  realizedPortfolioVolPct,
  DEFAULT_VOL_TARGET_CONFIG,
  type VolTargetConfig,
  type VolTargetResult,
} from './vol-target';
export {
  annotateCandidateBuyIntent,
  buildBuyCandidateOverlay,
  scoreBuyCandidate,
  DEFAULT_BUY_CANDIDATE_CONFIG,
  type BuyCandidateConfig,
  type BuyCandidateMarket,
  type BuyCandidateOverlay,
  type BuyCandidateScore,
} from './buy-candidates';
export {
  buyCandidateConfigForPortfolioSizing,
  guardrailsForPortfolioSizing,
  resolvePortfolioSizingPolicy,
  type PortfolioSizingInput,
  type PortfolioSizingPolicy,
  type PortfolioSizeTier,
} from './portfolio-sizing';
export {
  simulateRebalance,
  type PaperTrade,
  type PaperPosition,
  type PaperResult,
} from './paper-account';
export {
  estimateTradeCost,
  estimatePlanCosts,
  estimateTurnoverCostUsd,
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
  type SignificanceReport,
  type SignificanceVerdict,
} from './strategy-backtest';
export {
  walkForwardSelection,
  type WalkForwardResult,
  type WalkForwardFold,
  type WalkForwardVerdict,
} from './walk-forward';
export {
  pickAutoStrategy,
  MIN_PICK_DAYS,
  type ConcreteAutoStrategy,
  type StrategyPick,
  type StrategyPickBasis,
} from './strategy-pick';
export {
  rotationTargets,
  backtestRotation,
  DEFAULT_ROTATION_CONFIG,
  type RotationConfig,
  type RotationPick,
  type RotationTargetsResult,
  type RotationBacktestOptions,
  type RotationBacktestResult,
  type RotationTrackMetrics,
} from './rotation';
export {
  realityCheckNotices,
  smallPortfolioFloorUsd,
  type RealityNotice,
  type RealityNoticeKind,
  type RealityNoticeSeverity,
  type RealityCheckInput,
} from './reality-check';
export {
  runMetaLabelStudy,
  type MetaLabelResult,
  type MetaLabelVerdict,
  type FeatureWeight,
} from './ml-meta-label';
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
  rotateIntoCandidate,
  type PaperWalletPosition,
  type ValuedPaperPosition,
  type PaperWalletValue,
  type PaperBacktest,
  type PaperBacktestPoint,
  type PaperBacktestOpts,
  type CandidateRotation,
} from './paper-wallet';
export {
  ALGORITHM_ACTION_NOTICES,
  ACTION_REASON_TEXT,
  actionNotice,
  reasonCodeForSkippedTrade,
  reasonCodeForTrade,
  reasonLabel,
  type AlgorithmAction,
} from './action-notices';
export {
  evidenceFromBacktest,
  evidenceGateChecklist,
  EVIDENCE_MIN_SAMPLE_DAYS,
  type EvidenceSnapshot,
  type EvidenceGateItem,
  type EvidenceGateStatus,
} from './evidence';
export {
  mulberry32,
  jointDailyReturns,
  stationaryBootstrapIndices,
  syntheticMarket,
  bootstrapExcessPValue,
  type BootstrapPValueResult,
} from './monte-carlo';
