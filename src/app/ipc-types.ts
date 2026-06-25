import type { TokenSnapshot, RiskReport } from '../core/types';
import type { Signal } from '../core/types/signal';
import type { DeployerProfile } from '../core/types/deployer';
import type { TrackedWallet, WalletHit, WalletCategory } from '../core/types/wallet';
import type { SimSummary } from '../core/types/simulation';
import type { CuratedWallet, WalletPerformance } from '../core/wallets';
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
import type { FeedStatus } from '../core/ingestion/websocket';
import type { TokenHistoryPoint } from '../core/storage';
import type { PortfolioSummary, PortfolioRow } from '../core/portfolio';
import type { BreakerLevel } from '../core/execution';

export type {
  FeedStatus,
  TokenHistoryPoint,
  Signal,
  DeployerProfile,
  TrackedWallet,
  WalletHit,
  WalletCategory,
  SimSummary,
  CuratedWallet,
  WalletPerformance,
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
  PortfolioSummary,
  PortfolioRow,
};

export type { BreakerLevel };

/** Daily-loss circuit-breaker status for the dashboard banner. */
export interface CircuitBreakerStatus {
  level: BreakerLevel;
  /** Loss from the day-start equity, percent. */
  drawdownPct: number;
  /** The configured daily loss limit, percent. */
  limitPct: number;
}

/** Fields the user supplies when adding/updating a holding. */
export interface HoldingInput {
  coinId: string;
  symbol: string;
  name: string;
  amount: number;
  avgCostUsd: number;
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
  /** Every coin the user can pick from a list (majors then memecoins). */
  catalog: CoinMeta[];
  /** The coins currently tracked (ticker + long-term + simulation). */
  tracked: CoinMeta[];
}

/** A long-term majors read for the dashboard — strategy advice on one blue-chip. */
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

/** A windowed backtest run for the Simulation tab. */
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

/**
 * Active execution mode, surfaced as a persistent header indicator so it is
 * always unambiguous whether trades are simulated or real. Live trading
 * (BUILD_PLAN 5.8) is not enabled yet, so this is `'paper'` today — the
 * indicator is wired now so it flips correctly the moment live is opted into.
 */
export type ExecutionMode = 'paper' | 'live';

/**
 * The user-tunable entry knobs (a subset of the risk thresholds), live-editable
 * from the UI and persisted. Looser values = more entries (for gathering data);
 * tighter = more selective.
 */
export interface StrategySettings {
  /** Require confirmed early demand (momentum) before a buy. */
  requireMomentumForBuy: boolean;
  /** Minimum 5-minute price change (percent) to buy. */
  minPriceChangePctM5: number;
  /** Buy only when the risk score is at/below this (0–100, lower = safer). */
  riskScoreBuyAtOrBelow: number;
  /** Minimum pool liquidity (SOL) to buy. */
  minLiquiditySolForBuy: number;
  /** Require a positive catalyst (clean deployer / momentum / social) to buy. */
  requireBuyCatalyst: boolean;
}

/** Feed/ingestion health + the signal-strategy entry funnel, for the dashboard. */
export interface FeedHealth {
  status: FeedStatus;
  /** Unix ms the current connection opened, or null when not connected. */
  connectedSince: number | null;
  /** New-token events actually scored this session. */
  eventsProcessed: number;
  /** Events dropped by the ingestion sampler (free-tier throttle). */
  eventsDropped: number;
  /** Unix ms of the last processed event, or null. */
  lastEventAt: number | null;
  /** Min ms between processed events (the sampling interval). */
  sampleIntervalMs: number;
  /** Tokens currently parked awaiting a momentum re-check. */
  candidateQueue: number;
  /** Where candidates ended up (the entry funnel). */
  funnel: { bought: number; rejectedRisk: number; neverConfirmed: number; expired: number };
}

/** Outcome of a closed-trades CSV export. */
export interface ExportResult {
  /** True when a file was written. */
  ok: boolean;
  /** Absolute path written, on success. */
  path?: string;
  /** Number of closed-trade rows written. */
  count?: number;
  /** True when the user dismissed the save dialog. */
  canceled?: boolean;
  /** Why it failed (e.g. nothing to export, write error). */
  error?: string;
}

/**
 * One named paper-trading strategy's current standing, for the edge dashboard
 * that compares approaches (e.g. the signal-driven book vs copying smart money).
 * The strategy ran the SAME engine/fill model, so the books are comparable.
 */
export interface StrategySummary {
  /** Stable key, e.g. `'signal'` or `'copy'`. */
  key: string;
  /** Display label, e.g. "Signal strategy". */
  label: string;
  /** One-line description of what the strategy does. */
  note: string;
  /** Human description of the armed auto-exit policy, or null if none. */
  autoExit: string | null;
  /** The portfolio standing. */
  summary: SimSummary;
}

// ---------------------------------------------------------------------------
// IPC channel constants — shared between main, preload, and renderer
// ---------------------------------------------------------------------------

