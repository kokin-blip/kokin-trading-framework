import type {
  MajorCoin,
  LongTermAction,
  LongTermBacktest,
  MarketRegime,
  CoinMeta,
  CoinKind,
  CoinSearchResult,
  FearGreed,
  TokenUnlock,
  Ohlc,
  MarketCoin,
  TrendingCoin,
  CoinYield,
  DcaResult,
} from '../core/market';
import type { WalletIcon } from '../core/wallets';
import type {
  AssetRef,
  TaxLot,
  Holding,
  Disposal,
  Allocation,
  AllocationSlice,
  AllocationPolicy,
  RebalancePlan,
  RebalanceTrade,
} from '../core/types';
import type {
  TaxSummary,
  PerformanceSummary,
  PortfolioSnapshot,
  HarvestSummary,
  HarvestOpportunity,
  ContributionCadence,
  ContributionPlan,
  ContributionProjection,
  PlannedBuy,
  SaleTaxComparison,
  SaleTaxPreview,
  TaxRateAssumption,
} from '../core/portfolio';
import type {
  AutoTradeMode,
  AlgorithmAction,
  PaperResult,
  PaperTrade,
  PaperPosition,
  PaperBacktest,
  PaperBacktestPoint,
  TiltDetail,
  StrategyBacktestResult,
  StrategyMetrics,
  SignificanceReport,
  SignificanceVerdict,
  WalkForwardResult,
  WalkForwardFold,
  WalkForwardVerdict,
  MetaLabelResult,
  MetaLabelVerdict,
  FeatureWeight,
  StrategyCostSummary,
  TrackResult,
  EquityPoint,
  TiltConfig,
  BuyCandidateScore,
  RealityNotice,
  RealityNoticeKind,
  RealityNoticeSeverity,
  EvidenceSnapshot,
  EvidenceGateItem,
  EvidenceGateStatus,
  VenueCostProfile,
  RiskControlProfile,
  RiskControlState,
  MarketQualitySnapshot,
  ExecutionPolicySimulation,
  NaturalMarketLossAudit,
  VolatilityForecastReport,
  StressScenarioResult,
  NetProfitabilityReport,
  StrategyReadinessStatus,
  TradeProfitabilityCheck,
  SimulationLabReport,
  SimulationCheckStatus,
  SimulationLabCostShock,
  SimulationLabAccountSize,
  SimulationLabScenario,
  BuildChannel,
  LearningDecisionSnapshot,
  LearningOutcome,
  LearningLesson,
  KokibotCrewReport,
  KokibotSubBotReport,
  KokibotWorkerProposal,
  KokibotWorkerRun,
  KokibotWorkerState,
  AdaptiveControllerDecision,
  ResearchSource,
  ResearchTag,
  ResearchStatus,
  ResearchVerdict,
  ResearchHypothesis,
  ResearchTestResult,
  ResearchInboxState,
  ResearchMatrixConfig,
  ResearchDatasetManifest,
  ResearchMatrixResult,
  AlignmentReport,
} from '../core/execution';
import type {
  WalletChain,
  TrackedWallet,
  WatchEntry,
  WatchEntryInput,
  WatchCategory,
  NewsItem,
  PolicyItem,
} from '../core/market';
import type { AdvisorTurn, TtsAudio } from '../core/advisor';
import type {
  SocialSignal,
  SocialJudgment,
  SocialConsensus,
  ConsensusVerdict,
} from '../core/social';
import type {
  Alert,
  AlertKind,
  AlertSeverity,
  AlertRulesConfig,
  PriceTarget,
} from '../core/alerts';

export type {
  MajorCoin,
  LongTermAction,
  LongTermBacktest,
  MarketRegime,
  CoinMeta,
  CoinKind,
  CoinSearchResult,
  FearGreed,
  TokenUnlock,
  Ohlc,
  MarketCoin,
  TrendingCoin,
  CoinYield,
  DcaResult,
  AssetRef,
  TaxLot,
  Holding,
  Disposal,
  Allocation,
  AllocationSlice,
  AllocationPolicy,
  RebalancePlan,
  RebalanceTrade,
  TaxSummary,
  PerformanceSummary,
  PortfolioSnapshot,
  HarvestSummary,
  HarvestOpportunity,
  AutoTradeMode,
  PaperResult,
  PaperTrade,
  PaperPosition,
  PaperBacktest,
  PaperBacktestPoint,
};

export type {
  TiltDetail,
  StrategyBacktestResult,
  StrategyMetrics,
  SignificanceReport,
  SignificanceVerdict,
  WalkForwardResult,
  WalkForwardFold,
  WalkForwardVerdict,
  MetaLabelResult,
  MetaLabelVerdict,
  FeatureWeight,
  StrategyCostSummary,
  TrackResult,
  EquityPoint,
  TiltConfig,
};
export type { AlgorithmAction };
export type { RealityNotice, RealityNoticeKind, RealityNoticeSeverity };
export type { ContributionCadence, ContributionPlan, ContributionProjection, PlannedBuy };
export type { EvidenceSnapshot, EvidenceGateItem, EvidenceGateStatus };
export type { SaleTaxComparison, SaleTaxPreview, TaxRateAssumption };
export type { NewsItem, PolicyItem };
export type {
  VenueCostProfile,
  RiskControlProfile,
  RiskControlState,
  MarketQualitySnapshot,
  ExecutionPolicySimulation,
  NaturalMarketLossAudit,
  VolatilityForecastReport,
  StressScenarioResult,
  NetProfitabilityReport,
  StrategyReadinessStatus,
  TradeProfitabilityCheck,
};
export type { SimulationLabReport };
export type {
  SimulationCheckStatus,
  SimulationLabCostShock,
  SimulationLabAccountSize,
  SimulationLabScenario,
};
export type { ResearchMatrixConfig, ResearchDatasetManifest, ResearchMatrixResult };
export type {
  BuildChannel,
  LearningDecisionSnapshot,
  LearningOutcome,
  LearningLesson,
  KokibotCrewReport,
  KokibotSubBotReport,
  KokibotWorkerProposal,
  KokibotWorkerRun,
  KokibotWorkerState,
  AdaptiveControllerDecision,
  ResearchSource,
  ResearchTag,
  ResearchStatus,
  ResearchVerdict,
  ResearchHypothesis,
  ResearchTestResult,
  ResearchInboxState,
};

/** Free news + official policy readout (never a trading signal). */
export interface NewsView {
  headlines: NewsItem[];
  policy: PolicyItem[];
  asOf: number;
}

/** One planned (dry-run) bot trade leg. */
export interface BotPlanLeg {
  symbol: string;
  side: 'buy' | 'sell';
  amountUsd: number;
  reason: string | null;
}

/** How the user intends to fund the managed budget on Coinbase. */
export type BudgetFundingSource = 'usdc_balance' | 'debit_card';

/** The explicitly-granted bot budget (paper today; the live sleeve's consent record). */
export interface ManagedBudget {
  amountUsd: number;
  fundingSource: BudgetFundingSource;
  grantedAt: number;
}

/** Live view of the paper bot: what it's running, planning, and has done. */
export interface BotView {
  state: AutoTradeState;
  /** True when mode=paper and the kill switch is off (the bot may act). */
  armed: boolean;
  /** Paper monitor (activity recording) enabled. */
  monitorEnabled: boolean;
  /** What book the dry-run plan below is against. */
  planSource: 'paper' | null;
  /** Resolved policy exposure: invested vs cash, percent. */
  exposure: { investedPct: number; cashPct: number } | null;
  /** Live value of held stablecoins in the planning book — real-world dry powder. */
  dryPowderUsd: number;
  /** The explicitly-granted budget, or null when never granted. */
  managedBudget: ManagedBudget | null;
  /**
   * Suggested grant: the paper profit the bot's most recent froth-trim (sell)
   * had locked in vs its baseline; falls back to current paper profit. Null
   * when there's no positive profit to point at.
   */
  recommendedBudgetUsd: number | null;
  /** Resolved policy targets (top slices), percent weights. */
  targets: { symbol: string; weightPct: number }[];
  /** Dry-run of the next action: intents after guardrails. Nothing is executed. */
  plan: {
    legs: BotPlanLeg[];
    skipped: { symbol: string; side: string; reason: string }[];
    warnings: string[];
    turnoverUsd: number;
    estCostUsd: number;
    blockedByProfitability: number;
    profitabilityChecks: TradeProfitabilityCheck[];
    riskState: RiskControlState;
    marketQuality: MarketQualitySnapshot;
    wouldTrade: boolean;
  } | null;
  realReadiness: NetProfitabilityReport | null;
  lastRunAt: number | null;
  /** When the bot may act next (armed + monitor on); null when idle. */
  nextRunAt: number | null;
  cooldownMs: number;
  /** Recent activity tail, newest first. */
  events: PaperActivityEvent[];
  /** Paper equity trail for the sparkline. */
  equity: PaperEquityPoint[];
  asOf: number;
}

/** Sale tax preview + the rate assumptions it used (Settings). */
export interface SaleTaxPreviewView {
  comparison: SaleTaxComparison | null;
  rates: TaxRateAssumption;
  asOf: number;
}

/** One recorded day of the DSR/verdict trail. */
export interface EvidenceHistoryPoint {
  dayMs: number;
  dsr: number | null;
  sigVerdict: string;
  wfVerdict: string;
}

