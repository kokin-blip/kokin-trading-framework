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
import type { TaxSummary } from '../core/portfolio';
import type {
  AutoTradeMode,
  PaperResult,
  PaperTrade,
  PaperPosition,
  PaperBacktest,
  PaperBacktestPoint,
} from '../core/execution';
import type { WalletChain, TrackedWallet, WatchEntry, WatchEntryInput, WatchCategory } from '../core/market';
import type { AdvisorTurn, TtsAudio } from '../core/advisor';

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
  AutoTradeMode,
  PaperResult,
  PaperTrade,
  PaperPosition,
  PaperBacktest,
  PaperBacktestPoint,
};

/** The auto-trade activation state. `off` = tracking only (default). */
export interface AutoTradeState {
  mode: AutoTradeMode;
  /** When true, all automation is halted (the kill switch). */
  killed: boolean;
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
  totalUsd: number;
  /** Positions we couldn't price. */
  unpriced: number;
  asOf: number;
}

/** Add/update a pretend-wallet position; `quantity <= 0` removes it. */
export interface PaperPositionInput {
  asset: AssetRef;
  quantity: number;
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

export type { WalletChain, TrackedWallet, WatchEntry, WatchEntryInput, WatchCategory, AdvisorTurn, TtsAudio };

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

/** Whether a read-only Coinbase API key is connected (stored in the keychain). */
export interface CoinbaseStatus {
  connected: boolean;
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
  portfolio: PortfolioView;
}

/** Result of disconnecting Coinbase: new status + the (coinbase-lots-removed) view. */
export interface CoinbaseDisconnectResult {
  status: CoinbaseStatus;
  portfolio: PortfolioView;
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

/** An algorithm-suggested target mix over current holdings + the method used. */
export interface SuggestedTargets {
  targets: AllocationTargetInput[];
  /** `market_cap` = cap-weighted; `equal_weight` = fallback when caps unknown. */
  method: 'market_cap' | 'equal_weight';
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
}

// ---------------------------------------------------------------------------
// IPC channel constants — shared between main, preload, and renderer
// ---------------------------------------------------------------------------

export const IPC = {
  MARKET_PRICES: 'kokintrader:market:prices',
  FEAR_GREED: 'kokintrader:market:feargreed',
  COIN_CANDLES: 'kokintrader:market:candles',
  MARKETS: 'kokintrader:market:markets',
  TRENDING: 'kokintrader:market:trending',
  YIELDS: 'kokintrader:market:yields',
  DCA_PLAN: 'kokintrader:market:dca',
  CATALOG_SEARCH: 'kokintrader:catalog:search',
  PORTFOLIO_VIEW: 'kokintrader:portfolio:view',
  LOT_ADD: 'kokintrader:portfolio:lot:add',
  LOT_REMOVE: 'kokintrader:portfolio:lot:remove',
  ASSET_LOTS: 'kokintrader:portfolio:asset:lots',
  ASSET_REMOVE: 'kokintrader:portfolio:asset:remove',
  DASHBOARD_MOVERS: 'kokintrader:dashboard:movers',
  ALLOCATION_VIEW: 'kokintrader:allocation:view',
  ALLOCATION_SAVE_TARGETS: 'kokintrader:allocation:save-targets',
  ALLOCATION_SUGGEST: 'kokintrader:allocation:suggest',
  TAX_VIEW: 'kokintrader:tax:view',
  RECORD_SALE: 'kokintrader:tax:record-sale',
  COINBASE_STATUS: 'kokintrader:coinbase:status',
  COINBASE_CONNECT: 'kokintrader:coinbase:connect',
  COINBASE_SYNC: 'kokintrader:coinbase:sync',
  COINBASE_DISCONNECT: 'kokintrader:coinbase:disconnect',
  AUTOTRADE_GET: 'kokintrader:autotrade:get',
  AUTOTRADE_SET_MODE: 'kokintrader:autotrade:set-mode',
  AUTOTRADE_KILL: 'kokintrader:autotrade:kill',
  AUTOTRADE_RUN: 'kokintrader:autotrade:run',
  PAPER_WALLET_GET: 'kokintrader:paper:get',
  PAPER_WALLET_SET: 'kokintrader:paper:set',
  PAPER_WALLET_CLEAR: 'kokintrader:paper:clear',
  PAPER_WALLET_BACKTEST: 'kokintrader:paper:backtest',
  WALLET_LIST: 'kokintrader:wallet:list',
  WALLET_ADD: 'kokintrader:wallet:add',
  WALLET_REMOVE: 'kokintrader:wallet:remove',
  WALLET_SYNC: 'kokintrader:wallet:sync',
  WATCHLIST_GET: 'kokintrader:watch:get',
  WATCHLIST_ADD: 'kokintrader:watch:add',
  WATCHLIST_REMOVE: 'kokintrader:watch:remove',
  ADVISOR_STATUS: 'kokintrader:advisor:status',
  ADVISOR_CONNECT: 'kokintrader:advisor:connect',
  ADVISOR_DISCONNECT: 'kokintrader:advisor:disconnect',
  ADVISOR_SET_MODEL: 'kokintrader:advisor:set-model',
  ADVISOR_ASK: 'kokintrader:advisor:ask',
  ADVISOR_MARK_WELCOME: 'kokintrader:advisor:mark-welcome',
  ADVISOR_TTS: 'kokintrader:advisor:tts',
  COINS_GET: 'kokintrader:coins:get',
  COINS_SET: 'kokintrader:coins:set',
  COINS_SEARCH: 'kokintrader:coins:search',
  LONG_TERM: 'kokintrader:longterm:signals',
  LONG_TERM_SIM: 'kokintrader:longterm:sim',
  SETTINGS_GET: 'kokintrader:settings:get',
  SETTINGS_SET: 'kokintrader:settings:set',
} as const;

/** Typed API exposed on `window.kokintrader` via the preload contextBridge. */
export interface PumpDeckAPI {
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
  getSuggestedTargets(): Promise<SuggestedTargets>;
  /** The disposals ledger + realized-P&L summary (YTD/all-time, short/long). */
  getTaxView(): Promise<TaxView>;
  /** Record a sale → disposals; returns fresh tax + portfolio views + shortfall. */
  recordSale(input: RecordSaleInput): Promise<RecordSaleResult>;
  /** Whether a read-only Coinbase API key is connected. */
  getCoinbaseStatus(): Promise<CoinbaseStatus>;
  /** Store a read-only Coinbase API key in the keychain; returns the new status. */
  connectCoinbase(input: CoinbaseConnectInput): Promise<CoinbaseStatus>;
  /** Import current Coinbase holdings as lots (replaces prior coinbase lots). */
  syncCoinbase(): Promise<CoinbaseSyncResult>;
  /** Remove the stored key + all coinbase-sourced lots; returns status + view. */
  disconnectCoinbase(): Promise<CoinbaseDisconnectResult>;
  /** Current auto-trade activation state (mode + kill switch). */
  getAutoTrade(): Promise<AutoTradeState>;
  /** Set the auto-trade mode ('off' | 'paper'; 'live' is reserved → coerced off). */
  setAutoTradeMode(mode: AutoTradeMode): Promise<AutoTradeState>;
  /** Toggle the kill switch (halts all automation). */
  setKillSwitch(on: boolean): Promise<AutoTradeState>;
  /** Run one paper auto-rebalance simulation; null when not armed/executable. */
  runAutoTrade(): Promise<PaperResult | null>;
  /** The pretend wallet, valued at live prices. */
  getPaperWallet(): Promise<PaperWalletView>;
  /** Add/update a pretend-wallet position (quantity ≤ 0 removes); returns the view. */
  setPaperPosition(input: PaperPositionInput): Promise<PaperWalletView>;
  /** Empty the pretend wallet; returns the (empty) view. */
  clearPaperWallet(): Promise<PaperWalletView>;
  /** Backtest the pretend wallet (rebalanced vs hold) over real history; null if too little. */
  runPaperBacktest(input: PaperBacktestInput): Promise<PaperBacktest | null>;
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
  /** The user-editable settings (currency, cost-basis method, rebalance band, data sources). */
  getSettings(): Promise<UserSettings>;
  /** Update settings (partial); returns the merged + persisted result. */
  setSettings(patch: Partial<UserSettings>): Promise<UserSettings>;
}

// Augment the global Window type so the renderer gets full type safety.
declare global {
  interface Window {
    kokintrader: PumpDeckAPI;
  }
}