export const IPC = {
  ANALYZE: 'pumpdeck:analyze',
  FEED_START: 'pumpdeck:feed:start',
  FEED_STOP: 'pumpdeck:feed:stop',
  FEED_RECENT: 'pumpdeck:feed:recent',
  FEED_EVENT: 'pumpdeck:feed:event',
  FEED_STATUS: 'pumpdeck:feed:status',
  FEED_STATUS_GET: 'pumpdeck:feed:status:get',
  TOKEN_HISTORY: 'pumpdeck:token:history',
  TOKEN_SIGNALS: 'pumpdeck:token:signals',
  API_STATUS: 'pumpdeck:api:status',
  WALLET_LIST: 'pumpdeck:wallet:list',
  WALLET_ADD: 'pumpdeck:wallet:add',
  WALLET_REMOVE: 'pumpdeck:wallet:remove',
  WALLET_HITS: 'pumpdeck:wallet:hits',
  WALLET_HIT: 'pumpdeck:wallet:hit',
  WALLET_CURATED: 'pumpdeck:wallet:curated',
  WALLET_STATS: 'pumpdeck:wallet:stats',
  DEPLOYER_LEADERBOARD: 'pumpdeck:deployer:leaderboard',
  PAPER_SUMMARY: 'pumpdeck:paper:summary',
  PAPER_UPDATE: 'pumpdeck:paper:update',
  EXEC_MODE: 'pumpdeck:exec:mode',
  AUTO_TRADE_GET: 'pumpdeck:autotrade:get',
  AUTO_TRADE_SET: 'pumpdeck:autotrade:set',
  MARKET_PRICES: 'pumpdeck:market:prices',
  FEAR_GREED: 'pumpdeck:market:feargreed',
  COIN_CANDLES: 'pumpdeck:market:candles',
  MARKETS: 'pumpdeck:market:markets',
  TRENDING: 'pumpdeck:market:trending',
  PORTFOLIO_GET: 'pumpdeck:portfolio:get',
  PORTFOLIO_ADD: 'pumpdeck:portfolio:add',
  PORTFOLIO_REMOVE: 'pumpdeck:portfolio:remove',
  YIELDS: 'pumpdeck:market:yields',
  DCA_PLAN: 'pumpdeck:market:dca',
  CIRCUIT_BREAKER: 'pumpdeck:exec:circuit-breaker',
  COINS_GET: 'pumpdeck:coins:get',
  COINS_SET: 'pumpdeck:coins:set',
  COINS_SEARCH: 'pumpdeck:coins:search',
  EXPORT_CLOSED_TRADES: 'pumpdeck:export:closed-trades',
  FEED_HEALTH: 'pumpdeck:feed:health',
  STRATEGY_GET: 'pumpdeck:strategy:get',
  STRATEGY_SET: 'pumpdeck:strategy:set',
  LONG_TERM: 'pumpdeck:longterm:signals',
  LONG_TERM_SIM: 'pumpdeck:longterm:sim',
} as const;

// ---------------------------------------------------------------------------
// Payload types
// ---------------------------------------------------------------------------

export interface AnalyzeResult {
  snapshot: TokenSnapshot;
  report: RiskReport;
  signals: Signal[];
  warnings: string[];
}

/**
 * One external API's usage budget, rendered as a progress bar in the Network
 * usage tracker. "Remaining tokens" = how many more requests we can make before
 * the provider's rate window resets.
 */
export interface ApiBudget {
  /** Stable id, e.g. `'dexscreener'`. */
  id: string;
  /** Display name. */
  label: string;
  /** One-line description of what we call this API for. */
  note: string;
  /** Requests/tokens remaining in the current window right now. */
  remaining: number;
  /** Window capacity (the bar's maximum). `null` ⇒ unmetered: render as a plain counter. */
  capacity: number | null;
  /** Human label for the refill window, e.g. `"5 min"`, `"1 min"`, or `"session"`. */
  window: string;
  /** Cumulative calls/fetches this session. */
  sessionCount: number;
  /** Whether the app has exercised this API at least once this session. */
  active: boolean;
}

export interface ApiStatus {
  /** Per-API budgets, ordered for display. */
  budgets: ApiBudget[];
  /** Unix ms when this snapshot was sampled. */
  sampledAt: number;
}

export interface AppPipelineEvent {
  snapshot: TokenSnapshot;
  report: RiskReport;
  deployer: DeployerProfile;
  signals: Signal[];
  processingMs: number;
}

/** Fields the user supplies when adding a tracked wallet (rest is derived). */
export interface AddWalletInput {
  address: string;
  label: string;
  category: WalletCategory;
  twitter?: string | null;
  notes?: string | null;
}

/** Result of an add-wallet attempt — surfaces validation failures to the UI. */
export interface AddWalletResult {
  ok: boolean;
  /** The stored wallet on success. */
  wallet?: TrackedWallet;
  /** Why the add failed (e.g. malformed address), when `ok` is false. */
  error?: string;
}