/** The LIVE-gate evidence checklist + the recorded daily trail. */
export interface EvidenceTrackerView {
  snapshot: EvidenceSnapshot;
  gate: EvidenceGateStatus;
  history: EvidenceHistoryPoint[];
  paperActivity: {
    proposed: number;
    submitted: number;
    partial: number;
    filled: number;
    rejected: number;
    cancelled: number;
    unknown: number;
    twoSidedCycles: number;
    incidentCount: number;
    slippageUsd: number;
  };
  asOf: number;
}

/** The contribution plan + what the projections were based on. */
export interface ContributionPlanView {
  /** Null when the budget/targets can't produce a plan (e.g. no targets yet). */
  plan: ContributionPlan | null;
  /** Where the target mix came from. */
  basedOn: 'targets' | 'holdings' | 'none';
  asOf: number;
}

/** Named risk-appetite presets for the signal strategy. */
export type TiltPreset = 'cautious' | 'balanced' | 'bold';

/** A patch to the strategy config: an optional preset to start from + field overrides. */
export type StrategyConfigPatch = Partial<TiltConfig> & { preset?: TiltPreset };

/**
 * Which paper strategy the auto-trader runs. `passive` = rebalance to base targets;
 * `signal` = tilt by long-term reads; `momentum` = dual-momentum + vol-scaling
 * reweight; `voltarget` = scale total exposure to a target portfolio volatility
 * (+ trend gate), raising cash when hot / below trend; `trendvol` = momentum's
 * weights scaled by voltarget's exposure (the combined trend+vol strategy);
 * `auto` = the app picks among these from the user's own scoreboard (best
 * risk-adjusted growth on their mix; defense in all-bear windows).
 */
export type AutoStrategy = 'auto' | 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol';

/** A concrete runnable strategy — what `auto` resolves to. */
export type ResolvedAutoStrategy = Exclude<AutoStrategy, 'auto'>;

/**
 * Playback series — normalized wallet-value paths per $1 (start = 1.0) for
 * buy-&-hold, DCA, and the signal strategy over the same window. The renderer
 * animates a cursor along these and scales to the chosen invest amount live.
 */
export interface PlaybackData {
  /** Coin symbol or a mix label ("your targets"/"the majors"…). */
  label: string;
  basedOn: 'coin' | 'targets' | 'holdings' | 'majors';
  /** Number of daily points. */
  days: number;
  /** Approx timestamp of the first point. */
  startMs: number;
  dayMs: number;
  /** Buy-&-hold wallet value per $1 invested at day 0 (hold[0] = 1). */
  hold: number[];
  /** Signal strategy wallet value per $1. */
  signal: number[];
  /** DCA wallet value per $1 total planned (money added over time). */
  dca: number[];
  /** Fraction of the total invest deployed by each day (DCA). */
  dcaDeployed: number[];
  dcaEveryDays: number;
}

/** The strategy backtest (hold vs passive vs signal vs momentum) + what mix it was based on. */
export interface StrategyBacktestView extends StrategyBacktestResult {
  /** Where the base mix came from: the user's saved targets, their holdings, or the majors. */
  basedOn: 'targets' | 'holdings' | 'majors';
  /** The base weights used (assetId → weight), for display. */
  baseMix: { assetId: string; weight: number }[];
  /** APR (%) credited to defensive cash in this run (Settings; 0 = none). */
  cashAprPct: number;
  /** Net-after-cost paper readiness reports. Status can improve only from forward paper evidence. */
  realism: {
    costProfile: VenueCostProfile;
    forwardPaperDays: number;
    forwardPaperDecisions: number;
    forwardPaperFills: number;
    reports: Record<
      'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol',
      NetProfitabilityReport
    >;
    bestActive: NetProfitabilityReport | null;
  };
  reproducibility: {
    datasetHash: string;
    alignment: AlignmentReport;
    strategyVersion: 'strategy-backtest-v2';
    costModelVersion: string;
    randomSeed: null;
    datasetCutoff: string | null;
  };
  asOf: number;
}

/** Simulation-only stress lab. This never counts as forward real-readiness. */
export interface SimulationLabView extends SimulationLabReport {
  labAvailable: boolean;
  /** Where the base mix came from: the user's saved targets, their holdings, or the majors. */
  basedOn: 'targets' | 'holdings' | 'majors';
  /** The base weights used (assetId -> weight), for display. */
  baseMix: { assetId: string; weight: number }[];
}

export interface ResearchInboxView extends ResearchInboxState {
  labAvailable: boolean;
  manualOnly: boolean;
  asOf: number;
}

export interface ResearchHypothesisInput {
  source: ResearchSource;
  note: string;
  link?: string | null;
}

/** Honest situation-aware disclaimers (small portfolio, unproven edge, …). */
export interface RealityCheckView {
  notices: RealityNotice[];
  asOf: number;
}

/** The supervised meta-label study (purged-CV logistic) + what mix it ran on. */
export interface MetaLabelStudyView extends MetaLabelResult {
  basedOn: 'targets' | 'holdings' | 'majors';
  label: string;
  asOf: number;
}

/** The auto-trade activation state. `off` = tracking only (default). */
export interface SafetyStopView {
  active: boolean;
  kind: string;
  reason: string;
  triggeredAt: number;
  acknowledgedAt: number | null;
  acknowledgementReason: string | null;
}

export interface SafetyStopAcknowledgementInput {
  reason: string;
}

export interface AutoTradeState {
  mode: AutoTradeMode;
  /** When true, all automation is halted (the kill switch). */
  killed: boolean;
  /** The chosen paper strategy — may be `auto` (the app picks). */
  strategy: AutoStrategy;
  /** What `auto` is currently running (equals `strategy` when not auto); null while warming. */
  resolvedStrategy: ResolvedAutoStrategy | null;
  /** Plain-English "why this pick" when strategy is `auto`; null otherwise/warming. */
  pickReason: string | null;
  /** Durable stop details. Active stops require an audited acknowledgement. */
  safetyStop: SafetyStopView | null;
}

/** One strategy's simulated rebalance + how much it would move. */
export interface StrategyTrack {
  result: PaperResult;
}

/** Side-by-side compare of the passive / signal / momentum paper strategies (right now). */
export interface StrategyComparison {
  passive: PaperResult;
  signal: PaperResult;
  /** Dual-momentum + vol-scaling reweight of the base targets. */
  momentum: PaperResult;
  /** Volatility-targeting exposure overlay on the base targets. */
  voltarget: PaperResult;
  /** Combined: momentum weights scaled by the vol-target exposure. */
  trendvol: PaperResult;
  /** Per-asset tilt the signal strategy applied (action, conviction, base→tilted weight). */
  tilt: TiltDetail[];
  /** Cash the signal tilt would raise (0–1), if defensive. */
  cashWeight: number;
  /** True when long-term signals were available to tilt with. */
  haveSignals: boolean;
  /** True when warm daily closes were available for every target (momentum had data). */
  haveMomentum: boolean;
  /** True when warm closes were available for the vol-target overlay. */
  haveVolTarget: boolean;
  /** True when both momentum + vol-target inputs were warm (trendvol had data). */
  haveTrendVol: boolean;
  asOf: number;
}

/** One pretend-wallet holding, valued live. */
export interface PaperWalletPositionView {
  asset: AssetRef;
  quantity: number;
  priceUsd: number | null;
  valueUsd: number | null;
}

/** The pretend wallet, valued at live prices. */
export interface PaperWalletView {
  positions: PaperWalletPositionView[];
  /** Simulated quote-currency cash after modeled fills and costs. */
  cashUsd: number;
  totalUsd: number;
  /** Positions we couldn't price. */
  unpriced: number;
  asOf: number;
}

/** Paper-wallet monitor state for live simulated notifications. */
export interface PaperMonitorView {
  enabled: boolean;
  baselineUsd: number | null;
  baselineAt: number | null;
  source: 'manual' | 'budget' | 'allocator';
  currentValueUsd: number;
  returnPct: number | null;
  holdValueUsd: number | null;
  holdReturnPct: number | null;
  algoVsHoldPct: number | null;
  /** Profit attribution ($): total = market (natural, buy-and-hold) + algo (alpha). */
  totalPnlUsd: number | null;
  /** What just holding the starting bag would have made — natural market movement. */
  marketPnlUsd: number | null;
  /** What the algorithm's trades added or subtracted vs holding — alpha. */
  algoPnlUsd: number | null;
  asOf: number;
}

export interface PaperTradeJournalEntry {
  id: string;
  at: number;
  strategy: AutoStrategy;
  assetId: string;
  symbol: string;
  side: 'buy' | 'sell';
  action: AlgorithmAction;
  reasonCode: string;
  amountUsd: number;
  quantity: number;
  reason: string | null;
  explanation: string;
  notice: string;
  estimatedCostUsd: number;
  riskCheckResult: string | null;
  realTrade: false;
  note: string;
}

export interface PaperEquityPoint {
  at: number;
  totalUsd: number;
  baselineUsd: number | null;
  returnPct: number | null;
  holdValueUsd: number | null;
  holdReturnPct: number | null;
}

export interface PaperActivityEvent {
  id: string;
  at: number;
  kind: 'paper_trade' | 'paper_guardrail' | 'paper_profit' | 'paper_run';
  title: string;
  body: string;
  action?: AlgorithmAction;
  reasonCode?: string;
  explanation?: string;
  assetId?: string;
  symbol?: string;
  strategy?: AutoStrategy;
  riskCheckResult?: string | null;
  notice?: string;
  realTrade: false;
}

export interface PaperActivityView {
  trades: PaperTradeJournalEntry[];
  equity: PaperEquityPoint[];
  events: PaperActivityEvent[];
  summary: {
    baselineUsd: number | null;
    currentValueUsd: number;
    returnPct: number | null;
    holdValueUsd: number | null;
    holdReturnPct: number | null;
    algoVsHoldPct: number | null;
    maxDrawdownPct: number | null;
    tradeCount: number;
    estimatedCostUsd: number;
    lastEventAt: number | null;
  };
  asOf: number;
}

/** Add/update a pretend-wallet position; `quantity <= 0` removes it. */
export interface PaperPositionInput {
  asset: AssetRef;
  quantity: number;
}

export type PaperBudgetSeedSource = 'tracked';

/** Seed the pretend wallet by spreading a fake USD budget evenly across coins. */
export interface PaperBudgetSeedInput {
  budgetUsd: number;
  /** `tracked` = coins selected in the app. */
  source?: PaperBudgetSeedSource;
}

/** Result of spreading a paper budget into equal-dollar coin positions. */
export interface PaperBudgetSeedResult {
  wallet: PaperWalletView;
  budgetUsd: number;
  perCoinUsd: number;
  source: PaperBudgetSeedSource;
  usedSymbols: string[];
  skippedSymbols: string[];
}

/** Add new pretend capital to the paper wallet using saved target weights. */
export interface PaperAutoAllocateInput {
  amountUsd: number;
}

export type PaperAutoAllocateSource = 'targets' | 'tracked';

/** Result of adding a paper-only auto allocation without touching bot budget. */
export interface PaperAutoAllocateResult {
  wallet: PaperWalletView;
  amountUsd: number;
  investedUsd: number;
  source: PaperAutoAllocateSource;
  usedSymbols: string[];
  skippedSymbols: string[];
  activeRunAdjusted: boolean;
}

export type { BuyCandidateScore };

/** Algorithm-ranked buy candidates + the paper-apply context. */
export interface RecommendationsView {
  /** Ranked candidates (BUY first, then near-misses), highest score first. */
  candidates: BuyCandidateScore[];
  /** Live value of the pretend wallet these would rotate into. */
  paperWalletUsd: number;
  /** Whether the paper wallet currently holds anything to fund a buy from. */
  paperFunded: boolean;
  /** Fraction of the wallet a single apply rotates into a candidate. */
  sleevePct: number;
  /** Whether qualifying candidates are auto-applied to paper on the tick. */
  autoApply: boolean;
  asOf: number;
}

/** Apply a recommendation to the pretend wallet (rotates a sleeve, no real order). */
export interface ApplyRecommendationInput {
  asset: AssetRef;
  priceUsd: number;
}

/** Result of applying a recommendation to paper. */
export interface ApplyRecommendationResult {
  wallet: PaperWalletView;
  /** True when a sleeve was actually rotated in. */
  applied: boolean;
  /** Why it couldn't apply (empty wallet, bad price), when `applied` is false. */
  reason?: string;
}

/** Parameters for a pretend-wallet backtest run. */
export interface PaperBacktestInput {
  /** Lookback window in days (the run uses the overlapping history available). */
  days: number;
  /** Rebalance cadence in days (e.g. 7 = weekly). */
  rebalanceEveryDays: number;
  /** Use the saved Allocation targets as the algo's mix; otherwise constant-mix. */
  useAllocationTargets?: boolean;
}

export type {
  WalletChain,
  TrackedWallet,
  WatchEntry,
  WatchEntryInput,
  WatchCategory,
  AdvisorTurn,
  TtsAudio,
};
export type { SocialSignal, SocialJudgment, SocialConsensus, ConsensusVerdict };
export type { Alert, AlertKind, AlertSeverity, AlertRulesConfig, PriceTarget };

/** The social "intuition" layer view: per-coin consensus + which sources are connected. */
export interface SocialView {
  /** Per-coin social consensus (majors + held), best/most-actionable first. */
  consensus: SocialConsensus[];
  /** Whether the Gemini (qualitative) read is available. */
  geminiConnected: boolean;
  /** Whether the primary quantitative source is available (CoinGecko is free + keyless). */
  primaryConnected: boolean;
  /** Which provider backs the primary read. */
  primarySource: 'coingecko' | null;
  asOf: number;
}

/** Input for creating a price target — the app fills id/createdAt/enabled/triggeredAt. */
export interface PriceTargetInput {
  asset: AssetRef;
  direction: 'above' | 'below';
  price: number;
  note: string | null;
}

/** The alerts surface: recent alerts (newest-first), unread count, and the rules. */
export interface AlertsView {
  alerts: Alert[];
  unread: number;
  config: AlertRulesConfig;
  /** User-set per-coin price targets (armed + already-triggered). */
  priceTargets: PriceTarget[];
  /** Whether the OS supports native notifications (informational). */
  notificationsSupported: boolean;
}

/** A watched public wallet, valued at live prices. */
export interface WatchEntryView extends WatchEntry {
  /** Native-asset balance (BTC/ETH/SOL), or null when unreadable. */
  balance: number | null;
  /** Native-asset spot, or null. */
  priceUsd: number | null;
  /** balance × priceUsd, or null. */
  valueUsd: number | null;
}

/** The watchlist, valued live. */
export interface WatchlistView {
  entries: WatchEntryView[];
  asOf: number;
}

/** Input for AI text-to-speech: the text + an optional prebuilt voice name. */
export interface SynthSpeechInput {
  text: string;
  voice?: string;
}

/** Advisor state: whether an AI key is connected, the model, and onboarding flag. */
export interface AdvisorStatus {
  aiConnected: boolean;
  model: string;
  seenWelcome: boolean;
}

/** A question for the advisor plus the prior chat turns (not incl. the question). */
export interface AdvisorAskInput {
  question: string;
  history: AdvisorTurn[];
  /** Optional user name to personalize AI answers (never persisted server-side). */
  userName?: string;
  /** Preferred answer language; the advisor may still follow the user's current message. */
  language?: 'en' | 'es';
}

/** Fields to add a read-only on-chain wallet to track. */
export interface WalletAddInput {
  chain: WalletChain;
  address: string;
  label?: string;
}

/** Result of syncing tracked wallets: imported lot count + per-wallet errors. */
export interface WalletSyncResult {
  imported: number;
  errors: string[];
  portfolio: PortfolioView;
}

/** The tax view: the disposals ledger + realized-P&L summary. */
export interface TaxView {
  disposals: Disposal[];
  summary: TaxSummary;
}

/** Tax-loss harvesting view: losing positions you could realize to offset gains. */
export interface HarvestView extends HarvestSummary {
  asOf: number;
}

/** Result of a disposals CSV export. */
export interface ExportResult {
  ok: boolean;
  /** Rows written (excluding header). */
  count: number;
  /** Where it was saved, when ok. */
  path?: string;
  /** Why it failed / was cancelled. */
  error?: string;
}

/** App + local data facts for the family setup/safety surface. */
export interface AppInfoView {
  version: string;
  revision: string;
  builtAt: string;
  productName: string;
  buildChannel: BuildChannel;
  experimental: boolean;
  databasePath: string;
  userDataPath: string;
  packaged: boolean;
  platform: NodeJS.Platform;
  arch: NodeJS.Architecture;
  launchAtLogin: boolean;
  latestReleaseUrl: string;
  installHelpUrl: string;
  /** LIVE trading is intentionally unavailable in this build. */
  liveTradingEnabled: false;
  /** False when running with an explicit KOKINCRYPTO_DB_PATH override (dev/test bypass) —
   * the renderer should hide the wallet switcher entirely in that mode. */
  walletsEnabled: boolean;
  /** True only on the launch that first registered pre-existing data as "Main Wallet" —
   * shows a one-time explanatory banner. Naturally false on every later launch. */
  justMigratedToMainWallet: boolean;
}

/** One named wallet profile as shown to the renderer (metadata only, no ledger data). */
export interface WalletProfileView {
  id: string;
  name: string;
  color: string;
  icon: WalletIcon;
  isActive: boolean;
  createdAt: number;
  lastOpenedAt: number;
  order: number;
}

export interface WalletProfileCreateInput {
  name: string;
  color?: string;
  icon?: WalletIcon;
}

export interface WalletProfileUpdateInput {
  id: string;
  name?: string;
  color?: string;
  icon?: WalletIcon;
}

export interface WalletProfileDuplicateInput {
  id: string;
  name: string;
  /** Off by default. Coinbase credentials are never copied between wallet identities. */
  copyCredentials?: boolean;
}

/** Data-count preview shown before a destructive wallet delete. */
export interface WalletProfileDeletePreview {
  id: string;
  name: string;
  openLots: number;
  disposals: number;
  paperPositions: number;
  paperTrades: number;
  hasCoinbaseCredentials: boolean;
  hasGeminiCredentials: boolean;
  /** True when this is the only remaining wallet — deletion is blocked in that case. */
  isLastWallet: boolean;
}

/** A lightweight, read-only per-wallet summary for the side-by-side Compare view. */
export interface WalletCompareSummary {
  id: string;
  name: string;
  color: string;
  icon: WalletIcon;
  totalValueUsd: number;
  totalUnrealizedPnlUsd: number;
  openLots: number;
  disposals: number;
  paperWalletValueUsd: number;
  unpriced: number;
}