/** Typed API exposed on `window.pumpdeck` via the preload contextBridge. */
export interface PumpDeckAPI {
  analyze(mint: string): Promise<AnalyzeResult>;
  startFeed(): Promise<void>;
  stopFeed(): Promise<void>;
  /** Current feed lifecycle state — used to seed the UI on mount. */
  getFeedStatus(): Promise<FeedStatus>;
  getRecentEvents(limit?: number): Promise<AppPipelineEvent[]>;
  getTokenHistory(mint: string): Promise<TokenHistoryPoint[]>;
  getSignalsForMint(mint: string): Promise<Signal[]>;
  getApiStatus(): Promise<ApiStatus>;
  onFeedEvent(cb: (event: AppPipelineEvent) => void): () => void;
  onFeedStatus(cb: (status: FeedStatus) => void): () => void;
  // Tracked "famous person" wallets
  listTrackedWallets(): Promise<TrackedWallet[]>;
  addTrackedWallet(input: AddWalletInput): Promise<AddWalletResult>;
  removeTrackedWallet(address: string): Promise<void>;
  getWalletHits(limit?: number): Promise<WalletHit[]>;
  onWalletHit(cb: (hit: WalletHit) => void): () => void;
  /** Suggested wallets to track (the politician/public-figure starter list). */
  getCuratedWallets(): Promise<CuratedWallet[]>;
  /** Smart-money leaderboard — tracked wallets ranked by realized P&L since tracked. */
  getWalletStats(): Promise<WalletPerformance[]>;
  /** Creator leaderboard — observed token deployers ranked by launch volume & rugs. */
  getDeployerLeaderboard(): Promise<DeployerProfile[]>;
  // Paper-trading strategies (signal-driven + copy-smart-money), for the edge dashboard
  getPaperStrategies(): Promise<StrategySummary[]>;
  onPaperUpdate(cb: (strategies: StrategySummary[]) => void): () => void;
  /** Whether execution is simulated ('paper') or real ('live'). */
  getExecutionMode(): Promise<ExecutionMode>;
  /**
   * Whether the auto-trader is armed. When OFF, the app still runs the paper
   * strategies so the dashboard shows what you *would* have made/lost — it just
   * isn't acting. When ON, the strategies are armed (paper today; real orders
   * only once live mode is enabled, BUILD_PLAN 5.8). Persisted.
   */
  getAutoTrade(): Promise<boolean>;
  /** Arm/disarm the auto-trader; returns the resulting state. */
  setAutoTrade(enabled: boolean): Promise<boolean>;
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
  /** The valued manual-portfolio book (holdings priced live). */
  getPortfolio(): Promise<PortfolioSummary>;
  /** Add or update a holding; returns the recomputed portfolio. */
  addHolding(input: HoldingInput): Promise<PortfolioSummary>;
  /** Remove a holding by coin id; returns the recomputed portfolio. */
  removeHolding(coinId: string): Promise<PortfolioSummary>;
  /** Best earn/staking APY per token symbol (DefiLlama). */
  getYields(): Promise<Record<string, CoinYield>>;
  /** DCA backtest for a coin: $`contribUsd` every `everyNDays` over its history. */
  getDcaPlan(coinId: string, contribUsd: number, everyNDays: number): Promise<DcaResult | null>;
  /** Daily-loss circuit-breaker status (drawdown vs the limit). */
  getCircuitBreaker(): Promise<CircuitBreakerStatus>;
  /** The coin catalog + the user's currently-tracked set (for the coin picker). */
  getCoins(): Promise<CoinSelection>;
  /** Replace the tracked set (ticker + long-term + sim); returns the saved set. */
  setTrackedCoins(coins: CoinMeta[]): Promise<CoinMeta[]>;
  /** Search CoinGecko for a lesser-known coin to add by hand. */
  searchCoins(query: string): Promise<CoinSearchResult[]>;
  /** Long-term majors strategy signals (trend + buy-the-dip on daily closes). */
  getLongTermSignals(): Promise<LongTermSignal[]>;
  /** Run a windowed backtest for one coin (Simulation tab). */
  runLongTermSim(coinId: string, windowDays: number): Promise<LongTermSim>;
  /** Export every closed paper round-trip to a CSV the user picks. */
  exportClosedTrades(): Promise<ExportResult>;
  /** Feed/ingestion health + the signal-strategy entry funnel. */
  getFeedHealth(): Promise<FeedHealth>;
  /** Current tunable entry settings. */
  getStrategySettings(): Promise<StrategySettings>;
  /** Update entry settings (partial); returns the merged result. Applies live + persists. */
  setStrategySettings(patch: Partial<StrategySettings>): Promise<StrategySettings>;
}

// Augment the global Window type so the renderer gets full type safety.
declare global {
  interface Window {
    pumpdeck: PumpDeckAPI;
  }
}