export type WalletDataFreshnessState = 'fresh' | 'stale' | 'never' | 'error';

export interface WalletDataFreshness {
  state: WalletDataFreshnessState;
  asOf: number | null;
  ageMs: number | null;
}

export interface WalletDashboardSummary {
  id: string;
  name: string;
  color: string;
  icon: WalletIcon;
  isActive: boolean;
  trackedValueUsd: number;
  unrealizedPnlUsd: number;
  /** Total simulated value, including unallocated paper cash. */
  paperValueUsd: number;
  paperCashUsd: number;
  coinbase: CoinbaseStatus;
  lastSyncAt: number | null;
  freshness: WalletDataFreshness;
  unpriced: number;
  bot: {
    mode: AutoTradeMode;
    killed: boolean;
    armed: boolean;
    monitorEnabled: boolean;
  };
  riskState: RiskControlState['stage'];
  safetyStop: SafetyStopView | null;
  warnings: string[];
  error: string | null;
}

export interface MultiWalletDashboardView {
  trackedTotalUsd: number;
  paperTotalUsd: number;
  wallets: WalletDashboardSummary[];
  asOf: number;
}

export interface WalletRefreshResult {
  walletId: string;
  walletName: string;
  status: 'refreshed' | 'skipped' | 'failed';
  imported: number;
  error: string | null;
  errorCode: CoinbaseAuthErrorCode | null;
}

export interface MultiWalletRefreshResult {
  results: WalletRefreshResult[];
  dashboard: MultiWalletDashboardView;
}

export type ResearchJobStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

export interface ResearchJobProgress {
  completed: number;
  total: number;
  percent: number;
  phase: 'queued' | 'preparing' | 'backtesting' | 'finalizing' | 'done';
  message: string;
}

export interface ResearchJobRequest {
  config: ResearchMatrixConfig;
  label?: string;
  /** Lab-only opt-in; permits the pool to use every core except one. */
  stressMode?: boolean;
}

export interface ResearchStressConfig {
  seed: number;
  repetitions: number;
  walletCounts: Array<1 | 3 | 10>;
  monitorTickSeconds: Array<15 | 30 | 60 | 180>;
  decisionCadenceDays: Array<1 | 3 | 7 | 14 | 30>;
  strategies: AutoStrategy[];
  historyDays: number;
  providerDelayMs: number;
  simulateDatabaseContention: boolean;
  simulateWorkerCrash: boolean;
}

export interface ResearchStressResult {
  cases: number;
  completedCases: number;
  deterministicHash: string;
  peakWallets: number;
  simulatedTicks: number;
  simulatedWorkerCrashes: number;
  cancelled: boolean;
  evidenceOnly: true;
}

export interface ResearchJobView {
  id: string;
  kind: 'matrix' | 'stress';
  status: ResearchJobStatus;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  request: ResearchJobRequest | null;
  stressConfig: ResearchStressConfig | null;
  progress: ResearchJobProgress;
  result: ResearchMatrixResult | ResearchStressResult | null;
  error: string | null;
}

export interface WalletRuntimeContext {
  profileId: string;
  profileName: string;
  mode: AutoTradeMode;
  killed: boolean;
  monitorEnabled: boolean;
  paperPositionCount: number;
  /** Opaque wallet scope only; never a credential or Coinbase identifier. */
  walletScope: string;
}

export interface WalletScheduleLease {
  profileId: string;
  nextRunAt: number;
  lastRunAt: number | null;
  state: 'idle' | 'running' | 'stopped' | 'error';
  leased: boolean;
  error: string | null;
}

export interface WalletRunAudit {
  id: string;
  profileId: string;
  runId: string;
  at: number;
  kind: string;
  status: string;
  detail: Record<string, string | number | boolean | null>;
}

export interface WalletAutomationStatus {
  wallet: WalletRuntimeContext;
  schedule: WalletScheduleLease;
  riskState: RiskControlState['stage'];
  hardStopped: boolean;
  lastAudit: WalletRunAudit | null;
}

/** Result for local backup/restore actions. */
export interface DataOperationResult {
  ok: boolean;
  /** File/folder path involved in the operation, when available. */
  path?: string;
  /** Human-readable reason when cancelled or failed. */
  error?: string;
}

export interface CsvImportWarning {
  rowNumber: number;
  reason: string;
}

export interface CsvImportResult {
  ok: boolean;
  importedLots: number;
  importedDisposals: number;
  skipped: CsvImportWarning[];
  path?: string;
  error?: string;
}

/** Fields the user supplies to record a sale (a disposal against open lots). */
export interface RecordSaleInput {
  assetId: string;
  quantity: number;
  /** Total proceeds in USD, net of fees. */
  proceedsUsd: number;
  /** Unix ms; defaults to now if omitted. */
  disposedAt?: number;
}

/** Result of recording a sale: fresh views + any uncovered quantity. */
export interface RecordSaleResult {
  taxView: TaxView;
  portfolio: PortfolioView;
  /** Units that couldn't be covered (sold more than held); 0 when fully covered. */
  shortfall: number;
}

export type CoinbaseConnectionState = 'disconnected' | 'verified' | 'attention';
export type CoinbaseAuthErrorCode =
  | 'duplicate_coinbase_connection'
  | 'invalid_key_file'
  | 'invalid_key_name'
  | 'invalid_private_key'
  | 'unauthorized'
  | 'forbidden'
  | 'missing_view_permission'
  | 'excess_permissions'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'keychain'
  | 'http'
  | 'sync';
export type CoinbaseKeyAlgorithm = 'EdDSA' | 'ES256';
export type CoinbaseKeyFormat =
  | 'ed25519-raw-32'
  | 'ed25519-raw-64'
  | 'ed25519-pkcs8-pem'
  | 'ecdsa-sec1-pem'
  | 'ecdsa-pkcs8-pem';

/** Secret-safe facts that can be copied into a support report. */
export interface CoinbaseAuthDiagnostics {
  algorithm: CoinbaseKeyAlgorithm | null;
  keyFormat: CoinbaseKeyFormat | null;
  keyNameValid: boolean;
  clockOffsetMs: number | null;
  permissionHttpStatus: number | null;
  accountsHttpStatus: number | null;
  traceId: string | null;
  appVersion: string;
  appRevision: string;
  buildChannel: BuildChannel;
}

/** Marker-only Coinbase verification state; reading this never touches Keychain. */
export interface CoinbaseStatus {
  connected: boolean;
  state: CoinbaseConnectionState;
  verifiedAt: number | null;
  lastAuthError: CoinbaseAuthErrorCode | null;
}

/** The read-only Coinbase API key the user pastes to connect. */
export interface CoinbaseConnectInput {
  /** The CDP API key name/id. */
  key: string;
  /** The private key (PEM for ES256, base64 for Ed25519). */
  secret: string;
}

/** Result of a Coinbase sync: how many holdings imported + any error + fresh view. */
export interface CoinbaseSyncResult {
  imported: number;
  error: string | null;
  errorCode: CoinbaseAuthErrorCode | null;
  diagnostics: CoinbaseAuthDiagnostics | null;
  portfolio: PortfolioView;
}

/** Saving Coinbase credentials and immediately running the first import. */
export interface CoinbaseConnectResult extends CoinbaseSyncResult {
  status: CoinbaseStatus;
}

/** Result of disconnecting Coinbase: new status + the (coinbase-lots-removed) view. */
export interface CoinbaseDisconnectResult {
  status: CoinbaseStatus;
  portfolio: PortfolioView;
}

export interface CoinbaseImportDiscrepancyView {
  id: string;
  jobId: string;
  currency: string;
  kind: 'unexplained_balance' | 'unseen_outflow';
  quantity: string;
}

export interface CoinbaseImportCompletion {
  status: 'complete' | 'failed' | 'unknown';
  accountPageCount: number;
  accountRowCount: number;
  fillPageCount: number;
  fillRowCount: number;
  datasetHash: string | null;
}

export interface CoinbaseImportAttempt {
  id: string;
  profileId: string;
  status: 'staging' | 'needs_resolution' | 'promoted' | 'failed' | 'cancelled';
  startedAt: number;
  completedAt: number | null;
  completion: CoinbaseImportCompletion;
  failureReason: string | null;
}

export interface CoinbaseImportResolutionInput {
  jobId: string;
  action: 'accept_adjustment' | 'cancel';
}

export interface CoinbaseImportResolutionResult {
  ok: boolean;
  error: string | null;
  portfolio: PortfolioView;
}

/** Non-secret wallet scope required by main-process operations that may persist data. */
export interface WalletOperationContext {
  profileId: string;
}

/** Marker-only CoinGecko Pro connection metadata; reading it never touches Keychain. */
export interface CoinGeckoConnectionStatus {
  connected: boolean;
  plan: string | null;
  rateLimitPerMinute: number | null;
  monthlyCredits: number | null;
  remainingCredits: number | null;
  currentMonthlyCalls: number | null;
  maximumHistoryYears: number | null;
  checkedAt: number | null;
}

export interface CoinGeckoConnectResult {
  status: CoinGeckoConnectionStatus;
  error: string | null;
}

export interface CoinGeckoResearchSyncResult {
  status: CoinGeckoConnectionStatus;
  assetsSynced: string[];
  pointsImported: number;
  globalPointsImported: number;
  error: string | null;
}

export interface ResearchRunView {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  createdAt: number;
  completedAt: number | null;
  manifest: ResearchDatasetManifest;
  result: ResearchMatrixResult | null;
  error: string | null;
}

/** The allocation view + estimate-only rebalance plan + the saved policy. */
export interface AllocationView {
  allocation: Allocation;
  plan: RebalancePlan;
  policy: AllocationPolicy;
}

/** One target weight the user sets (weight is 0–1 of total value). */
export interface AllocationTargetInput {
  assetId: string;
  weight: number;
}

/**
 * Which allocation-suggestion algorithm to run. `market_cap`/`equal_weight` are the
 * simple mixes; `inverse_vol` and `hrp` are RISK-budgeting methods that weight by
 * volatility (and, for HRP, by correlation clusters) off free daily closes.
 */
export type AllocationMethod = 'market_cap' | 'equal_weight' | 'inverse_vol' | 'hrp';

/** An algorithm-suggested target mix over current holdings + the method actually used. */
export interface SuggestedTargets {
  targets: AllocationTargetInput[];
  /**
   * The method that produced these targets. May differ from the requested one when a
   * risk method lacks enough history and falls back (e.g. `hrp` → `market_cap`).
   */
  method: AllocationMethod;
  /** True when the requested risk method fell back for lack of overlapping history. */
  fellBack?: boolean;
}

/** The valued portfolio derived from the open tax-lot ledger. */
export interface PortfolioView {
  holdings: Holding[];
  totalValueUsd: number;
  totalCostUsd: number;
  totalUnrealizedPnlUsd: number;
  /** Total P&L as a percent of cost, or null when cost is zero. */
  totalUnrealizedPnlPct: number | null;
  /** Holdings the price lookup couldn't value. */
  unpriced: number;
  asOf: number;
}

/** One held asset on the dashboard's top-movers strip (24h move + live value). */
export interface DashboardMover {
  assetId: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  /** 24h percent change (Coinbase), or null when unavailable. */
  change24hPct: number | null;
  /** Live position value (quantity × price), or null when unpriced. */
  valueUsd: number | null;
}

/** Fields the user supplies when adding one lot (an acquisition of an asset). */
export interface AddLotInput {
  asset: AssetRef;
  quantity: number;
  costUsd: number;
  /** Unix ms; defaults to now if omitted. */
  acquiredAt?: number;
}

/** Chart timeframe buttons. */
export type CandleTimeframe = '1H' | '1D' | '1W' | '1M' | '1Y';

/** A coin's OHLC candle series + which free source produced it. */
export interface CandleSeries {
  candles: Ohlc[];
  source: 'coinbase' | 'coingecko' | 'none';
}

/** The coin-selection state for the picker: the full catalog + the chosen set. */
export interface CoinSelection {
  /** Every coin the user can pick from a list. */
  catalog: CoinMeta[];
  /** The coins currently tracked (ticker + long-term). */
  tracked: CoinMeta[];
}

/** A long-term majors read — strategy advice on one blue-chip. */
export interface LongTermSignal {
  id: string;
  symbol: string;
  name: string;
  /** accumulate / hold / trim / exit. */
  action: LongTermAction;
  /** Plain-English why. */
  rationale: string;
  /** Live price (USD), or null. */
  priceUsd: number | null;
  /** 24h percent change, or null. */
  change24hPct: number | null;
  /** Distance from the 200-day average, percent. */
  pctFromTrend: number | null;
  /** RSI(14), 0–100. */
  rsi: number | null;
  /** Above the 200-day average (bull regime). */
  bull: boolean;
  /** Recent daily closes for a sparkline (oldest-first). */
  spark: number[];
  /** Annualized realized volatility (%) over the recent window, or null. */
  volatilityPct: number | null;
  /** Volatility regime: calm vs volatile tape. */
  regime: MarketRegime;
  /** 1-year strategy backtest vs buy-and-hold, or null without enough history. */
  backtest: LongTermBacktest | null;
  /** Next vesting unlock (supply overhang), or null when none/not tracked. */
  unlock: TokenUnlock | null;
  /** Unix ms the signals were computed. */
  asOf: number;
}

/** A windowed backtest run for one coin. */
export interface LongTermSim {
  id: string;
  symbol: string;
  name: string;
  /** Lookback window measured, in days. */
  windowDays: number;
  /** The backtest over that window, or null without enough history. */
  backtest: LongTermBacktest | null;
  asOf: number;
}

/** User-editable settings, persisted in app_settings and seeded from config. */
export interface UserSettings {
  /** Display / accounting currency (USD in v1). */
  baseCurrency: string;
  /** Default cost-basis method for disposals. */
  costBasisMethod: 'fifo' | 'lifo' | 'hifo' | 'average';
  /** Default allocation drift band (pp) that flags a slice for rebalancing. */
  rebalanceBandPct: number;
  /** Use Coinbase as the primary price/candle/catalog source. */
  coinbasePrimary: boolean;
  /** Fall back to CoinGecko's free tier when Coinbase has no data. */
  coinGeckoFallback: boolean;
  /** Let Iznob lightly mirror profanity when the user swears first. Off = always clean. */
  iznobSwearing: boolean;
  /**
   * Assumed APR (%) earned by the DEFENSIVE CASH sleeve in strategy backtests —
   * e.g. ~4 if you'd park raised cash in USDC rewards. 0 (default) = cash earns
   * nothing, the conservative assumption.
   */
  cashYieldAprPct: number;
  /** Assumed marginal rate (%) on short-term gains for tax previews (default 24). */
  taxShortTermPct: number;
  /** Assumed rate (%) on long-term gains for tax previews (default 15). */
  taxLongTermPct: number;
  /** Conservative venue/cost assumptions used by backtests and the paper profitability gate. */
  venueCostProfile: VenueCostProfile;
}

// ---------------------------------------------------------------------------
// IPC channel constants — shared between main, preload, and renderer
// ---------------------------------------------------------------------------

export const IPC = {
  MARKET_PRICES: 'kokincrypto:market:prices',
  FEAR_GREED: 'kokincrypto:market:feargreed',
  COIN_CANDLES: 'kokincrypto:market:candles',
  MARKETS: 'kokincrypto:market:markets',
  TRENDING: 'kokincrypto:market:trending',
  YIELDS: 'kokincrypto:market:yields',
  DCA_PLAN: 'kokincrypto:market:dca',
  CATALOG_SEARCH: 'kokincrypto:catalog:search',
  PORTFOLIO_VIEW: 'kokincrypto:portfolio:view',
  LOT_ADD: 'kokincrypto:portfolio:lot:add',
  LOT_REMOVE: 'kokincrypto:portfolio:lot:remove',
  ASSET_LOTS: 'kokincrypto:portfolio:asset:lots',
  ASSET_REMOVE: 'kokincrypto:portfolio:asset:remove',
  DASHBOARD_MOVERS: 'kokincrypto:dashboard:movers',
  ALLOCATION_VIEW: 'kokincrypto:allocation:view',
  ALLOCATION_SAVE_TARGETS: 'kokincrypto:allocation:save-targets',
  ALLOCATION_SUGGEST: 'kokincrypto:allocation:suggest',
  TAX_VIEW: 'kokincrypto:tax:view',
  RECORD_SALE: 'kokincrypto:tax:record-sale',
  DELETE_DISPOSAL: 'kokincrypto:tax:delete-disposal',
  HARVEST_VIEW: 'kokincrypto:tax:harvest',
  TAX_EXPORT: 'kokincrypto:tax:export',
  COINBASE_STATUS: 'kokincrypto:coinbase:status',
  COINBASE_CONNECT: 'kokincrypto:coinbase:connect',
  COINBASE_CONNECT_JSON: 'kokincrypto:coinbase:connect-json',
  COINBASE_CONNECT_FILE: 'kokincrypto:coinbase:connect-file',
  COINBASE_SYNC: 'kokincrypto:coinbase:sync',
  COINBASE_IMPORT_DISCREPANCIES: 'kokincrypto:coinbase:import-discrepancies',
  COINBASE_IMPORT_RESOLVE: 'kokincrypto:coinbase:import-resolve',
  COINBASE_DISCONNECT: 'kokincrypto:coinbase:disconnect',
  COINGECKO_STATUS: 'kokincrypto:coingecko:status',
  COINGECKO_CONNECT: 'kokincrypto:coingecko:connect',
  COINGECKO_DISCONNECT: 'kokincrypto:coingecko:disconnect',
  COINGECKO_RESEARCH_SYNC: 'kokincrypto:coingecko:research-sync',
  RESEARCH_MATRIX_RUN: 'kokincrypto:research:matrix-run',
  RESEARCH_MATRIX_CANCEL: 'kokincrypto:research:matrix-cancel',
  RESEARCH_RUNS: 'kokincrypto:research:runs',
  RESEARCH_JOB_START: 'kokincrypto:research:job-start',
  RESEARCH_JOB_LIST: 'kokincrypto:research:job-list',
  RESEARCH_JOB_GET: 'kokincrypto:research:job-get',
  RESEARCH_JOB_CANCEL: 'kokincrypto:research:job-cancel',
  RESEARCH_STRESS_START: 'kokincrypto:research:stress-start',
  AUTOTRADE_GET: 'kokincrypto:autotrade:get',
  AUTOTRADE_SET_MODE: 'kokincrypto:autotrade:set-mode',
  AUTOTRADE_KILL: 'kokincrypto:autotrade:kill',
  AUTOTRADE_STOP_ACKNOWLEDGE: 'kokincrypto:autotrade:stop-acknowledge',
  AUTOTRADE_RUN: 'kokincrypto:autotrade:run',
  AUTOTRADE_SET_STRATEGY: 'kokincrypto:autotrade:set-strategy',
  STRATEGY_COMPARE: 'kokincrypto:autotrade:compare',
  STRATEGY_BACKTEST: 'kokincrypto:autotrade:backtest',
  SIMULATION_LAB: 'kokincrypto:autotrade:simulation-lab',
  KOKIBOT_CREW: 'kokincrypto:kokibot:crew',
  KOKIBOT_WORKERS_RUN: 'kokincrypto:kokibot:workers-run',
  KOKIBOT_PROPOSALS_APPLY: 'kokincrypto:kokibot:proposals-apply',
  KOKIBOT_AUTONOMY_SET: 'kokincrypto:kokibot:autonomy-set',
  KOKIBOT_WORKERS_SET: 'kokincrypto:kokibot:workers-set',
  KOKIBOT_CONTROLLER_AUTO_APPLY_SET: 'kokincrypto:kokibot:controller-auto-apply-set',
  RESEARCH_INBOX: 'kokincrypto:research:inbox',
  RESEARCH_ADD_HYPOTHESIS: 'kokincrypto:research:add-hypothesis',
  RESEARCH_VALIDATE_HYPOTHESIS: 'kokincrypto:research:validate-hypothesis',
  META_LABEL_STUDY: 'kokincrypto:autotrade:meta-label',
  REALITY_CHECK: 'kokincrypto:autotrade:reality-check',
  CONTRIBUTION_PLAN: 'kokincrypto:portfolio:contribution-plan',
  EVIDENCE_TRACKER: 'kokincrypto:autotrade:evidence',
  EVIDENCE_EXPORT: 'kokincrypto:autotrade:evidence-export',
  TAX_PREVIEW: 'kokincrypto:tax:preview',
  BOT_VIEW: 'kokincrypto:autotrade:bot-view',
  NEWS_VIEW: 'kokincrypto:news:view',
  BOT_SET_BUDGET: 'kokincrypto:autotrade:set-budget',
  STRATEGY_CONFIG_GET: 'kokincrypto:autotrade:config-get',
  STRATEGY_CONFIG_SET: 'kokincrypto:autotrade:config-set',
  PLAYBACK_DATA: 'kokincrypto:playback:data',
  PAPER_WALLET_GET: 'kokincrypto:paper:get',
  PAPER_WALLET_SET: 'kokincrypto:paper:set',
  PAPER_WALLET_CLEAR: 'kokincrypto:paper:clear',
  PAPER_WALLET_SEED_BUDGET: 'kokincrypto:paper:seed-budget',
  PAPER_WALLET_AUTO_ALLOCATE: 'kokincrypto:paper:auto-allocate',
  PAPER_MONITOR_GET: 'kokincrypto:paper:monitor:get',
  PAPER_MONITOR_SET: 'kokincrypto:paper:monitor:set',
  PAPER_RUN_START: 'kokincrypto:paper:run:start',
  PAPER_RUN_END: 'kokincrypto:paper:run:end',
  PAPER_ACTIVITY_GET: 'kokincrypto:paper:activity:get',
  PAPER_ACTIVITY_CLEAR: 'kokincrypto:paper:activity:clear',
  PAPER_WALLET_BACKTEST: 'kokincrypto:paper:backtest',
  RECOMMENDATIONS_GET: 'kokincrypto:recommendations:get',
  RECOMMENDATION_APPLY: 'kokincrypto:recommendations:apply',
  RECOMMEND_AUTO_APPLY_SET: 'kokincrypto:recommendations:auto-apply-set',
  WALLET_LIST: 'kokincrypto:wallet:list',
  WALLET_ADD: 'kokincrypto:wallet:add',
  WALLET_REMOVE: 'kokincrypto:wallet:remove',
  WALLET_SYNC: 'kokincrypto:wallet:sync',
  WATCHLIST_GET: 'kokincrypto:watch:get',
  WATCHLIST_ADD: 'kokincrypto:watch:add',
  WATCHLIST_REMOVE: 'kokincrypto:watch:remove',
  ADVISOR_STATUS: 'kokincrypto:advisor:status',
  ADVISOR_CONNECT: 'kokincrypto:advisor:connect',
  ADVISOR_DISCONNECT: 'kokincrypto:advisor:disconnect',
  ADVISOR_SET_MODEL: 'kokincrypto:advisor:set-model',
  ADVISOR_ASK: 'kokincrypto:advisor:ask',
  ADVISOR_MARK_WELCOME: 'kokincrypto:advisor:mark-welcome',
  ADVISOR_TTS: 'kokincrypto:advisor:tts',
  SOCIAL_GET: 'kokincrypto:social:get',
  SOCIAL_STATUS: 'kokincrypto:social:status',
  COINS_GET: 'kokincrypto:coins:get',
  COINS_SET: 'kokincrypto:coins:set',
  COINS_SEARCH: 'kokincrypto:coins:search',
  LONG_TERM: 'kokincrypto:longterm:signals',
  LONG_TERM_SIM: 'kokincrypto:longterm:sim',
  PERFORMANCE_VIEW: 'kokincrypto:performance:view',
  ALERTS_GET: 'kokincrypto:alerts:get',
  ALERTS_CONFIG_SET: 'kokincrypto:alerts:config-set',
  ALERTS_MARK_READ: 'kokincrypto:alerts:mark-read',
  ALERTS_CLEAR: 'kokincrypto:alerts:clear',
  ALERTS_TEST_NOTIFICATION: 'kokincrypto:alerts:test-notification',
  PRICE_TARGET_ADD: 'kokincrypto:alerts:price-target-add',
  PRICE_TARGET_REMOVE: 'kokincrypto:alerts:price-target-remove',
  PRICE_TARGET_SET_ENABLED: 'kokincrypto:alerts:price-target-set-enabled',
  APP_INFO: 'kokincrypto:app:info',
  DATA_BACKUP: 'kokincrypto:data:backup',
  DATA_RESTORE: 'kokincrypto:data:restore',
  DATA_REVEAL: 'kokincrypto:data:reveal',
  OPEN_EXTERNAL: 'kokincrypto:app:open-external',
  CSV_IMPORT: 'kokincrypto:data:csv-import',
  TAX_PACKET_EXPORT: 'kokincrypto:data:tax-packet-export',
  LAUNCH_AT_LOGIN_SET: 'kokincrypto:app:launch-at-login-set',
  SETTINGS_GET: 'kokincrypto:settings:get',
  SETTINGS_SET: 'kokincrypto:settings:set',
  PROFILE_LIST: 'kokincrypto:profile:list',
  PROFILE_GET_ACTIVE: 'kokincrypto:profile:get-active',
  PROFILE_CREATE: 'kokincrypto:profile:create',
  PROFILE_UPDATE: 'kokincrypto:profile:update',
  PROFILE_REORDER: 'kokincrypto:profile:reorder',
  PROFILE_SWITCH: 'kokincrypto:profile:switch',
  PROFILE_DUPLICATE: 'kokincrypto:profile:duplicate',
  PROFILE_DELETE_PREVIEW: 'kokincrypto:profile:delete-preview',
  PROFILE_DELETE: 'kokincrypto:profile:delete',
  PROFILE_COMPARE: 'kokincrypto:profile:compare',
  PROFILE_DASHBOARD: 'kokincrypto:profile:dashboard',
  PROFILE_REFRESH_ALL: 'kokincrypto:profile:refresh-all',
  PROFILE_AUTOMATION_STATUS: 'kokincrypto:profile:automation-status',
} as const;

/** Typed API exposed on `window.kokincrypto` via the preload contextBridge. */
export interface KokinCryptoAPI {
  /** Blue-chip market ticker (BTC/ETH/SOL/…). Empty when the source is unreachable. */
  getMarketPrices(): Promise<MajorCoin[]>;
  /** Crypto Fear & Greed Index (0–100 market-sentiment gauge). Null when unreachable. */
  getFearGreedIndex(): Promise<FearGreed | null>;
  /** OHLC candles for a coin at a timeframe (Coinbase, CoinGecko fallback). */
  getCoinCandles(coinId: string, timeframe: CandleTimeframe): Promise<CandleSeries>;
  /** Top coins by market cap (with 24h/7d moves) for the Markets tab. */
  getMarkets(): Promise<MarketCoin[]>;
  /** The current trending board. */
  getTrending(): Promise<TrendingCoin[]>;
  /** Search the Coinbase-vetted universe for an asset to add (returns AssetRefs). */
  searchCatalog(query: string): Promise<AssetRef[]>;
  /** The valued portfolio derived from the open lot ledger, priced live. */
  getPortfolioView(): Promise<PortfolioView>;
  /** Add one lot (an acquisition); returns the recomputed portfolio. */
  addLot(input: AddLotInput): Promise<PortfolioView>;
  /** The open lots for one asset (drill-down). */
  listAssetLots(assetId: string): Promise<TaxLot[]>;
  /** Remove one lot by id; returns the recomputed portfolio. */
  removeLot(lotId: string): Promise<PortfolioView>;
  /** Remove an entire position (all its lots); returns the recomputed portfolio. */
  removeAsset(assetId: string): Promise<PortfolioView>;
  /** Held assets with their 24h move + live value, for the dashboard movers strip. */
  getDashboardMovers(): Promise<DashboardMover[]>;
  /** Actual-vs-target allocation + an estimate-only rebalance plan + the saved policy. */
  getAllocationView(): Promise<AllocationView>;
  /** Replace the target weights; returns the recomputed allocation view. */
  saveAllocationTargets(targets: AllocationTargetInput[]): Promise<AllocationView>;
  /** An algorithm-suggested target mix over current holdings (cap-weighted). */
  getSuggestedTargets(method?: AllocationMethod): Promise<SuggestedTargets>;
  /** The disposals ledger + realized-P&L summary (YTD/all-time, short/long). */
  getTaxView(): Promise<TaxView>;
  /** Record a sale → disposals; returns fresh tax + portfolio views + shortfall. */
  recordSale(input: RecordSaleInput): Promise<RecordSaleResult>;
  /** Undo a manual disposal: removes it and restores the sold quantity to holdings. */
  deleteDisposal(id: string): Promise<RecordSaleResult>;
  /** Tax-loss harvesting opportunities: open positions at an unrealized loss, priced live. */
  getHarvestView(): Promise<HarvestView>;
  /** Export disposals to a CSV file (calendar `year`, or all when omitted) via a save dialog. */
  exportTaxCsv(year?: number): Promise<ExportResult>;
  /** Whether a read-only Coinbase API key is connected. */
  getCoinbaseStatus(): Promise<CoinbaseStatus>;
  /** Validate and store a read-only Coinbase API key, then run the first import. */
  connectCoinbase(input: CoinbaseConnectInput): Promise<CoinbaseConnectResult>;
  /** Parse pasted Coinbase key JSON, validate it, and run the first import. */
  connectCoinbaseFromJson(json: string): Promise<CoinbaseConnectResult>;
  /** Choose a downloaded Coinbase key JSON file and connect; null means cancelled. */
  connectCoinbaseFromKeyFile(): Promise<CoinbaseConnectResult | null>;
  /** Import current Coinbase holdings as lots (replaces prior coinbase lots). */
  syncCoinbase(): Promise<CoinbaseSyncResult>;
  /** Pending balance/fill mismatches from a staged, non-destructive import. */
  getCoinbaseImportDiscrepancies(): Promise<CoinbaseImportDiscrepancyView[]>;
  /** Explicitly accept staged adjustments or cancel without changing the portfolio. */
  resolveCoinbaseImport(
    input: CoinbaseImportResolutionInput,
  ): Promise<CoinbaseImportResolutionResult>;
  /** Remove the stored key + all coinbase-sourced lots; returns status + view. */
  disconnectCoinbase(): Promise<CoinbaseDisconnectResult>;
  /** Marker-only CoinGecko connection status; never opens Keychain. */
  getCoinGeckoStatus(): Promise<CoinGeckoConnectionStatus>;
  /** Validate and store an app-wide CoinGecko Pro API key. */
  connectCoinGecko(apiKey: string): Promise<CoinGeckoConnectResult>;
  /** Remove the CoinGecko key and connection marker; cached research data remains. */
  disconnectCoinGecko(): Promise<CoinGeckoConnectionStatus>;
  /** Incrementally cache CoinGecko research history for both cohorts. */
  syncCoinGeckoResearch(): Promise<CoinGeckoResearchSyncResult>;
  /** Run the evidence-only multi-cycle ablation matrix over cached data. */
  runResearchMatrix(config: ResearchMatrixConfig): Promise<ResearchMatrixResult>;
  /** Request cancellation of the active local research run. */
  cancelResearchMatrix(): Promise<boolean>;
  /** Retrieve recent reproducible research manifests and results. */
  getResearchRuns(): Promise<ResearchRunView[]>;
  /** Queue a durable evidence-only research matrix job. */
  startResearchJob(request: ResearchJobRequest): Promise<ResearchJobView>;
  /** List durable queued/running/completed research jobs. */
  listResearchJobs(): Promise<ResearchJobView[]>;
  /** Inspect one durable research job. */
  getResearchJob(id: string): Promise<ResearchJobView | null>;
  /** Cancel a queued or running research job. */
  cancelResearchJob(id: string): Promise<boolean>;
  /** Queue a synthetic-only multi-wallet stress job. */
  startResearchStress(config: ResearchStressConfig): Promise<ResearchJobView>;
  /** Current auto-trade activation state (mode + kill switch). */
  getAutoTrade(): Promise<AutoTradeState>;
  /** Set the auto-trade mode ('off' | 'paper'; 'live' is reserved → coerced off). */
  setAutoTradeMode(mode: AutoTradeMode): Promise<AutoTradeState>;
  /** Activate the kill switch. Passing false cannot clear a durable stop. */
  setKillSwitch(on: boolean): Promise<AutoTradeState>;
  /** Clear an active stop only after recording a user-supplied audit reason. */
  acknowledgeSafetyStop(input: SafetyStopAcknowledgementInput): Promise<AutoTradeState>;
  /** Run one paper auto-rebalance simulation; null when not armed/executable. */
  runAutoTrade(): Promise<PaperResult | null>;
  /** Set the paper strategy ('passive' | 'signal'); returns the new state. */
  setAutoStrategy(strategy: AutoStrategy): Promise<AutoTradeState>;
  /** Compare the passive vs signal-tilted paper strategies on the current portfolio. */
  getStrategyComparison(): Promise<StrategyComparison>;
  /** Backtest hold vs passive vs signal vs momentum over real daily history. */
  getStrategyBacktest(rebalanceEveryDays?: number): Promise<StrategyBacktestView>;
  /** Stress-test strategies in simulation only; does not advance real-readiness. */
  getSimulationLab(): Promise<SimulationLabView>;
  /** Lab-only adaptive sub-bot diagnostics and paper-only controller state. */
  getKokibotCrew(): Promise<KokibotCrewReport>;
  /** Force a Lab worker check and update queued proposals. */
  runKokibotWorkerChecks(): Promise<KokibotCrewReport>;
  /** Mark safe queued worker proposals as active for the paper controller. */
  applyKokibotSafeProposals(): Promise<KokibotCrewReport>;
  /** Toggle Lab paper adaptation. Stable builds coerce this off. */
  setKokibotAutonomy(enabled: boolean): Promise<KokibotCrewReport>;
  /** Toggle Lab autonomous worker proposals. Stable builds coerce this off. */
  setKokibotWorkersEnabled(enabled: boolean): Promise<KokibotCrewReport>;
  /** Toggle Lab Controller auto-application of high-confidence safe paper proposals. */
  setKokibotControllerAutoApply(enabled: boolean): Promise<KokibotCrewReport>;
  /** Lab-only research inbox for Reddit/friend hypotheses. */
  getResearchInbox(): Promise<ResearchInboxView>;
  /** Add a sanitized manual/screenshot/reddit-api research hypothesis. */
  addResearchHypothesis(input: ResearchHypothesisInput): Promise<ResearchInboxView>;
  /** Run the supported validation for a hypothesis; currently Vol Filter Validation. */
  validateResearchHypothesis(hypothesisId: string): Promise<ResearchInboxView>;
  getRealityCheck(): Promise<RealityCheckView>;
  getContributionPlan(
    budgetUsd: number,
    cadence: ContributionCadence,
  ): Promise<ContributionPlanView>;
  getEvidenceTracker(): Promise<EvidenceTrackerView>;
  /** Export the current evidence-gate report to Markdown. */
  exportEvidenceReport(): Promise<DataOperationResult>;
  getSaleTaxPreview(
    assetId: string,
    quantity: number,
    proceedsUsd: number,
  ): Promise<SaleTaxPreviewView>;
  getBotView(): Promise<BotView>;
  getNewsView(): Promise<NewsView>;
  setManagedBudget(
    budget: { amountUsd: number; fundingSource: BudgetFundingSource } | null,
  ): Promise<BotView>;
  /** Supervised meta-label study (triple-barrier + purged-CV logistic) over the base mix. */
  getMetaLabelStudy(): Promise<MetaLabelStudyView>;
  /** The signal strategy's tunable tilt config. */
  getStrategyConfig(): Promise<TiltConfig>;
  /** Update the tilt config (optionally from a preset); returns the merged config. */
  setStrategyConfig(patch: StrategyConfigPatch): Promise<TiltConfig>;
  /** Playback series (hold/DCA/signal per $1) for a coin, or the mix when coinId omitted. */
  getPlaybackData(coinId?: string, dcaEveryDays?: number): Promise<PlaybackData>;
  /** The pretend wallet, valued at live prices. */
  getPaperWallet(): Promise<PaperWalletView>;
  /** Add/update a pretend-wallet position (quantity ≤ 0 removes); returns the view. */
  setPaperPosition(input: PaperPositionInput): Promise<PaperWalletView>;
  /** Empty the pretend wallet; returns the (empty) view. */
  clearPaperWallet(): Promise<PaperWalletView>;
  /** Spread a fake USD budget equally across tracked coins. */
  seedPaperWalletEvenBudget(input: PaperBudgetSeedInput): Promise<PaperBudgetSeedResult>;
  /** Add a paper-only amount using saved target weights; does not change managed budget. */
  autoAllocatePaperWallet(input: PaperAutoAllocateInput): Promise<PaperAutoAllocateResult>;
  /** Current paper-wallet monitor state. */
  getPaperMonitor(): Promise<PaperMonitorView>;
  /** Enable/disable paper-wallet notifications. */
  setPaperMonitor(enabled: boolean): Promise<PaperMonitorView>;
  /** Start a fresh forward paper run from the isolated paper wallet. */
  startPaperRun(): Promise<PaperActivityView>;
  /** End the active forward paper run without touching the paper wallet. */
  endPaperRun(): Promise<PaperActivityView>;
  /** Paper-only trade journal, equity snapshots, and recent simulated events. */
  getPaperActivity(): Promise<PaperActivityView>;
  /** Clear paper-only journal/activity history; does not touch the paper wallet. */
  clearPaperActivity(): Promise<PaperActivityView>;
  /** Backtest the pretend wallet (rebalanced vs hold) over real history; null if too little. */
  runPaperBacktest(input: PaperBacktestInput): Promise<PaperBacktest | null>;
  /** Algorithm-ranked buy candidates (paper-only), with the apply context. */
  getRecommendations(): Promise<RecommendationsView>;
  /** Apply a recommendation to the pretend wallet (rotates a sleeve, no real order). */
  applyRecommendationToPaper(input: ApplyRecommendationInput): Promise<ApplyRecommendationResult>;
  /** Toggle auto-applying qualifying candidates to paper on the tick; returns the new value. */
  setRecommendAutoApply(on: boolean): Promise<boolean>;
  /** The tracked read-only on-chain wallets. */
  listWallets(): Promise<TrackedWallet[]>;
  /** Add a wallet to track; returns the updated list. */
  addWallet(input: WalletAddInput): Promise<TrackedWallet[]>;
  /** Remove a tracked wallet by id; returns the updated list. */
  removeWallet(id: string): Promise<TrackedWallet[]>;
  /** Import native balances from all tracked wallets as lots (replaces prior). */
  syncWallets(): Promise<WalletSyncResult>;
  /** Watched public wallets (politicians/gov/etc.), valued live. Read-only; never imported. */
  getWatchlist(): Promise<WatchlistView>;
  /** Add a watched address (chain auto-detected); returns the updated list. */
  addWatchEntry(input: WatchEntryInput): Promise<WatchlistView>;
  /** Remove a user-added watch entry by id (seed entries can't be removed). */
  removeWatchEntry(id: string): Promise<WatchlistView>;
  /** Advisor state (AI connected?, model, onboarding seen). */
  getAdvisorStatus(): Promise<AdvisorStatus>;
  /** Store a Gemini API key (enables AI answers); returns new status. */
  connectAdvisor(key: string): Promise<AdvisorStatus>;
  /** Remove the Gemini key (back to scripted help); returns new status. */
  disconnectAdvisor(): Promise<AdvisorStatus>;
  /** Set the advisor model; returns new status. */
  setAdvisorModel(model: string): Promise<AdvisorStatus>;
  /** Ask the advisor (AI when connected; null → caller falls back to scripted). */
  askAdvisor(input: AdvisorAskInput): Promise<string | null>;
  /** Mark the onboarding welcome as seen. */
  markAdvisorWelcomeSeen(): Promise<void>;
  /** Synthesize speech via Gemini TTS (AI voice); null → caller uses system voice. */
  synthesizeSpeech(input: SynthSpeechInput): Promise<TtsAudio | null>;
  /** Social "intuition" consensus (CoinGecko community signals + Gemini) for majors + held coins. */
  getSocialConsensus(): Promise<SocialView>;
  /** Which social sources are available (CoinGecko is free + keyless; Gemini reuses the advisor key). */
  getSocialStatus(): Promise<{
    geminiConnected: boolean;
    primaryConnected: boolean;
    primarySource: 'coingecko' | null;
  }>;
  /** Best earn/staking APY per token symbol (DefiLlama). */
  getYields(): Promise<Record<string, CoinYield>>;
  /** DCA backtest for a coin: $`contribUsd` every `everyNDays` over its history. */
  getDcaPlan(coinId: string, contribUsd: number, everyNDays: number): Promise<DcaResult | null>;
  /** The coin catalog + the user's currently-tracked set (for the coin picker). */
  getCoins(): Promise<CoinSelection>;
  /** Replace the tracked set; returns the saved set. */
  setTrackedCoins(coins: CoinMeta[]): Promise<CoinMeta[]>;
  /** Search for a lesser-known coin to add by hand. */
  searchCoins(query: string): Promise<CoinSearchResult[]>;
  /** Long-term majors strategy signals (trend + buy-the-dip on daily closes). */
  getLongTermSignals(): Promise<LongTermSignal[]>;
  /** Run a windowed backtest for one coin. */
  runLongTermSim(coinId: string, windowDays: number): Promise<LongTermSim>;
  /** Portfolio value-over-time history + performance metrics (forward-only daily snapshots). */
  getPerformanceView(): Promise<PerformanceSummary>;
  /** Recent alerts + unread count + the alert rules. Poll for the header bell badge. */
  getAlerts(): Promise<AlertsView>;
  /** Update which alert rules are on + the big-move threshold; returns the fresh view. */
  setAlertRules(patch: Partial<AlertRulesConfig>): Promise<AlertsView>;
  /** Mark all alerts read (clears the unread badge); returns the fresh view. */
  markAlertsRead(): Promise<AlertsView>;
  /** Clear the alert history; returns the (empty) view. */
  clearAlerts(): Promise<AlertsView>;
  /** Fire a harmless native notification so users can test OS notification settings. */
  testNotification(): Promise<DataOperationResult>;
  /** Create a per-coin price alert; returns the fresh view. */
  addPriceTarget(input: PriceTargetInput): Promise<AlertsView>;
  /** Delete a price alert by id; returns the fresh view. */
  removePriceTarget(id: string): Promise<AlertsView>;
  /** Arm/disarm (or re-arm a triggered) price alert; returns the fresh view. */
  setPriceTargetEnabled(id: string, enabled: boolean): Promise<AlertsView>;
  /** App version + local data locations + hard safety facts. */
  getAppInfo(): Promise<AppInfoView>;
  /** Save a SQLite backup of local app data via a save dialog. */
  backupData(): Promise<DataOperationResult>;
  /** Restore local app data from a selected SQLite backup. Keychain secrets are not included. */
  restoreData(): Promise<DataOperationResult>;
  /** Reveal the local app data folder in Finder. */
  revealDataFolder(): Promise<DataOperationResult>;
  /** Open an allowlisted kokincrypto support/release URL in the user's browser. */
  openExternalUrl(url: string): Promise<DataOperationResult>;
  /** Import buy/sell rows from a CSV exchange-history file into the manual lot/disposal ledger. */
  importPortfolioCsv(): Promise<CsvImportResult>;
  /** Export a tax-season packet folder (disposals, lots, harvest opportunities, settings summary). */
  exportTaxPacket(): Promise<DataOperationResult>;
  /** Toggle OS launch-at-login for background monitoring; off by default. */
  setLaunchAtLogin(enabled: boolean): Promise<AppInfoView>;
  /** The user-editable settings (currency, cost-basis method, rebalance band, data sources). */
  getSettings(): Promise<UserSettings>;
  /** Update settings (partial); returns the merged + persisted result. */
  setSettings(patch: Partial<UserSettings>): Promise<UserSettings>;
  /** All wallet profiles, ordered for the switcher. Empty when wallets are disabled (dev override). */
  listWalletProfiles(): Promise<WalletProfileView[]>;
  /** The currently active wallet profile, or null when wallets are disabled. */
  getActiveWalletProfile(): Promise<WalletProfileView | null>;
  /** Create a new (not yet activated) wallet profile; its db file is created on first switch. */
  createWalletProfile(input: WalletProfileCreateInput): Promise<WalletProfileView>;
  /** Rename / recolor / re-icon a wallet. Never touches its db file or keychain secrets. */
  updateWalletProfile(input: WalletProfileUpdateInput): Promise<WalletProfileView | null>;
  /** Reorder wallets in the switcher; orderedIds must be a permutation of all wallet ids. */
  reorderWalletProfiles(orderedIds: string[]): Promise<WalletProfileView[]>;
  /** Switch the active wallet: closes the current db, opens the target's, reloads all state. */
  switchWalletProfile(id: string): Promise<WalletProfileView | null>;
  /** Duplicate a wallet's data into a new profile (credentials excluded unless opted in). */
  duplicateWalletProfile(input: WalletProfileDuplicateInput): Promise<WalletProfileView | null>;
  /** Data-count preview to show before a destructive delete. */
  previewWalletProfileDelete(id: string): Promise<WalletProfileDeletePreview | null>;
  /** Delete a wallet's db, keychain secrets, and manifest entry. Refuses to delete the last wallet. */
  deleteWalletProfile(id: string): Promise<DataOperationResult>;
  /** Read-only summaries for the side-by-side Compare view; defaults to all wallets. */
  compareWalletProfiles(ids?: string[]): Promise<WalletCompareSummary[]>;
  /** Cached, read-only family overview. Never reads Keychain. */
  getMultiWalletDashboard(): Promise<MultiWalletDashboardView>;
  /** Explicitly authenticate and refresh every connected Coinbase profile. */
  refreshAllCoinbaseWallets(): Promise<MultiWalletRefreshResult>;
  /** Marker/database-only paper scheduler state for every wallet. */
  getAllWalletAutomationStatus(): Promise<WalletAutomationStatus[]>;
}

// Augment the global Window type so the renderer gets full type safety.
declare global {
  interface Window {
    kokincrypto: KokinCryptoAPI;
  }
}
