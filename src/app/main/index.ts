import 'dotenv/config'; // load .env (e.g. GEMINI_API_KEY) in dev; no-op when absent
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerSaveBlocker,
  shell,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';
import { dirname, join } from 'path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { loadConfigAsync, defaultConfig, type Config } from '../../core/config';
import {
  buildDefaultManifest,
  createWalletRecord,
  markWalletOpened,
  reorderManifest,
  removeWalletRecord,
  updateWalletRecord,
  type WalletManifest,
  type WalletProfileRecord,
} from '../../core/wallets';
import { loadWalletManifest, saveWalletManifestAtomic } from '../../core/wallets/store';
import {
  openDatabase,
  getSetting,
  setSetting,
  listTaxLots,
  upsertTaxLot,
  saveTaxLots,
  deleteTaxLot,
  deleteLotsBySource,
  listDisposals,
  insertDisposals,
  deleteDisposalsBySource,
  deleteDisposal as deleteDisposalRow,
  getAllocationPolicy,
  saveAllocationPolicy,
  upsertPortfolioSnapshot,
  listPortfolioSnapshots,
  upsertDailyCloses,
  listDailyCloses,
  latestDailyCloseTime,
  upsertEvidenceSnapshot,
  listEvidenceSnapshots,
  type Db,
} from '../../core/storage';
import {
  createKeytarStore,
  parseCoinbaseCredentials,
  readSecret,
  serializeCoinbaseCredentials,
  type CoinbaseCredentials,
  type SecretKey,
  type SecretStore,
} from '../../core/secrets';
import { connectAndSyncCoinbase } from './coinbase-connect';
import { askGemini, synthesizeSpeech, DEFAULT_AI_VOICE, DEFAULT_GEMINI_MODEL, type AdvisorTurn } from '../../core/advisor';
import { combineSocialConsensus, type SocialSignal, type SocialJudgment } from '../../core/social';
import { askGeminiSocialJudge } from '../../core/social/judge';
import {
  canExecute,
  planAutoRebalance,
  applyAutoTradeGuardrails,
  DEFAULT_AUTO_TRADE_GUARDRAILS,
  realityCheckNotices,
  simulateRebalance,
  tiltTargets,
  momentumTargets,
  DEFAULT_MOMENTUM_CONFIG,
  volTargetTargets,
  DEFAULT_VOL_TARGET_CONFIG,
  buildBuyCandidateOverlay,
  scoreBuyCandidate,
  rotateIntoCandidate,
  annotateCandidateBuyIntent,
  buyCandidateConfigForPortfolioSizing,
  guardrailsForPortfolioSizing,
  resolvePortfolioSizingPolicy,
  resolveTiltConfig,
  TILT_PRESETS,
  backtestStrategies,
  pickAutoStrategy,
  estimateTurnoverCostUsd,
  evidenceFromBacktest,
  evidenceGateChecklist,
  DEFAULT_TRADE_COST_CONFIG,
  DEFAULT_VENUE_COST_PROFILE,
  DEFAULT_RISK_CONTROL_PROFILE,
  resolveVenueCostProfile,
  tradeCostConfigFromVenue,
  buildNetProfitabilityReports,
  bestActiveReadiness,
  applyProfitabilityGate,
  marketQualityFromCosts,
  resolveRiskControlState,
  runSimulationLab,
  DEFAULT_LEARNING_STATE,
  DEFAULT_WORKER_STATE,
  appendLearningDecisions,
  applyAdaptivePaperController,
  buildKokibotCrewReport,
  decisionSnapshotsFromPaperResult,
  markControllerAutoApplyProposals,
  markSafeWorkerProposalsApplied,
  runKokibotWorkerChecks as runCoreKokibotWorkerChecks,
  sanitizeWorkerState,
  sanitizeLearningState,
  scoreLearningOutcome,
  updateLearningLessons,
  DEFAULT_RESEARCH_INBOX_STATE,
  appendResearchHypothesis,
  attachResearchResult,
  createResearchHypothesis,
  runVolFilterValidation,
  sanitizeResearchInboxState,
  runMetaLabelStudy,
  valuePositions,
  backtestPaperWallet,
  actionNotice,
  reasonCodeForSkippedTrade,
  reasonLabel,
  type AutoTradeMode,
  type AssetSignal,
  type TiltConfig,
  type PaperWalletPosition,
  type BuyCandidateMarket,
  type BuyCandidateOverlay,
  type BuyCandidateScore,
  type PortfolioSizingPolicy,
  type StrategyPick,
  type ConcreteAutoStrategy,
  type NetProfitabilityReport,
  type RiskControlState,
  type MarketQualitySnapshot,
  type BuildChannel,
  type LearningOutcome,
  type LearningState,
  type KokibotWorkerState,
  type KokibotWorkerTelemetry,
  type ResearchInboxState,
} from '../../core/execution';
import {
  holdingsFromLots,
  computeAllocation,
  computeRebalancePlan,
  disposeLots,
  lotFromReversedDisposal,
  summarizeDisposals,
  summarizePerformance,
  harvestOpportunities,
  disposalsToCsv,
  riskBudgetWeights,
  planContribution,
  dayKey,
  compareSaleTax,
  previewSaleTax,
  isStablecoin,
  parsePortfolioCsv,
} from '../../core/portfolio';
import type {
  AssetRef,
  TaxLot,
  Holding,
  ExecutionIntent,
  PriceSource,
  AllocationPolicy,
  Disposal,
} from '../../core/types';
import {
  fetchMajorCoins,
  fetchDailyCloses,
  searchCoins,
  isLongTermEligible,
  fetchFearGreed,
  fetchCoinbaseSpot,
  fetchCoinbaseDailyCloses,
  fetchCoinbaseDailyHistory,
  fetchNewsHeadlines,
  fetchPolicyItems,
  fetchCoinbaseCandles,
  fetchCoinGeckoOhlc,
  fetchMarkets,
  fetchCoinbaseMarkets,
  mergeMarkets,
  fetchTrending,
  fetchYields,
  dcaBacktest,
  coinbaseProduct,
  createCoinbaseAssetCatalog,
  createCoinbasePriceSource,
  createCoinGeckoPriceSource,
  createCoinbaseSignedFetch,
  fetchCoinGeckoSocialSignal,
  importCoinbaseLedger,
  COINBASE_API_HOST,
  fetchWalletBalance,
  walletLot,
  SEED_WATCHLIST,
  sanitizeWatchEntry,
  type WatchEntry,
  withFallback,
  fetchUnlock,
  evaluateLongTerm,
  backtestLongTerm,
  DEFAULT_LONG_TERM_PARAMS,
  MAJOR_COINS,
  COIN_CATALOG,
  COINGECKO_HOST,
  COINBASE_HOST,
  FNG_HOST,
  UNLOCKS_HOST,
  YIELDS_HOST,
  type MajorCoin,
  type CoinMeta,
  type CoinSearchResult,
  type FearGreed,
  type TokenUnlock,
  type Ohlc,
  type CoinbaseGranularity,
  type MarketCoin as MarketCoinRow,
  type TrendingCoin,
  type CoinYield,
  type DcaResult,
  type AssetRegistry,
  type WalletChain,
  type TrackedWallet,
} from '../../core/market';
import {
  IPC,
  type LongTermSignal,
  type LongTermSim,
  type CandleTimeframe,
  type CandleSeries,
  type PortfolioView,
  type AddLotInput,
  type DashboardMover,
  type AllocationView,
  type AllocationTargetInput,
  type AllocationMethod,
  type SuggestedTargets,
  type TaxView,
  type RecordSaleInput,
  type RecordSaleResult,
  type PerformanceSummary,
  type HarvestView,
  type ExportResult,
  type CoinbaseStatus,
  type CoinbaseConnectInput,
  type CoinbaseConnectResult,
  type CoinbaseSyncResult,
  type CoinbaseDisconnectResult,
  type AutoTradeState,
  type AutoStrategy,
  type ResolvedAutoStrategy,
  type StrategyComparison,
  type StrategyConfigPatch,
  type StrategyBacktestView,
  type SimulationLabView,
  type MetaLabelStudyView,
  type RealityCheckView,
  type SignificanceVerdict,
  type ContributionCadence,
  type ContributionPlanView,
  type EvidenceTrackerView,
  type SaleTaxPreviewView,
  type BotView,
  type NewsView,
  type ManagedBudget,
  type BudgetFundingSource,
  type PlaybackData,
  type PaperResult,
  type PaperWalletView,
  type PaperMonitorView,
  type PaperActivityView,
  type PaperActivityEvent,
  type PaperEquityPoint,
  type PaperTradeJournalEntry,
  type PaperPositionInput,
  type PaperAutoAllocateInput,
  type PaperAutoAllocateResult,
  type PaperAutoAllocateSource,
  type PaperBudgetSeedInput,
  type PaperBudgetSeedResult,
  type PaperBudgetSeedSource,
  type PaperBacktestInput,
  type PaperBacktest,
  type RecommendationsView,
  type ApplyRecommendationInput,
  type ApplyRecommendationResult,
  type SocialView,
  type WalletAddInput,
  type WalletSyncResult,
  type WatchlistView,
  type WatchEntryInput,
  type WatchEntryView,
  type AdvisorStatus,
  type AdvisorAskInput,
  type SynthSpeechInput,
  type UserSettings,
  type AppInfoView,
  type KokibotCrewReport,
  type ResearchHypothesisInput,
  type ResearchInboxView,
  type DataOperationResult,
  type CsvImportResult,
  type WalletProfileView,
  type WalletProfileCreateInput,
  type WalletProfileUpdateInput,
  type WalletProfileDuplicateInput,
  type WalletProfileDeletePreview,
  type WalletCompareSummary,
} from '../ipc-types';
import { createFullHttpClient, createRateLimiterRegistry } from '../../core/http';
import type { HttpClient, RateLimiterRegistry } from '../../core/http';
import {
  evaluateAlerts,
  applyCooldown,
  isQuietHour,
  DEFAULT_ALERT_RULES,
  type Alert,
  type AlertKind,
  type AlertRulesConfig,
  type PriceTarget,
} from '../../core/alerts';
import type { AlertsView, PriceTargetInput } from '../ipc-types';

interface PaperAutoTradeRun {
  result: PaperResult;
  strategy: ResolvedAutoStrategy;
  guardrails: ReturnType<typeof guardrailsForPortfolioSizing>;
}

// ---------------------------------------------------------------------------
// App state (initialized in app.whenReady)
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
let activeDbPath: string | null = null;
const BUILD_CHANNEL: BuildChannel = process.env['KOKINCRYPTO_BUILD_CHANNEL'] === 'lab' ? 'lab' : 'stable';
if (BUILD_CHANNEL === 'lab') app.setName('kokincrypto Lab');
/** OS keychain (keytar) — holds the optional read-only Coinbase API key. */
let secretStore: SecretStore | null = null;
/** Active wallet profile id, or null when running with an explicit KOKINCRYPTO_DB_PATH
 * override (dev/test) — in that mode the wallet-profile system is bypassed entirely and
 * behavior is identical to the pre-multi-wallet app. */
let activeWalletId: string | null = null;
/** Bumped on every wallet switch; handlers that await then write re-check this to avoid
 * writing a stale read into the newly-active wallet's db. */
let walletEpoch = 0;
/** True only for the launch that first registered pre-existing data as "Main Wallet". */
let justMigratedToMainWallet = false;

let rateRegistry: RateLimiterRegistry | null = null;
/** HTTP client for the (free, keyless) CoinGecko market data. */
let marketHttp: HttpClient | null = null;
/** Free, keyless Coinbase client — primary price/candle source + CoinGecko fallback. */
let coinbaseHttp: HttpClient | null = null;
/** Free, keyless alternative.me client for the Fear & Greed Index. */
let fngHttp: HttpClient | null = null;
/** Free, keyless DefiLlama emissions client for token-unlock schedules. */
let unlockHttp: HttpClient | null = null;
/** Free, keyless DefiLlama yields client for earn/staking APYs. */
let yieldsHttp: HttpClient | null = null;
/** Free, keyless client for on-chain wallet reads (blockstream + public JSON-RPC). */
let walletHttp: HttpClient | null = null;
/** Client for the advisor's Gemini calls (key supplied per-request). */
let geminiHttp: HttpClient | null = null;

/** Last good blue-chip prices + when fetched — served within the TTL. */
let marketCache: { coins: MajorCoin[]; at: number } | null = null;
const MARKET_TTL_MS = 60_000;

// ---------------------------------------------------------------------------
// Tracked-coin selection (drives the ticker + long-term reads)
// ---------------------------------------------------------------------------

let trackedCoins: CoinMeta[] = MAJOR_COINS;
function longTermCoins(): CoinMeta[] {
  return trackedCoins.filter(isLongTermEligible);
}
const TRACKED_COINS_KEY = 'tracked_coins';

/** Validate one persisted/inbound coin record into a CoinMeta (or drop it). */
function asCoinMeta(v: unknown): CoinMeta | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.symbol !== 'string' || typeof r.name !== 'string')
    return null;
  const kind = r.kind === 'major' || r.kind === 'meme' || r.kind === 'custom' ? r.kind : 'custom';
  return (
    COIN_CATALOG.find((c) => c.id === r.id) ?? { id: r.id, symbol: r.symbol, name: r.name, kind }
  );
}

/** De-dupe by id, dropping invalid records; empty input falls back to defaults. */
function resolveTrackedCoins(list: unknown[]): CoinMeta[] {
  const seen = new Set<string>();
  const picked: CoinMeta[] = [];
  for (const v of list) {
    const coin = asCoinMeta(v);
    if (coin && !seen.has(coin.id)) {
      seen.add(coin.id);
      picked.push(coin);
    }
  }
  return picked.length > 0 ? picked : MAJOR_COINS;
}

function loadTrackedCoins(): void {
  if (!db) return;
  const raw = getSetting(TRACKED_COINS_KEY, db);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) trackedCoins = resolveTrackedCoins(parsed);
  } catch {
    /* keep defaults on malformed settings */
  }
}

function setTrackedCoins(list: unknown[]): CoinMeta[] {
  trackedCoins = resolveTrackedCoins(list);
  if (db) setSetting(TRACKED_COINS_KEY, JSON.stringify(trackedCoins), db);
  marketCache = null;
  longTermCache = null;
  return trackedCoins;
}

/** The full Coinbase-vetted universe as a coin catalog (the search/picker list). */
let assetCatalog: ReturnType<typeof createCoinbaseAssetCatalog> | null = null;
let fullCatalogCache: { coins: CoinMeta[]; at: number } | null = null;
const CATALOG_TTL_MS = 60 * 60 * 1000;

/**
 * The catalog the picker searches: the curated majors (which keep their
 * CoinGecko ids for pricing/history) followed by every other Coinbase-vetted
 * USD coin (mapped to a Coinbase-priced `custom` entry, deduped by symbol).
 * Cached an hour; falls back to the static catalog if Coinbase is unreachable.
 */
async function getFullCatalog(): Promise<CoinMeta[]> {
  if (fullCatalogCache && Date.now() - fullCatalogCache.at < CATALOG_TTL_MS)
    return fullCatalogCache.coins;
  if (!assetCatalog) return COIN_CATALOG;
  const universe = await assetCatalog.page(0, 1000);
  if (universe.length === 0) return fullCatalogCache?.coins ?? COIN_CATALOG;

  const knownBySymbol = new Map(COIN_CATALOG.map((c) => [c.symbol.toUpperCase(), c]));
  const seenIds = new Set(COIN_CATALOG.map((c) => c.id));
  const extras: CoinMeta[] = [];
  for (const a of universe) {
    if (knownBySymbol.has(a.symbol.toUpperCase())) continue; // already curated (keeps CoinGecko id)
    if (seenIds.has(a.id)) continue;
    seenIds.add(a.id);
    extras.push({ id: a.id, symbol: a.symbol, name: a.name, kind: 'custom' });
  }
  extras.sort((x, y) => x.symbol.localeCompare(y.symbol));

  const coins = [...COIN_CATALOG, ...extras];
  fullCatalogCache = { coins, at: Date.now() };
  return coins;
}

// ---------------------------------------------------------------------------
// User settings (persisted in app_settings, seeded from config)
// ---------------------------------------------------------------------------

let appConfig: Config | null = null;
let userSettings: UserSettings | null = null;
const USER_SETTINGS_KEY = 'user_settings';
const COST_BASIS_METHODS: UserSettings['costBasisMethod'][] = ['fifo', 'lifo', 'hifo', 'average'];

function defaultUserSettings(config: Config): UserSettings {
  return {
    baseCurrency: config.baseCurrency,
    costBasisMethod: config.costBasisMethod,
    rebalanceBandPct: config.rebalanceBandPct,
    coinbasePrimary: config.dataSource.coinbasePrimary,
    coinGeckoFallback: config.dataSource.coinGeckoFallback,
    iznobSwearing: true,
    cashYieldAprPct: 0,
    taxShortTermPct: 24,
    taxLongTermPct: 15,
    venueCostProfile: DEFAULT_VENUE_COST_PROFILE,
  };
}

function loadUserSettings(config: Config): UserSettings {
  const defaults = defaultUserSettings(config);
  if (!db) return defaults;
  const raw = getSetting(USER_SETTINGS_KEY, db);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      ...defaults,
      ...parsed,
      venueCostProfile: resolveVenueCostProfile(parsed.venueCostProfile ?? defaults.venueCostProfile),
    };
  } catch {
    return defaults;
  }
}

function currentSettings(): UserSettings {
  return userSettings ?? defaultUserSettings(appConfig ?? defaultConfig);
}

/** Validate + narrow an inbound patch to the settings we accept. */
function sanitizeSettingsPatch(patch: Partial<UserSettings>): Partial<UserSettings> {
  const out: Partial<UserSettings> = {};
  if (typeof patch.baseCurrency === 'string' && patch.baseCurrency.trim())
    out.baseCurrency = patch.baseCurrency.trim().toUpperCase();
  if (patch.costBasisMethod && COST_BASIS_METHODS.includes(patch.costBasisMethod))
    out.costBasisMethod = patch.costBasisMethod;
  if (typeof patch.rebalanceBandPct === 'number' && patch.rebalanceBandPct > 0)
    out.rebalanceBandPct = patch.rebalanceBandPct;
  if (typeof patch.coinbasePrimary === 'boolean') out.coinbasePrimary = patch.coinbasePrimary;
  if (typeof patch.coinGeckoFallback === 'boolean') out.coinGeckoFallback = patch.coinGeckoFallback;
  if (typeof patch.iznobSwearing === 'boolean') out.iznobSwearing = patch.iznobSwearing;
  if (typeof patch.cashYieldAprPct === 'number' && Number.isFinite(patch.cashYieldAprPct))
    out.cashYieldAprPct = Math.max(0, Math.min(12, patch.cashYieldAprPct));
  if (typeof patch.taxShortTermPct === 'number' && Number.isFinite(patch.taxShortTermPct))
    out.taxShortTermPct = Math.max(0, Math.min(60, patch.taxShortTermPct));
  if (typeof patch.taxLongTermPct === 'number' && Number.isFinite(patch.taxLongTermPct))
    out.taxLongTermPct = Math.max(0, Math.min(60, patch.taxLongTermPct));
  if (patch.venueCostProfile) out.venueCostProfile = resolveVenueCostProfile(patch.venueCostProfile);
  return out;
}

function saveUserSettings(patch: Partial<UserSettings>): UserSettings {
  userSettings = { ...currentSettings(), ...sanitizeSettingsPatch(patch) };
  if (db) setSetting(USER_SETTINGS_KEY, JSON.stringify(userSettings), db);
  return userSettings;
}

// ---------------------------------------------------------------------------
// App info + local data backup/restore
// ---------------------------------------------------------------------------

function reloadRuntimeStateFromDb(): void {
  trackedCoins = MAJOR_COINS;
  loadTrackedCoins();
  userSettings = loadUserSettings(appConfig ?? defaultConfig);
  marketCache = null;
  longTermCache = null;
  fullCatalogCache = null;
}

function getAppInfo(): AppInfoView {
  const version = app.getVersion();
  return {
    version,
    productName: app.getName(),
    buildChannel: BUILD_CHANNEL,
    experimental: BUILD_CHANNEL === 'lab',
    databasePath: activeDbPath ?? '',
    userDataPath: app.getPath('userData'),
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    launchAtLogin: app.getLoginItemSettings().openAtLogin,
    latestReleaseUrl: 'https://github.com/kokin-blip/kokin-trading-framework/releases/latest',
    installHelpUrl: `https://github.com/kokin-blip/kokin-trading-framework/releases/download/v${version}/INSTALL.md`,
    liveTradingEnabled: false,
    walletsEnabled: activeWalletId !== null,
    justMigratedToMainWallet,
  };
}

function setLaunchAtLogin(enabled: boolean): AppInfoView {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    openAsHidden: true,
  });
  return getAppInfo();
}

async function backupData(): Promise<DataOperationResult> {
  if (!db) return { ok: false, error: 'Database is not open.' };
  const stamp = new Date().toISOString().slice(0, 10);
  const options: SaveDialogOptions = {
    title: 'Back up kokincrypto data',
    defaultPath: join(app.getPath('documents'), `kokincrypto-backup-${stamp}.db`),
    filters: [{ name: 'SQLite database', extensions: ['db'] }],
  };
  const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  if (res.canceled || !res.filePath) return { ok: false, error: 'Backup cancelled.' };
  try {
    await db.backup(res.filePath);
    return { ok: true, path: res.filePath };
  } catch (e) {
    return { ok: false, path: res.filePath, error: e instanceof Error ? e.message : 'Backup failed.' };
  }
}

async function restoreData(): Promise<DataOperationResult> {
  if (!activeDbPath) return { ok: false, error: 'Database path is not available.' };
  const options: OpenDialogOptions = {
    title: 'Restore kokincrypto data',
    properties: ['openFile'],
    filters: [{ name: 'SQLite database backup', extensions: ['db', 'sqlite', 'sqlite3'] }],
  };
  const res = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  const picked = res.filePaths[0];
  if (res.canceled || !picked) return { ok: false, error: 'Restore cancelled.' };

  const tmp = `${activeDbPath}.restore-check`;
  try {
    copyFileSync(picked, tmp);
    const trial = openDatabase(tmp);
    trial.close();

    db?.close();
    copyFileSync(tmp, activeDbPath);
    db = openDatabase(activeDbPath);
    reloadRuntimeStateFromDb();
    return { ok: true, path: picked };
  } catch (e) {
    try {
      if (db === null) db = openDatabase(activeDbPath);
      reloadRuntimeStateFromDb();
    } catch {
      /* surface the original restore error below */
    }
    return { ok: false, path: picked, error: e instanceof Error ? e.message : 'Restore failed.' };
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function revealDataFolder(): Promise<DataOperationResult> {
  const target = activeDbPath ?? app.getPath('userData');
  if (activeDbPath) {
    shell.showItemInFolder(activeDbPath);
    return { ok: true, path: activeDbPath };
  }
  const error = await shell.openPath(target);
  return error ? { ok: false, path: target, error } : { ok: true, path: target };
}

function allowedSupportUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (url.hostname !== 'github.com') return null;
    if (!url.pathname.startsWith('/kokin-blip/kokin-trading-framework/releases')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function openExternalUrl(raw: string): Promise<DataOperationResult> {
  const url = allowedSupportUrl(raw);
  if (!url) return { ok: false, error: 'That support link is not allowlisted.' };
  await shell.openExternal(url);
  return { ok: true, path: url };
}

function openHttpUrl(raw: string): void {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') void shell.openExternal(url.toString());
  } catch {
    /* ignore malformed renderer links */
  }
}

function testNotification(): DataOperationResult {
  if (!Notification.isSupported()) return { ok: false, error: 'Native notifications are not supported on this system.' };
  new Notification({
    title: 'kokincrypto test notification',
    body: 'Notifications are working. LIVE trading is still disabled.',
  }).show();
  return { ok: true };
}

async function resolveImportAsset(symbol: string): Promise<AssetRef | null> {
  const matches = await searchCatalog(symbol);
  const upper = symbol.toUpperCase();
  return matches.find((a) => a.symbol.toUpperCase() === upper) ?? null;
}

async function importPortfolioCsv(): Promise<CsvImportResult> {
  const dbRef = db;
  if (!dbRef) return { ok: false, importedLots: 0, importedDisposals: 0, skipped: [], error: 'Database is not open.' };
  const options: OpenDialogOptions = {
    title: 'Import portfolio CSV',
    properties: ['openFile'],
    filters: [{ name: 'CSV files', extensions: ['csv'] }],
  };
  const picked = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  const path = picked.filePaths[0];
  if (picked.canceled || !path) {
    return { ok: false, importedLots: 0, importedDisposals: 0, skipped: [], error: 'Import cancelled.' };
  }

  const parsed = parsePortfolioCsv(readFileSync(path, 'utf8'));
  const skipped = [...parsed.skipped];
  const newLots: TaxLot[] = [];
  const newDisposals: Disposal[] = [];
  const deletedLotIds = new Set<string>();
  let openLots = listTaxLots(dbRef, true);

  for (const row of parsed.trades) {
    const asset = await resolveImportAsset(row.symbol);
    if (!asset) {
      skipped.push({ rowNumber: row.rowNumber, reason: `Unknown or unsupported asset symbol: ${row.symbol}.` });
      continue;
    }
    if (row.action === 'buy') {
      const lot: TaxLot = {
        id: randomUUID(),
        asset,
        quantity: row.quantity,
        remaining: row.quantity,
        costUsd: row.usd,
        acquiredAt: row.dateMs,
        source: 'manual',
        externalId: `csv:${row.rowNumber}`,
      };
      newLots.push(lot);
      openLots.push(lot);
      continue;
    }

    const result = disposeLots(
      openLots,
      asset.id,
      row.quantity,
      row.usd,
      currentSettings().costBasisMethod,
      row.dateMs,
    );
    if (result.shortfall > 0) {
      skipped.push({
        rowNumber: row.rowNumber,
        reason: `Sell exceeded open ${asset.symbol} lots by ${result.shortfall}. Imported the covered portion only.`,
      });
    }
    const beforeIds = new Set(openLots.filter((l) => l.asset.id === asset.id).map((l) => l.id));
    const afterIds = new Set(result.updatedLots.filter((l) => l.asset.id === asset.id).map((l) => l.id));
    for (const id of beforeIds) {
      if (!afterIds.has(id)) deletedLotIds.add(id);
    }
    openLots = result.updatedLots;
    newDisposals.push(...result.disposals.map((d) => ({ ...d, id: `${d.id}-csv-${row.rowNumber}` })));
  }

  const persist = dbRef.transaction(() => {
    for (const id of deletedLotIds) deleteTaxLot(id, dbRef);
    saveTaxLots(openLots, dbRef);
    insertDisposals(newDisposals, dbRef);
  });
  persist();
  void recordSnapshot();
  return {
    ok: true,
    importedLots: newLots.length,
    importedDisposals: newDisposals.length,
    skipped,
    path,
  };
}

function csvCell(v: string | number | null): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function lotsToCsv(lots: TaxLot[]): string {
  const lines = ['Asset,Symbol,Quantity,Remaining,Cost Basis (USD),Acquired,Source'];
  for (const l of lots) {
    lines.push(
      [
        csvCell(l.asset.name),
        csvCell(l.asset.symbol),
        csvCell(l.quantity),
        csvCell(l.remaining),
        csvCell(l.costUsd.toFixed(2)),
        csvCell(new Date(l.acquiredAt).toISOString().slice(0, 10)),
        csvCell(l.source),
      ].join(','),
    );
  }
  return lines.join('\n');
}

function harvestToCsv(view: HarvestView): string {
  const lines = ['Asset,Symbol,Quantity,Current Value (USD),Cost Basis (USD),Unrealized Loss (USD),Long-Term Loss (USD),Short-Term Loss (USD)'];
  for (const o of view.opportunities) {
    lines.push(
      [
        csvCell(o.asset.name),
        csvCell(o.asset.symbol),
        csvCell(o.quantity),
        csvCell(o.marketValueUsd.toFixed(2)),
        csvCell(o.costBasisUsd.toFixed(2)),
        csvCell(o.unrealizedLossUsd.toFixed(2)),
        csvCell(o.longTermLossUsd.toFixed(2)),
        csvCell(o.shortTermLossUsd.toFixed(2)),
      ].join(','),
    );
  }
  return lines.join('\n');
}

async function exportTaxPacket(): Promise<DataOperationResult> {
  if (!db) return { ok: false, error: 'Database is not open.' };
  const options: OpenDialogOptions = {
    title: 'Choose a folder for the tax packet',
    properties: ['openDirectory', 'createDirectory'],
  };
  const picked = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  const parent = picked.filePaths[0];
  if (picked.canceled || !parent) return { ok: false, error: 'Export cancelled.' };
  try {
    const dir = join(parent, `kokincrypto-tax-packet-${new Date().toISOString().slice(0, 10)}`);
    mkdirSync(dir, { recursive: true });
    const disposals = listDisposals(db);
    const lots = listTaxLots(db, false);
    const harvest = await getHarvestView();
    writeFileSync(join(dir, 'disposals.csv'), disposalsToCsv(disposals), 'utf8');
    writeFileSync(join(dir, 'tax-lots.csv'), lotsToCsv(lots), 'utf8');
    writeFileSync(join(dir, 'harvest-opportunities.csv'), harvestToCsv(harvest), 'utf8');
    writeFileSync(
      join(dir, 'settings-summary.txt'),
      [
        `kokincrypto ${app.getVersion()}`,
        `Generated: ${new Date().toISOString()}`,
        `Cost-basis method: ${currentSettings().costBasisMethod.toUpperCase()}`,
        `Short-term rate assumption: ${currentSettings().taxShortTermPct}%`,
        `Long-term rate assumption: ${currentSettings().taxLongTermPct}%`,
        '',
        'This packet is an export from local app data. It is not tax advice and it does not file anything.',
      ].join('\n'),
      'utf8',
    );
    return { ok: true, path: dir };
  } catch (e) {
    return { ok: false, path: parent, error: e instanceof Error ? e.message : 'Tax packet export failed.' };
  }
}

// ---------------------------------------------------------------------------
// Market data (cached, free/keyless — Coinbase primary, CoinGecko fallback)
// ---------------------------------------------------------------------------

/**
 * Cached prices for the tracked coins. CoinGecko first; then Coinbase fills in
 * any coin CoinGecko didn't price (per-coin, not all-or-nothing) — so a coin
 * that's on Coinbase but unmapped in CoinGecko still gets a live price.
 */
async function getMarketPrices(): Promise<MajorCoin[]> {
  if (marketCache && Date.now() - marketCache.at < MARKET_TTL_MS) return marketCache.coins;
  if (!marketHttp) return marketCache?.coins ?? [];
  let coins = await fetchMajorCoins(marketHttp, trackedCoins);
  const priced = new Set(coins.map((c) => c.id));
  const missing = trackedCoins.filter((c) => !priced.has(c.id));
  if (missing.length > 0 && coinbaseHttp) {
    const cb = await fetchCoinbaseSpot(coinbaseHttp, missing);
    if (cb.length > 0) coins = [...coins, ...cb];
  }
  if (coins.length > 0) marketCache = { coins, at: Date.now() };
  return marketCache?.coins ?? [];
}

let fearGreedCache: { value: FearGreed; at: number } | null = null;
const FEAR_GREED_TTL_MS = 10 * 60_000;
async function getFearGreed(): Promise<FearGreed | null> {
  if (fearGreedCache && Date.now() - fearGreedCache.at < FEAR_GREED_TTL_MS)
    return fearGreedCache.value;
  if (!fngHttp) return fearGreedCache?.value ?? null;
  const value = await fetchFearGreed(fngHttp);
  if (value) fearGreedCache = { value, at: Date.now() };
  return fearGreedCache?.value ?? null;
}

const unlockCache = new Map<string, { value: TokenUnlock | null; at: number }>();
const UNLOCK_TTL_MS = 6 * 60 * 60 * 1000;
async function getUnlockCached(coin: CoinMeta): Promise<TokenUnlock | null> {
  const c = unlockCache.get(coin.id);
  if (c && Date.now() - c.at < UNLOCK_TTL_MS) return c.value;
  if (!unlockHttp) return c?.value ?? null;
  const value = await fetchUnlock(unlockHttp, coin);
  unlockCache.set(coin.id, { value, at: Date.now() });
  return value;
}

let marketsCache: { rows: MarketCoinRow[]; at: number } | null = null;
const MARKETS_TTL_MS = 2 * 60_000;
async function getMarkets(): Promise<MarketCoinRow[]> {
  if (marketsCache && Date.now() - marketsCache.at < MARKETS_TTL_MS) return marketsCache.rows;
  if (!marketHttp && !coinbaseHttp) return marketsCache?.rows ?? [];
  // Coinbase = the spine (Coinbase-tradeable universe + live price + 24h change);
  // CoinGecko overlays mcap/7d/ATH/icons and is the full fallback if Coinbase is
  // down. Fetched in parallel; both degrade to [].
  const [cb, cg] = await Promise.all([
    coinbaseHttp ? fetchCoinbaseMarkets(coinbaseHttp) : Promise.resolve([]),
    marketHttp ? fetchMarkets(marketHttp, 250) : Promise.resolve([]),
  ]);
  const rows = cb.length > 0 ? mergeMarkets(cb, cg) : cg;
  if (rows.length > 0) marketsCache = { rows, at: Date.now() };
  return marketsCache?.rows ?? [];
}

let trendingCache: { coins: TrendingCoin[]; at: number } | null = null;
const TRENDING_TTL_MS = 5 * 60_000;
async function getTrending(): Promise<TrendingCoin[]> {
  if (trendingCache && Date.now() - trendingCache.at < TRENDING_TTL_MS) return trendingCache.coins;
  if (!marketHttp) return trendingCache?.coins ?? [];
  const coins = await fetchTrending(marketHttp);
  if (coins.length > 0) trendingCache = { coins, at: Date.now() };
  return trendingCache?.coins ?? [];
}

let yieldsCache: { value: Record<string, CoinYield>; at: number } | null = null;
const YIELDS_TTL_MS = 60 * 60_000;
async function getYields(): Promise<Record<string, CoinYield>> {
  if (yieldsCache && Date.now() - yieldsCache.at < YIELDS_TTL_MS) return yieldsCache.value;
  if (!yieldsHttp) return yieldsCache?.value ?? {};
  const value = await fetchYields(yieldsHttp);
  if (Object.keys(value).length > 0) yieldsCache = { value, at: Date.now() };
  return yieldsCache?.value ?? {};
}

async function getDcaPlan(
  coinId: string,
  contribUsd: number,
  everyNDays: number,
): Promise<DcaResult | null> {
  const coin: CoinMeta = COIN_CATALOG.find((c) => c.id === coinId) ??
    trackedCoins.find((c) => c.id === coinId) ?? {
      id: coinId,
      symbol: coinId.toUpperCase(),
      name: coinId,
      kind: 'custom',
    };
  const closes = await getClosesCached(coin);
  return dcaBacktest(closes, contribUsd, everyNDays);
}

// ---------------------------------------------------------------------------
// Portfolio (derived from the tax-lot ledger, priced live)
// ---------------------------------------------------------------------------

/** Narrow an inbound (IPC) value into a trusted AssetRef, or drop it. */
function sanitizeAssetRef(v: unknown): AssetRef | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  return {
    id: r.id.trim(),
    symbol: typeof r.symbol === 'string' && r.symbol.trim() ? r.symbol.trim() : r.id.trim(),
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : r.id.trim(),
    coinbaseProductId: typeof r.coinbaseProductId === 'string' ? r.coinbaseProductId : null,
    coingeckoId: typeof r.coingeckoId === 'string' ? r.coingeckoId : null,
  };
}

/** A curated major → AssetRef (canonical id = the Coinbase base / uppercase symbol). */
function coinMetaToAssetRef(c: CoinMeta): AssetRef {
  return {
    id: c.symbol.toUpperCase(),
    symbol: c.symbol.toUpperCase(),
    name: c.name,
    coinbaseProductId: coinbaseProduct(c),
    coingeckoId: c.kind === 'custom' ? null : c.id,
  };
}

/** Backfill a catalog AssetRef's CoinGecko id from the curated majors (by symbol). */
function enrichAssetRef(a: AssetRef): AssetRef {
  if (a.coingeckoId) return a;
  const curated = COIN_CATALOG.find(
    (c) => c.kind !== 'custom' && c.symbol.toUpperCase() === a.symbol.toUpperCase(),
  );
  return curated ? { ...a, coingeckoId: curated.id } : a;
}

/** Search the Coinbase-vetted universe; degrade to the curated majors offline. */
async function searchCatalog(query: string): Promise<AssetRef[]> {
  const q = typeof query === 'string' ? query.trim() : '';
  if (!q) return [];
  const remote = assetCatalog ? (await assetCatalog.search(q, 25)).map(enrichAssetRef) : [];
  if (remote.length > 0) return remote;
  const lc = q.toLowerCase();
  return COIN_CATALOG.filter(
    (c) => c.symbol.toLowerCase().includes(lc) || c.name.toLowerCase().includes(lc),
  )
    .slice(0, 25)
    .map(coinMetaToAssetRef);
}

/**
 * Build the price source for a set of assets, honoring the user's data-source
 * prefs. Coinbase covers the whole universe; CoinGecko is the optional fallback.
 */
function buildPriceSource(assets: AssetRef[]): PriceSource | null {
  const registry: AssetRegistry = {};
  for (const a of assets) registry[a.id] = a;
  const s = currentSettings();
  const cb = coinbaseHttp ? createCoinbasePriceSource(coinbaseHttp, registry) : null;
  const cg = marketHttp ? createCoinGeckoPriceSource(marketHttp, registry) : null;
  if (s.coinbasePrimary) {
    if (!cb) return cg;
    return cg && s.coinGeckoFallback ? withFallback(cb, cg) : cb;
  }
  if (!cg) return cb;
  return cb ? withFallback(cg, cb) : cg;
}

/** Live USD spot for the given assets, keyed by canonical `AssetRef.id`. */
async function priceAssets(assets: AssetRef[]): Promise<Record<string, number | undefined>> {
  if (assets.length === 0) return {};
  // Backfill a CoinGecko id for any major missing one (e.g. lots saved from the
  // catalog) so the CoinGecko price fallback actually works for them.
  const enriched = assets.map(enrichAssetRef);
  const source = buildPriceSource(enriched);
  if (!source) return {};
  const ids = [...new Set(enriched.map((a) => a.id))];
  return source.spot(ids);
}

/** Collapse open lots into the valued portfolio view (priced live). */
function summarizePortfolio(holdings: Holding[], asOf: number): PortfolioView {
  let totalValueUsd = 0;
  let totalCostUsd = 0;
  let pricedCostUsd = 0;
  let totalUnrealizedPnlUsd = 0;
  let unpriced = 0;
  for (const h of holdings) {
    const cost = h.avgCostUsd * h.quantity;
    totalCostUsd += cost;
    if (h.valueUsd === null || h.unrealizedPnlUsd === null) {
      unpriced++;
      continue;
    }
    totalValueUsd += h.valueUsd;
    pricedCostUsd += cost;
    totalUnrealizedPnlUsd += h.unrealizedPnlUsd;
  }
  const totalUnrealizedPnlPct =
    pricedCostUsd > 0 ? (totalUnrealizedPnlUsd / pricedCostUsd) * 100 : null;
  return {
    holdings,
    totalValueUsd,
    totalCostUsd,
    totalUnrealizedPnlUsd,
    totalUnrealizedPnlPct,
    unpriced,
    asOf,
  };
}

/** Open lots → live-priced {@link Holding}s. Shared by the portfolio + allocation views. */
async function pricedHoldings(): Promise<Holding[]> {
  if (!db) return [];
  const openLots = listTaxLots(db, true);
  const assets = [...new Map(openLots.map((l) => [l.asset.id, l.asset])).values()];
  const prices = await priceAssets(assets);
  return holdingsFromLots(openLots, prices);
}

async function getPortfolioView(): Promise<PortfolioView> {
  return summarizePortfolio(await pricedHoldings(), Date.now());
}

/** Add one lot (an acquisition) from a sanitized input; returns the new view. */
async function addLot(input: AddLotInput): Promise<PortfolioView> {
  const asset = input ? sanitizeAssetRef(input.asset) : null;
  const quantity = Number(input?.quantity);
  if (db && asset && Number.isFinite(quantity) && quantity > 0) {
    const acquiredAt =
      typeof input.acquiredAt === 'number' && Number.isFinite(input.acquiredAt)
        ? input.acquiredAt
        : Date.now();
    const lot: TaxLot = {
      id: randomUUID(),
      asset,
      quantity,
      remaining: quantity,
      costUsd: Math.max(0, Number(input.costUsd) || 0),
      acquiredAt,
      source: 'manual',
      externalId: null,
    };
    upsertTaxLot(lot, db);
    void recordSnapshot();
  }
  return getPortfolioView();
}

/** The open lots for one asset, newest first (the drill-down view). */
function listAssetLots(assetId: string): TaxLot[] {
  if (!db || typeof assetId !== 'string') return [];
  return listTaxLots(db, true)
    .filter((l) => l.asset.id === assetId)
    .sort((a, b) => b.acquiredAt - a.acquiredAt);
}

/** Remove one lot by id; returns the recomputed view. */
async function removeLot(lotId: string): Promise<PortfolioView> {
  if (db && typeof lotId === 'string') {
    deleteTaxLot(lotId, db);
    void recordSnapshot();
  }
  return getPortfolioView();
}

/** Remove an entire position (all of an asset's lots); returns the recomputed view. */
async function removeAsset(assetId: string): Promise<PortfolioView> {
  if (db && typeof assetId === 'string') {
    for (const l of listTaxLots(db, false)) {
      if (l.asset.id === assetId) deleteTaxLot(l.id, db);
    }
    void recordSnapshot();
  }
  return getPortfolioView();
}

/**
 * Held assets with their 24h move + live value, biggest absolute move first —
 * the dashboard movers strip. Coinbase `/stats` carries both spot and 24h change.
 */
async function getDashboardMovers(): Promise<DashboardMover[]> {
  if (!db || !coinbaseHttp) return [];
  const byAsset = new Map<string, { asset: AssetRef; qty: number }>();
  for (const l of listTaxLots(db, true)) {
    const e = byAsset.get(l.asset.id) ?? { asset: l.asset, qty: 0 };
    e.qty += l.remaining;
    byAsset.set(l.asset.id, e);
  }
  if (byAsset.size === 0) return [];
  const coins: CoinMeta[] = [...byAsset.values()].map(({ asset }) => ({
    id: asset.id,
    symbol: asset.symbol,
    name: asset.name,
    kind: 'custom',
  }));
  const spots = await fetchCoinbaseSpot(coinbaseHttp, coins);
  const spotById = new Map(spots.map((s) => [s.id, s]));
  const movers: DashboardMover[] = [...byAsset.values()].map(({ asset, qty }) => {
    const s = spotById.get(asset.id);
    const priceUsd = s ? s.priceUsd : null;
    return {
      assetId: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      priceUsd,
      change24hPct: s ? s.change24hPct : null,
      valueUsd: priceUsd !== null ? qty * priceUsd : null,
    };
  });
  movers.sort((x, y) => Math.abs(y.change24hPct ?? 0) - Math.abs(x.change24hPct ?? 0));
  return movers;
}

// ---------------------------------------------------------------------------
// Performance history — forward-only daily value snapshots. We can't reconstruct
// what the portfolio was worth before the app first valued it, so this records a
// snapshot on launch and after every ledger mutation; the Performance view then
// summarizes the series (value over time, growth-vs-contributions, drawdown, TWR).
// ---------------------------------------------------------------------------

/**
 * Record one daily snapshot of the current portfolio (value + cost + cumulative
 * realized P&L). Keyed to the day, so repeated calls within a day just refresh
 * today's point. Best-effort: never throws into a caller's mutation flow.
 */
async function recordSnapshot(): Promise<void> {
  if (!db) return;
  try {
    const view = await getPortfolioView();
    const realized = summarizeDisposals(listDisposals(db), Date.now()).allTimeRealizedUsd;
    upsertPortfolioSnapshot(
      {
        at: Date.now(),
        valueUsd: view.totalValueUsd,
        costUsd: view.totalCostUsd,
        realizedPnlUsd: realized,
      },
      db,
    );
  } catch {
    /* a snapshot is best-effort telemetry; never break the action that triggered it */
  }
}

/** Portfolio value-over-time history + performance metrics. */
function getPerformanceView(): PerformanceSummary {
  return summarizePerformance(db ? listPortfolioSnapshots(db) : []);
}

// ---------------------------------------------------------------------------
// Allocation & rebalance (actual vs target weights, estimate-only plan)
// ---------------------------------------------------------------------------

/**
 * The allocation view: actual-vs-target weights + an estimate-only rebalance
 * plan. The rebalance band is sourced from user Settings (the single place the
 * user edits it), not the policy's stored band.
 */
async function getAllocationView(): Promise<AllocationView> {
  const asOf = Date.now();
  const band = currentSettings().rebalanceBandPct;
  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: band };
  const policy: AllocationPolicy = { targets: stored.targets, rebalanceBandPct: band };
  const holdings = await pricedHoldings();
  return {
    allocation: computeAllocation(holdings, asOf, policy),
    plan: computeRebalancePlan(holdings, policy, asOf),
    policy,
  };
}

/**
 * An algorithm-suggested target mix over the CURRENT holdings. Four methods:
 *   - `market_cap`  — cap-weighted ("mirror the market"), the default.
 *   - `equal_weight`— even split (and the graceful fallback when data is missing).
 *   - `inverse_vol` — RISK budgeting: weight ∝ 1/σ off free daily closes.
 *   - `hrp`         — Hierarchical Risk Parity: diversify across correlation clusters.
 * Risk methods that lack enough overlapping history fall back to market-cap/equal and
 * flag `fellBack`. A suggestion only — the user tweaks before saving; nothing executes.
 */
async function getSuggestedTargets(method: AllocationMethod = 'market_cap'): Promise<SuggestedTargets> {
  // Stablecoins are cash, not positions — never suggest allocating INTO them
  // (inverse-vol/HRP would otherwise pour everything into a ~0-vol asset).
  const assets = (await pricedHoldings())
    .map((h) => h.asset)
    .filter((a) => !isStablecoin(a));
  if (assets.length === 0) return { targets: [], method: 'equal_weight' };

  const equalWeight = (): SuggestedTargets => {
    const w = 1 / assets.length;
    return { method: 'equal_weight', targets: assets.map((a) => ({ assetId: a.id, weight: w })) };
  };

  const marketCap = async (): Promise<SuggestedTargets | null> => {
    const capByGecko = new Map<string, number>();
    const capBySymbol = new Map<string, number>();
    for (const m of await getMarkets()) {
      if (m.marketCap && m.marketCap > 0) {
        capByGecko.set(m.id, m.marketCap);
        capBySymbol.set(m.symbol.toUpperCase(), m.marketCap);
      }
    }
    const caps = assets.map((a) => {
      const byId = a.coingeckoId ? capByGecko.get(a.coingeckoId) : undefined;
      return byId ?? capBySymbol.get(a.symbol.toUpperCase()) ?? null;
    });
    const total = caps.reduce<number>((s, c) => s + (c ?? 0), 0);
    if (caps.every((c) => c !== null && c > 0) && total > 0) {
      return {
        method: 'market_cap',
        targets: assets.map((a, i) => ({ assetId: a.id, weight: (caps[i] ?? 0) / total })),
      };
    }
    return null;
  };

  // Risk methods: assemble aligned daily closes per asset, then weight by risk.
  if (method === 'inverse_vol' || method === 'hrp') {
    const closes = await Promise.all(
      assets.map((a) => {
        const e = enrichAssetRef(a);
        const coin: CoinMeta = { id: e.coingeckoId ?? e.id, symbol: e.symbol, name: e.name, kind: 'custom' };
        return getClosesCached(coin).catch(() => [] as number[]);
      }),
    );
    const weights = riskBudgetWeights(closes, method);
    if (weights) {
      return { method, targets: assets.map((a, i) => ({ assetId: a.id, weight: weights[i]! })) };
    }
    // Not enough overlapping history → fall back, but say so.
    const fb = (await marketCap()) ?? equalWeight();
    return { ...fb, fellBack: true };
  }

  if (method === 'equal_weight') return equalWeight();
  // Default: market cap, with equal-weight fallback when caps are unknown.
  return (await marketCap()) ?? equalWeight();
}

/** Replace the saved target weights (band tracks Settings); returns the new view. */
async function saveAllocationTargets(targets: AllocationTargetInput[]): Promise<AllocationView> {
  if (db && Array.isArray(targets)) {
    const clean = targets
      .filter(
        (t): t is AllocationTargetInput =>
          !!t && typeof t.assetId === 'string' && Number.isFinite(t.weight) && t.weight > 0,
      )
      .map((t) => ({ assetId: t.assetId, weight: t.weight }));
    saveAllocationPolicy({ targets: clean, rebalanceBandPct: currentSettings().rebalanceBandPct }, db);
  }
  return getAllocationView();
}

// ---------------------------------------------------------------------------
// Tax / disposals (record sales → realized P&L ledger)
// ---------------------------------------------------------------------------

/** The disposals ledger + realized-P&L summary (YTD/all-time, short/long split). */
function getTaxView(): TaxView {
  const disposals = db ? listDisposals(db) : [];
  return { disposals, summary: summarizeDisposals(disposals, Date.now()) };
}

/**
 * Record a sale: run the cost-basis engine over the open lots (method from
 * Settings), then persist the aftermath in ONE transaction — drop fully-consumed
 * lots, upsert reduced ones, insert the disposals. Reports any uncovered
 * quantity (sold more than held) so the UI can warn.
 */
async function recordSale(input: RecordSaleInput): Promise<RecordSaleResult> {
  let shortfall = 0;
  const dbRef = db;
  if (dbRef && input && typeof input.assetId === 'string') {
    const quantity = Number(input.quantity);
    const proceedsUsd = Math.max(0, Number(input.proceedsUsd) || 0);
    if (Number.isFinite(quantity) && quantity > 0) {
      const disposedAt =
        typeof input.disposedAt === 'number' && Number.isFinite(input.disposedAt)
          ? input.disposedAt
          : Date.now();
      const openLots = listTaxLots(dbRef, true);
      const result = disposeLots(
        openLots,
        input.assetId,
        quantity,
        proceedsUsd,
        currentSettings().costBasisMethod,
        disposedAt,
      );
      shortfall = result.shortfall;
      const survivors = result.updatedLots.filter((l) => l.asset.id === input.assetId);
      const afterIds = new Set(survivors.map((l) => l.id));
      const persist = dbRef.transaction(() => {
        for (const l of openLots) {
          if (l.asset.id === input.assetId && !afterIds.has(l.id)) deleteTaxLot(l.id, dbRef);
        }
        saveTaxLots(survivors, dbRef);
        insertDisposals(result.disposals, dbRef);
      });
      persist();
      void recordSnapshot();
    }
  }
  return { taxView: getTaxView(), portfolio: await getPortfolioView(), shortfall };
}

/**
 * Undo a mistakenly-recorded manual sale: remove the disposal AND restore the
 * sold quantity to holdings (a disposal only records consumed units, so this can't
 * conjure coins). Manual-only — Coinbase-synced disposals are owned by sync and
 * would return on the next Coinbase import, so we don't touch them here.
 */
async function deleteDisposal(id: string): Promise<RecordSaleResult> {
  const dbRef = db;
  if (dbRef && typeof id === 'string') {
    const target = listDisposals(dbRef).find((d) => d.id === id);
    if (target && target.source === 'manual') {
      const restored = lotFromReversedDisposal(target, randomUUID());
      const persist = dbRef.transaction(() => {
        deleteDisposalRow(id, dbRef);
        upsertTaxLot(restored, dbRef);
      });
      persist();
      void recordSnapshot();
    }
  }
  return { taxView: getTaxView(), portfolio: await getPortfolioView(), shortfall: 0 };
}

/**
 * Tax-loss harvesting opportunities: the open lots currently at an unrealized
 * loss, priced live. Information only — does not account for wash-sale rules or
 * place any trades.
 */
async function getHarvestView(): Promise<HarvestView> {
  if (!db) {
    return { opportunities: [], totalHarvestableLossUsd: 0, totalLongTermLossUsd: 0, totalShortTermLossUsd: 0, asOf: Date.now() };
  }
  const openLots = listTaxLots(db, true);
  const assets = [...new Map(openLots.map((l) => [l.asset.id, l.asset])).values()];
  const prices = await priceAssets(assets);
  return { ...harvestOpportunities(openLots, prices, Date.now()), asOf: Date.now() };
}

/**
 * Export the disposals ledger to a CSV file via a native save dialog. Filters to
 * a calendar `year` when given. Returns early (no dialog) when there's nothing to
 * export; surfaces a cancel/error without throwing.
 */
async function exportTaxCsv(year?: number): Promise<ExportResult> {
  if (!db) return { ok: false, count: 0, error: 'No database' };
  const yr = typeof year === 'number' && Number.isFinite(year) ? Math.floor(year) : undefined;
  const all = listDisposals(db);
  const rows = yr === undefined ? all : all.filter((d) => new Date(d.disposedAt).getFullYear() === yr);
  if (rows.length === 0) return { ok: false, count: 0, error: 'No disposals to export' };

  const csv = disposalsToCsv(all, yr);
  const suggested = `kokincrypto-disposals-${yr ?? 'all'}.csv`;
  try {
    const result = await dialog.showSaveDialog({
      title: 'Export disposals',
      defaultPath: suggested,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, count: 0, error: 'Cancelled' };
    writeFileSync(result.filePath, csv, 'utf8');
    return { ok: true, count: rows.length, path: result.filePath };
  } catch (e) {
    return { ok: false, count: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------------------
// Auto-trade activation (paper-first; LIVE hard-disabled). Default OFF.
// ---------------------------------------------------------------------------

const AUTO_TRADE_MODE_KEY = 'auto_trade_mode';
const KILL_SWITCH_KEY = 'kill_switch';
const AUTO_STRATEGY_KEY = 'auto_strategy';
const REAL_READINESS_GATE_STARTED_AT_KEY = 'real_readiness_gate_started_at';
const DAY_MS = 86_400_000;

/** Read the persisted mode; `live` is never restored (reserved/disabled). */
function readAutoTradeMode(): AutoTradeMode {
  if (!db) return 'off';
  return getSetting(AUTO_TRADE_MODE_KEY, db) === 'paper' ? 'paper' : 'off';
}
function readKillSwitch(): boolean {
  return db ? getSetting(KILL_SWITCH_KEY, db) === '1' : false;
}
function readAutoStrategy(): AutoStrategy {
  const v = db ? getSetting(AUTO_STRATEGY_KEY, db) : null;
  if (v === 'passive' || v === 'signal' || v === 'momentum' || v === 'voltarget' || v === 'trendvol' || v === 'auto') {
    return v;
  }
  // Unset → the app chooses for the user (Erick's 2026-07-04 ask). An explicit
  // manual pick is stored and honored; only the never-touched default is auto.
  return 'auto';
}

function readRealReadinessGateStartedAt(now = Date.now()): number {
  if (!db) return now;
  const raw = getSetting(REAL_READINESS_GATE_STARTED_AT_KEY, db);
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  setSetting(REAL_READINESS_GATE_STARTED_AT_KEY, String(now), db);
  return now;
}

function forwardPaperDaysSinceGate(now = Date.now()): number {
  const gateStartedAt = readRealReadinessGateStartedAt(now);
  const activity = readPaperActivity();
  const firstForward = activity.equity
    .filter((p) => p.at >= gateStartedAt && p.totalUsd > 0)
    .sort((a, b) => a.at - b.at)[0];
  if (!firstForward) return 0;
  return Math.max(0, Math.floor((now - firstForward.at) / DAY_MS));
}

/**
 * The cached `auto` pick (core `pickAutoStrategy` over the user's own scoreboard).
 * Sync readers (state, display) use the cache; async strategy consumers await
 * {@link resolveStrategyChoice}, which refreshes it on a 1h TTL.
 */
let strategyPickCache: { pick: StrategyPick; at: number } | null = null;
let strategyPickInFlight: Promise<StrategyPick> | null = null;
const STRATEGY_PICK_TTL_MS = 60 * 60 * 1000;

async function refreshStrategyPick(): Promise<StrategyPick> {
  if (strategyPickCache && Date.now() - strategyPickCache.at < STRATEGY_PICK_TTL_MS) {
    return strategyPickCache.pick;
  }
  if (!strategyPickInFlight) {
    strategyPickInFlight = getStrategyBacktest(DEFAULT_SCOREBOARD_CADENCE_DAYS)
      .then((bt) => pickAutoStrategy(bt, { readiness: bt.realism.reports }))
      .catch(() => pickAutoStrategy(null))
      .then((pick) => {
        strategyPickCache = { pick, at: Date.now() };
        strategyPickInFlight = null;
        return pick;
      });
  }
  return strategyPickInFlight;
}

/** The concrete strategy to run right now (resolves `auto` via the scoreboard pick). */
async function resolveStrategyChoice(): Promise<ResolvedAutoStrategy> {
  const chosen = readAutoStrategy();
  if (chosen !== 'auto') return chosen;
  return (await refreshStrategyPick()).strategy;
}

function getAutoTrade(): AutoTradeState {
  const strategy = readAutoStrategy();
  if (strategy === 'auto') {
    // Serve the cached pick immediately; refresh in the background so the next
    // poll (the card ticks every 60s) sees a fresh one.
    void refreshStrategyPick();
    return {
      mode: readAutoTradeMode(),
      killed: readKillSwitch(),
      strategy,
      resolvedStrategy: strategyPickCache?.pick.strategy ?? null,
      pickReason: strategyPickCache?.pick.reason ?? null,
    };
  }
  return {
    mode: readAutoTradeMode(),
    killed: readKillSwitch(),
    strategy,
    resolvedStrategy: strategy,
    pickReason: null,
  };
}

/** Set mode; only `paper`/`off` are accepted — `live` is coerced to `off`. */
function setAutoTradeMode(mode: AutoTradeMode): AutoTradeState {
  const safe: AutoTradeMode = mode === 'paper' ? 'paper' : 'off';
  if (db) setSetting(AUTO_TRADE_MODE_KEY, safe, db);
  return getAutoTrade();
}
function setKillSwitch(on: boolean): AutoTradeState {
  if (db) setSetting(KILL_SWITCH_KEY, on ? '1' : '0', db);
  return getAutoTrade();
}
function setAutoStrategy(strategy: AutoStrategy): AutoTradeState {
  const safe: AutoStrategy =
    strategy === 'auto' ||
    strategy === 'signal' ||
    strategy === 'momentum' ||
    strategy === 'voltarget' ||
    strategy === 'trendvol'
      ? strategy
      : 'passive';
  if (db) setSetting(AUTO_STRATEGY_KEY, safe, db);
  return getAutoTrade();
}

// The signal strategy's tunable tilt config (Phase C). Persisted as JSON; missing
// fields fall back to the effective defaults so the out-of-the-box strategy works.
const STRATEGY_CONFIG_KEY = 'strategy_tilt_config';

function readStrategyConfig(): TiltConfig {
  return resolveTiltConfig(readJsonSetting<Partial<TiltConfig>>(STRATEGY_CONFIG_KEY, {}));
}

/** Apply an optional preset then merge field overrides; validates + persists. */
function setStrategyConfig(patch: (Partial<TiltConfig> & { preset?: keyof typeof TILT_PRESETS }) | null): TiltConfig {
  const preset = patch?.preset && TILT_PRESETS[patch.preset] ? TILT_PRESETS[patch.preset] : readStrategyConfig();
  const next: TiltConfig = { ...preset };
  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  if (patch) {
    const mt = num(patch.maxTilt);
    if (mt !== undefined) next.maxTilt = Math.max(0, Math.min(1, mt));
    const bt = num(patch.baseTilt);
    if (bt !== undefined) next.baseTilt = Math.max(0, Math.min(1, bt));
    const rs = num(patch.rsiScale);
    if (rs !== undefined) next.rsiScale = Math.max(0, Math.min(1, rs));
    const rw = num(patch.rsiWindow);
    if (rw !== undefined) next.rsiWindow = Math.max(1, Math.min(50, rw));
    const vd = num(patch.volatileDampen);
    if (vd !== undefined) next.volatileDampen = Math.max(0, Math.min(1, vd));
    const ct = num(patch.calmTrimRelief);
    if (ct !== undefined) next.calmTrimRelief = Math.max(0, Math.min(1, ct));
  }
  if (db) setSetting(STRATEGY_CONFIG_KEY, JSON.stringify(next), db);
  return next;
}

/**
 * Map the warm long-term signals onto the held assets (by symbol) as tilt inputs.
 * Returns `null` when no signals are available so callers can fall back to passive.
 */
function signalsForHoldings(holdings: Holding[]): AssetSignal[] | null {
  const longTerm = longTermCache?.signals ?? [];
  if (longTerm.length === 0) return null;
  const bySymbol = new Map(longTerm.map((s) => [s.symbol.toUpperCase(), s]));
  const out: AssetSignal[] = [];
  for (const h of holdings) {
    const s = bySymbol.get(h.asset.symbol.toUpperCase());
    if (s) out.push({ assetId: h.asset.id, action: s.action, rsi: s.rsi, regime: s.regime });
  }
  return out.length > 0 ? out : null;
}

/** The base allocation policy (saved targets + Settings band). */
function basePolicy(): AllocationPolicy {
  const band = currentSettings().rebalanceBandPct;
  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: band };
  return { targets: stored.targets, rebalanceBandPct: band };
}

/** Warm (non-stale) daily closes for one asset from the shared cache, or null. */
function warmCloses(assetId: string, held?: AssetRef): number[] | null {
  const coin: CoinMeta =
    (held ? paperCoinMeta(held) : undefined) ??
    COIN_CATALOG.find((c) => c.symbol.toUpperCase() === assetId.toUpperCase()) ??
    { id: assetId, symbol: assetId, name: assetId, kind: 'custom' };
  const c = closesCache.get(coin.id);
  return c && Date.now() - c.at < LONG_TERM_TTL_MS ? c.closes : null;
}

/**
 * Momentum-reweighted policy over the base targets, from warm daily closes.
 * Requires closes for EVERY target (else we'd zero the uncovered ones and raise
 * spurious cash) — returns null to fall back to passive when data isn't warm yet.
 */
function momentumPolicy(base: AllocationPolicy, holdings: Holding[]): AllocationPolicy | null {
  if (base.targets.length === 0) return null;
  const heldById = new Map(holdings.map((h) => [h.asset.id, h.asset]));
  const closesById: Record<string, number[]> = {};
  for (const t of base.targets) {
    const closes = warmCloses(t.assetId, heldById.get(t.assetId));
    if (!closes || closes.length === 0) return null; // need data for all targets
    closesById[t.assetId] = closes;
  }
  const mom = momentumTargets(base.targets, closesById, DEFAULT_MOMENTUM_CONFIG);
  if (mom.targets.length === 0) return null;
  return { targets: mom.targets, rebalanceBandPct: base.rebalanceBandPct };
}

/**
 * Volatility-targeting policy: scale the base mix's exposure to a target portfolio
 * vol (+ trend gate), from a warm base-mix value index. Needs warm closes for every
 * target (else null → fall back to passive), same as momentum.
 */
function volTargetPolicy(base: AllocationPolicy, holdings: Holding[]): AllocationPolicy | null {
  if (base.targets.length === 0) return null;
  const heldById = new Map(holdings.map((h) => [h.asset.id, h.asset]));
  const seriesById: Record<string, number[]> = {};
  for (const t of base.targets) {
    const closes = warmCloses(t.assetId, heldById.get(t.assetId));
    if (!closes || closes.length === 0) return null;
    seriesById[t.assetId] = closes;
  }
  const L = Math.min(...base.targets.map((t) => seriesById[t.assetId]!.length));
  if (L < 2) return null;
  const sumW = base.targets.reduce((s, t) => s + Math.max(0, t.weight), 0);
  if (sumW <= 0) return null;
  // Build a normalized base-mix value index over the shared window.
  const mixIndex: number[] = [];
  for (let j = 0; j < L; j++) {
    let v = 0;
    for (const t of base.targets) {
      const arr = seriesById[t.assetId]!.slice(-L);
      const p0 = arr[0]!;
      if (p0 > 0) v += (Math.max(0, t.weight) / sumW) * (arr[j]! / p0);
    }
    mixIndex.push(v);
  }
  const vt = volTargetTargets(base.targets, mixIndex, DEFAULT_VOL_TARGET_CONFIG);
  if (vt.targets.length === 0) return null;
  return { targets: vt.targets, rebalanceBandPct: base.rebalanceBandPct };
}

/**
 * Combined trend+vol policy: momentum's weights (WHAT to hold) scaled by the
 * vol-target exposure (HOW MUCH is invested). `volTargetPolicy`'s weights sum to
 * exactly its exposure, so that sum recovers the scalar. Null (→ passive
 * fallback) unless both inputs have warm data, same as its components.
 */
function trendVolPolicy(base: AllocationPolicy, holdings: Holding[]): AllocationPolicy | null {
  const mom = momentumPolicy(base, holdings);
  const vt = volTargetPolicy(base, holdings);
  if (!mom || !vt) return null;
  const exposure = vt.targets.reduce((s, t) => s + Math.max(0, t.weight), 0);
  return {
    targets: mom.targets.map((t) => ({ assetId: t.assetId, weight: t.weight * exposure })),
    rebalanceBandPct: base.rebalanceBandPct,
  };
}

/**
 * The effective policy for a strategy: `passive` returns the base targets;
 * `signal` tilts them by the long-term reads; `momentum` reweights them by
 * dual-momentum + vol-scaling; `voltarget` scales exposure to a target vol;
 * `trendvol` composes momentum weights with the vol-target exposure. The
 * tactical strategies fall back to base when their inputs aren't available yet.
 */
function policyForStrategy(strategy: ResolvedAutoStrategy, holdings: Holding[]): AllocationPolicy {
  const base = basePolicy();
  if (strategy === 'momentum') return momentumPolicy(base, holdings) ?? base;
  if (strategy === 'voltarget') return volTargetPolicy(base, holdings) ?? base;
  if (strategy === 'trendvol') return trendVolPolicy(base, holdings) ?? base;
  if (strategy !== 'signal') return base;
  const signals = signalsForHoldings(holdings);
  if (!signals) return base;
  const tilted = tiltTargets(base.targets, signals, readStrategyConfig());
  return { targets: tilted.targets, rebalanceBandPct: base.rebalanceBandPct };
}

function assetFromMarketRow(row: MarketCoinRow): AssetRef {
  const symbol = row.symbol.toUpperCase();
  return {
    id: symbol,
    symbol,
    name: row.name || symbol,
    coinbaseProductId: `${symbol}-USD`,
    coingeckoId: row.id && row.id !== symbol ? row.id : null,
  };
}

async function buyCandidateMarkets(holdings: Holding[]): Promise<BuyCandidateMarket[]> {
  const held = new Set(holdings.map((h) => h.asset.symbol.toUpperCase()));
  const rows = (await getMarkets())
    .filter((m) => m.priceUsd > 0 && !held.has(m.symbol.toUpperCase()))
    .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || (b.volume24h ?? 0) - (a.volume24h ?? 0))
    .slice(0, 14);
  const out: BuyCandidateMarket[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const coin: CoinMeta =
      COIN_CATALOG.find((c) => c.symbol.toUpperCase() === row.symbol.toUpperCase()) ??
      { id: row.id || row.symbol.toUpperCase(), symbol: row.symbol, name: row.name, kind: 'custom' };
    const cached = closesCache.get(coin.id);
    const fresh = cached !== undefined && Date.now() - cached.at < LONG_TERM_TTL_MS;
    if (i > 0 && !fresh) await sleep(LONG_TERM_FETCH_GAP_MS);
    const closes = await getClosesCached(coin);
    out.push({
      asset: assetFromMarketRow(row),
      priceUsd: row.priceUsd,
      volume24hUsd: row.volume24h,
      marketCapUsd: row.marketCap,
      rank: row.rank,
      change24hPct: row.change24hPct,
      change7dPct: row.change7dPct,
      closes,
    });
  }
  return out;
}

async function candidateOverlayForStrategy(
  strategy: ResolvedAutoStrategy,
  holdings: Holding[],
  policy: AllocationPolicy,
  sizing?: PortfolioSizingPolicy,
): Promise<BuyCandidateOverlay | null> {
  if (strategy !== 'signal' || holdings.length === 0 || policy.targets.length === 0) return null;
  const markets = await buyCandidateMarkets(holdings);
  return buildBuyCandidateOverlay(
    policy,
    holdings,
    markets,
    sizing ? buyCandidateConfigForPortfolioSizing(sizing) : undefined,
  );
}

function portfolioValueUsdFromHoldings(holdings: Holding[]): number {
  return holdings.reduce((sum, h) => sum + Math.max(0, h.valueUsd ?? 0), 0);
}

function paperSizingPolicy(holdings: Holding[]): PortfolioSizingPolicy {
  const valueUsd = portfolioValueUsdFromHoldings(holdings);
  const riskState = paperRiskControlState();
  const monitor = readPaperMonitor();
  const activity = readPaperActivity();
  const baselineReturnPct =
    monitor.baselineUsd !== null && monitor.baselineUsd > 0 && valueUsd > 0
      ? (valueUsd / monitor.baselineUsd - 1) * 100
      : 0;
  const maxDrawdownPct = paperMaxDrawdownPct(activity.equity) ?? 0;
  return resolvePortfolioSizingPolicy({
    portfolioValueUsd: valueUsd,
    drawdownPct: Math.min(0, baselineReturnPct, maxDrawdownPct),
    riskState,
  });
}

function paperRiskControlState(): RiskControlState {
  const activity = readPaperActivity();
  const equityValues = activity.equity.map((p) => p.totalUsd).filter((n) => Number.isFinite(n) && n > 0);
  const volValues = (longTermCache?.signals ?? [])
    .map((s) => s.volatilityPct)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  const latestVolatilityPct = volValues.length > 0 ? volValues.reduce((sum, n) => sum + n, 0) / volValues.length : null;
  const marketDataAgeMs = longTermCache ? Date.now() - longTermCache.at : null;
  return resolveRiskControlState({
    equityValues,
    latestVolatilityPct,
    forecastVolatilityPct: DEFAULT_RISK_CONTROL_PROFILE.targetVolatilityPct,
    marketDataAgeMs,
  });
}

function paperMarketQuality(profile = resolveVenueCostProfile(currentSettings().venueCostProfile)): MarketQualitySnapshot {
  return marketQualityFromCosts({
    asOf: Date.now(),
    feedAgeMs: longTermCache ? Date.now() - longTermCache.at : 0,
    spreadBps: profile.spreadBps,
    slippageBps: profile.slippageBps,
    impactBps: 0,
    profile: DEFAULT_RISK_CONTROL_PROFILE,
  });
}

function expectedEdgePctForPaperTrade(
  strategy: ResolvedAutoStrategy,
  bt: StrategyBacktestView | null,
): number {
  if (!bt) return 0;
  const report = bt.realism.reports[strategy as ConcreteAutoStrategy];
  if (!report || report.status === 'not_ready') return 0;
  return Math.max(0, report.netEdgeAfterCostsPct * (bt.rebalanceEveryDays / Math.max(1, bt.days)));
}

function sellTaxDragUsd(intent: ExecutionIntent, holdings: Holding[], now = Date.now()): number {
  if (intent.side !== 'sell' || !db) return 0;
  const holding = holdings.find((h) => h.asset.id === intent.asset.id);
  const priceUsd = holding?.priceUsd;
  if (!priceUsd || priceUsd <= 0) return 0;
  const quantity = intent.amountUsd / priceUsd;
  if (quantity <= 0) return 0;
  const settings = currentSettings();
  const preview = previewSaleTax(
    listTaxLots(db),
    intent.asset.id,
    quantity,
    intent.amountUsd,
    settings.costBasisMethod,
    { shortTermPct: settings.taxShortTermPct, longTermPct: settings.taxLongTermPct },
    now,
  );
  return preview.shortfall > 0 ? 0 : preview.estTaxUsd;
}

async function latestReadinessForStrategy(strategy: ResolvedAutoStrategy): Promise<StrategyBacktestView | null> {
  try {
    const bt = await getStrategyBacktest(DEFAULT_SCOREBOARD_CADENCE_DAYS);
    return bt.realism.reports[strategy as ConcreteAutoStrategy] ? bt : null;
  } catch {
    return null;
  }
}

function withBlockedTrades(
  report: NetProfitabilityReport | null,
  blockedTrades: number,
): NetProfitabilityReport | null {
  return report ? { ...report, blockedTrades } : null;
}

/** One paper auto-rebalance simulation against current holdings; null when inert. */
async function runAutoTrade(): Promise<PaperResult | null> {
  const { mode, killed } = getAutoTrade();
  if (!canExecute(mode, killed)) return null;
  const strategy = await resolveStrategyChoice();
  const holdings = await pricedHoldings();
  let policy = policyForStrategy(strategy, holdings);
  const sizing = resolvePortfolioSizingPolicy({ portfolioValueUsd: portfolioValueUsdFromHoldings(holdings) });
  const now = Date.now();
  const overlay = await candidateOverlayForStrategy(strategy, holdings, policy, sizing);
  const planningHoldings = overlay ? [...holdings, ...overlay.candidateHoldings] : holdings;
  if (overlay) policy = { ...policy, targets: overlay.targets };
  const candidatesById = new Map((overlay?.selected ?? []).map((c) => [c.asset.id, c]));
  const intents = planAutoRebalance(planningHoldings, policy, now).map((intent) =>
    annotateCandidateBuyIntent(intent, candidatesById.get(intent.asset.id)),
  );
  const guarded = applyAutoTradeGuardrails(intents, planningHoldings, guardrailsForPortfolioSizing(sizing));
  const bt = await latestReadinessForStrategy(strategy);
  const profile = resolveVenueCostProfile(currentSettings().venueCostProfile);
  const riskState = paperRiskControlState();
  const marketQuality = paperMarketQuality(profile);
  const profitability = applyProfitabilityGate(
    guarded.intents,
    profile,
    expectedEdgePctForPaperTrade(strategy, bt),
    (intent) => sellTaxDragUsd(intent, planningHoldings, now),
    { riskState, marketQuality },
  );
  const profitWarnings =
    profitability.skippedTrades.length > 0
      ? [`${profitability.skippedTrades.length} move${profitability.skippedTrades.length === 1 ? '' : 's'} blocked by profitability/tax gate.`]
      : [];
  return simulateRebalance(planningHoldings, profitability.intents, now, () => randomUUID(), {
    skippedTrades: [...guarded.skippedTrades, ...profitability.skippedTrades],
    warnings: [...guarded.warnings, ...profitWarnings],
  });
}

/**
 * Compare the passive vs signal-tilted strategies on the current portfolio, right
 * now — both simulated against the same holdings so they're directly comparable.
 * This is the Phase-A scoreboard (vault note 17): does the signal tilt do anything
 * different, and is it sensible? Long-term signals come from the warm cache.
 */
async function getStrategyComparison(): Promise<StrategyComparison> {
  const now = Date.now();
  // Ensure the long-term cache is warm (cached 1h after the first call) so the
  // signal tilt has data; degrade to passive if it can't load.
  await getLongTermSignals().catch(() => []);
  const holdings = await pricedHoldings();
  const base = basePolicy();
  // Size-aware guardrails, resolved once and applied to EVERY track so the
  // scoreboard comparison (and the LIVE evidence gate that reads it) is fair —
  // previously only the signal track got these; passive/momentum/voltarget/
  // trendvol used defaults, so they weren't apples-to-apples.
  const sizing = resolvePortfolioSizingPolicy({ portfolioValueUsd: portfolioValueUsdFromHoldings(holdings) });
  const guardrails = guardrailsForPortfolioSizing(sizing);
  const passivePlan = applyAutoTradeGuardrails(planAutoRebalance(holdings, base, now), holdings, guardrails);
  const passive = simulateRebalance(
    holdings,
    passivePlan.intents,
    now,
    () => randomUUID(),
    { skippedTrades: passivePlan.skippedTrades, warnings: passivePlan.warnings },
  );
  const signals = signalsForHoldings(holdings);
  const tilt = signals ? tiltTargets(base.targets, signals, readStrategyConfig()) : null;
  let signalPolicy: AllocationPolicy = tilt
    ? { targets: tilt.targets, rebalanceBandPct: base.rebalanceBandPct }
    : base;
  const candidateOverlay = await candidateOverlayForStrategy('signal', holdings, signalPolicy, sizing);
  const signalHoldings = candidateOverlay ? [...holdings, ...candidateOverlay.candidateHoldings] : holdings;
  if (candidateOverlay) signalPolicy = { ...signalPolicy, targets: candidateOverlay.targets };
  const candidatesById = new Map((candidateOverlay?.selected ?? []).map((c) => [c.asset.id, c]));
  const signalIntents = planAutoRebalance(signalHoldings, signalPolicy, now).map((intent) =>
    annotateCandidateBuyIntent(intent, candidatesById.get(intent.asset.id)),
  );
  const signalPlan = applyAutoTradeGuardrails(signalIntents, signalHoldings, guardrails);
  const signal = simulateRebalance(
    signalHoldings,
    signalPlan.intents,
    now,
    () => randomUUID(),
    { skippedTrades: signalPlan.skippedTrades, warnings: signalPlan.warnings },
  );
  // Momentum track — reweight the base targets by dual-momentum + vol-scaling over
  // the same holdings (no candidate overlay). Needs warm closes for every target.
  const momPolicy = momentumPolicy(base, holdings);
  const momPlan = applyAutoTradeGuardrails(
    planAutoRebalance(holdings, momPolicy ?? base, now),
    holdings,
    guardrails,
  );
  const momentum = simulateRebalance(holdings, momPlan.intents, now, () => randomUUID(), {
    skippedTrades: momPlan.skippedTrades,
    warnings: momPlan.warnings,
  });
  // Vol-target track — scale the base-mix exposure to a target vol (+ trend gate).
  const vtPolicy = volTargetPolicy(base, holdings);
  const vtPlan = applyAutoTradeGuardrails(
    planAutoRebalance(holdings, vtPolicy ?? base, now),
    holdings,
    guardrails,
  );
  const voltarget = simulateRebalance(holdings, vtPlan.intents, now, () => randomUUID(), {
    skippedTrades: vtPlan.skippedTrades,
    warnings: vtPlan.warnings,
  });
  // Trend+Vol combo track — momentum weights × vol-target exposure.
  const tvPolicy = trendVolPolicy(base, holdings);
  const tvPlan = applyAutoTradeGuardrails(
    planAutoRebalance(holdings, tvPolicy ?? base, now),
    holdings,
    guardrails,
  );
  const trendvol = simulateRebalance(holdings, tvPlan.intents, now, () => randomUUID(), {
    skippedTrades: tvPlan.skippedTrades,
    warnings: tvPlan.warnings,
  });
  return {
    passive,
    signal,
    momentum,
    voltarget,
    trendvol,
    tilt: tilt?.details ?? [],
    cashWeight: tilt?.cashWeight ?? 0,
    haveSignals: signals !== null,
    haveMomentum: momPolicy !== null,
    haveVolTarget: vtPolicy !== null,
    haveTrendVol: tvPolicy !== null,
    asOf: now,
  };
}

/** A base mix to test + each asset's daily closes. Shared by backtest + playback. */
interface MixCloses {
  basedOn: 'coin' | 'targets' | 'holdings' | 'majors';
  /** Human label for the mix (a symbol, or "your targets"/"the majors"…). */
  label: string;
  baseMix: { assetId: string; weight: number }[];
  closesById: Record<string, number[]>;
}

/**
 * Resolve what to test and fetch its daily closes. With `coinId` it's that single
 * coin; otherwise the mix falls back saved-targets → holdings → majors (so there's
 * always something). Cached; cold fetches are spaced to dodge free-tier 429s.
 */
async function resolveMixCloses(coinId?: string): Promise<MixCloses> {
  const holdings = await pricedHoldings();
  const heldById = new Map(holdings.map((h) => [h.asset.id, h.asset]));

  if (coinId) {
    const coin: CoinMeta =
      COIN_CATALOG.find((c) => c.id === coinId || c.symbol.toUpperCase() === coinId.toUpperCase()) ??
      trackedCoins.find((c) => c.id === coinId) ??
      { id: coinId, symbol: coinId.toUpperCase(), name: coinId, kind: 'custom' };
    const key = coin.symbol.toUpperCase();
    const closes = await getClosesCached(coin);
    return {
      basedOn: 'coin',
      label: key,
      baseMix: [{ assetId: key, weight: 1 }],
      closesById: closes.length > 0 ? { [key]: closes } : {},
    };
  }

  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: 5 };
  let basedOn: MixCloses['basedOn'];
  let label: string;
  let baseMix: { assetId: string; weight: number }[];
  if (stored.targets.length > 0) {
    basedOn = 'targets';
    label = 'your targets';
    baseMix = stored.targets;
  } else if (holdings.some((h) => !isStablecoin(h.asset))) {
    basedOn = 'holdings';
    label = 'your holdings';
    const risk = holdings.filter((h) => !isStablecoin(h.asset));
    const w = 1 / risk.length;
    baseMix = risk.map((h) => ({ assetId: h.asset.id, weight: w }));
  } else {
    basedOn = 'majors';
    label = 'the majors';
    const majors = longTermCoins();
    const w = majors.length > 0 ? 1 / majors.length : 0;
    baseMix = majors.map((c) => ({ assetId: c.symbol.toUpperCase(), weight: w }));
  }

  const closesById: Record<string, number[]> = {};
  for (let i = 0; i < baseMix.length; i++) {
    const id = baseMix[i]!.assetId;
    const held = heldById.get(id);
    const coin: CoinMeta =
      (held ? paperCoinMeta(held) : undefined) ??
      COIN_CATALOG.find((c) => c.symbol.toUpperCase() === id.toUpperCase()) ??
      { id, symbol: id, name: id, kind: 'custom' };
    if (i > 0) await sleep(LONG_TERM_FETCH_GAP_MS);
    const closes = await getClosesCached(coin);
    if (closes.length > 0) closesById[id] = closes;
  }
  return { basedOn, label, baseMix, closesById };
}

/** The evaluator the signal track uses in backtests (real long-term read). */
const backtestEvalSignal = (closes: number[]) => {
  const a = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS);
  return { action: a.action, rsi: a.rsi, regime: a.regime };
};

/**
 * Backtest hold vs passive vs signal vs momentum over real daily closes — the
 * scoreboard (vault notes 17/18). Look-ahead-free; reports risk-adjusted metrics.
 * The deep-history cache (paginated Coinbase daily closes, up to ~8y) sets the
 * window; only the 200-day warmup comes off the top.
 */
/** Verdict + window of the most recent scoreboard run — feeds the reality check. */
let lastBacktestMeta: { verdict: SignificanceVerdict; days: number } | null = null;

/** Default scoreboard cadence (days) — 14d beat 7d across the aligned sweeps. */
const DEFAULT_SCOREBOARD_CADENCE_DAYS = 14;

async function getStrategyBacktest(rebalanceEveryDays = DEFAULT_SCOREBOARD_CADENCE_DAYS): Promise<StrategyBacktestView> {
  const cadence = Math.max(1, Math.min(60, Math.floor(Number(rebalanceEveryDays) || DEFAULT_SCOREBOARD_CADENCE_DAYS)));
  const now = Date.now();
  const mix = await resolveMixCloses();
  const settings = currentSettings();
  const costProfile = resolveVenueCostProfile(settings.venueCostProfile);
  const result = backtestStrategies(mix.closesById, mix.baseMix, {
    warmup: DEFAULT_LONG_TERM_PARAMS.trendPeriod,
    rebalanceEveryDays: cadence,
    tradeCosts: tradeCostConfigFromVenue(costProfile),
    tilt: readStrategyConfig(),
    cashAprPct: settings.cashYieldAprPct,
    evalSignal: backtestEvalSignal,
  });
  lastBacktestMeta = { verdict: result.significance.verdict, days: result.days };
  // Record the day's evidence trail on default-cadence runs only, so the DSR
  // history is one consistent series (7d is what the gate is judged on).
  if (db && cadence === DEFAULT_SCOREBOARD_CADENCE_DAYS && result.days > 0) {
    upsertEvidenceSnapshot(evidenceFromBacktest(result, dayKey(now)), db);
  }
  const basedOn: StrategyBacktestView['basedOn'] = mix.basedOn === 'coin' ? 'majors' : mix.basedOn;
  const forwardPaperDays = forwardPaperDaysSinceGate(now);
  const reports = buildNetProfitabilityReports(result, forwardPaperDays);
  return {
    ...result,
    basedOn,
    baseMix: mix.baseMix,
    cashAprPct: settings.cashYieldAprPct,
    realism: {
      costProfile,
      forwardPaperDays,
      reports,
      bestActive: bestActiveReadiness(reports),
    },
    asOf: now,
  };
}

async function getSimulationLab(): Promise<SimulationLabView> {
  const now = Date.now();
  if (BUILD_CHANNEL !== 'lab') {
    const costProfile = resolveVenueCostProfile(currentSettings().venueCostProfile);
    return {
      labAvailable: false,
      status: 'fails',
      summary: 'Simulation Lab is available only in kokincrypto Lab.',
      candidate: null,
      candidateReadiness: null,
      days: 0,
      assets: [],
      rebalanceEveryDays: DEFAULT_SCOREBOARD_CADENCE_DAYS,
      costProfile,
      metrics: {} as SimulationLabView['metrics'],
      frothCut: {
        metric: {
          strategy: 'frothcut',
          netReturnPct: 0,
          excessVsHoldPct: 0,
          excessVsPassivePct: 0,
          maxDrawdownPct: 0,
          sortino: null,
          turnoverUsd: 0,
          costUsd: 0,
          annualCostDragPct: 0,
        },
        trimmedUsd: 0,
        cashReserveUsd: 0,
        redeployedUsd: 0,
        cutCount: 0,
        redeployCount: 0,
        missedUpsidePct: 0,
        drawdownReductionPct: 0,
        costShocks: [],
        note: 'Unavailable in stable build.',
      },
      naturalMarketAudit: {
        status: 'insufficient_data',
        volatilityDeciles: [],
        regime: { bullDays: 0, bearDays: 0, highVolChopDays: 0, crashDays: 0, correlationSpikeWindows: 0 },
        risk: { maxDrawdownPct: 0, expectedShortfallPct: 0, drawdownState: 'normal' },
        execution: { turnoverUsd: 0, costUsd: 0, annualCostDragPct: 0, implementationShortfallUsd: 0 },
        notes: ['Unavailable in stable build.'],
      },
      volatilityForecast: {
        status: 'insufficient_data',
        realizedVolatilityPct: 0,
        forecastVolatilityPct: 0,
        realizedToForecastRatio: 0,
        rmsePct: 0,
        rmspe: 0,
        missedVolShockCount: 0,
        note: 'Unavailable in stable build.',
      },
      stressScenarios: [],
      costShocks: [],
      accountSizes: [],
      scenarios: [],
      lookahead: { status: 'skipped', checkedDays: 0, maxDiffPct: 0, note: 'Unavailable in stable build.' },
      warnings: ['Simulation Lab is hidden in stable builds.'],
      basedOn: 'majors',
      baseMix: [],
      asOf: now,
    };
  }
  const mix = await resolveMixCloses();
  const settings = currentSettings();
  const costProfile = resolveVenueCostProfile(settings.venueCostProfile);
  const lab = runSimulationLab(mix.closesById, mix.baseMix, {
    warmup: DEFAULT_LONG_TERM_PARAMS.trendPeriod,
    rebalanceEveryDays: DEFAULT_SCOREBOARD_CADENCE_DAYS,
    costProfile,
    cashAprPct: settings.cashYieldAprPct,
    tilt: readStrategyConfig(),
    evalSignal: backtestEvalSignal,
  });
  return {
    ...lab,
    labAvailable: true,
    basedOn: mix.basedOn === 'coin' ? 'majors' : mix.basedOn,
    baseMix: mix.baseMix,
    asOf: now,
  };
}

/**
 * Evidence tracker: the LIVE-gate checklist for the latest scoreboard run plus
 * the recorded daily DSR trail. Meeting the checklist unlocks nothing — LIVE
 * stays hard-disabled; this is a measuring stick, not a key.
 */
async function getEvidenceTracker(): Promise<EvidenceTrackerView> {
  const now = Date.now();
  const bt = await getStrategyBacktest(DEFAULT_SCOREBOARD_CADENCE_DAYS); // also records today's snapshot
  const snapshot = evidenceFromBacktest(bt, dayKey(now));
  const gate = evidenceGateChecklist(snapshot);
  const history = db
    ? listEvidenceSnapshots(db, now - 180 * 86_400_000).map((r) => ({
        dayMs: r.dayMs,
        dsr: r.dsr,
        sigVerdict: r.sigVerdict,
        wfVerdict: r.wfVerdict,
      }))
    : [];
  return { snapshot, gate, history, asOf: now };
}

function evidenceReportMarkdown(view: EvidenceTrackerView): string {
  const lines = [
    '# kokincrypto evidence report',
    '',
    `Generated: ${new Date(view.asOf).toISOString()}`,
    `Leader: ${view.snapshot.leader}`,
    `Sample: ${view.snapshot.sampleDays} tradeable days`,
    `DSR: ${view.snapshot.dsr === null ? 'n/a' : `${Math.round(view.snapshot.dsr * 100)}%`}`,
    `PSR: ${view.snapshot.psr === null ? 'n/a' : `${Math.round(view.snapshot.psr * 100)}%`}`,
    `Walk-forward verdict: ${view.snapshot.wfVerdict}`,
    '',
    '## LIVE gate checklist',
    '',
    ...view.gate.items.map((i) => `- ${i.met ? '[x]' : '[ ]'} ${i.label}: ${i.detail}`),
    '',
    view.gate.summary,
    '',
    '## DSR trail',
    '',
    'Date,DSR,Significance,Walk-forward',
    ...view.history.map((h) =>
      [
        new Date(h.dayMs).toISOString().slice(0, 10),
        h.dsr === null ? '' : h.dsr.toFixed(4),
        h.sigVerdict,
        h.wfVerdict,
      ].join(','),
    ),
    '',
    'LIVE trading remains disabled. This report is evidence tracking, not an activation switch.',
  ];
  return lines.join('\n');
}

async function exportEvidenceReport(): Promise<DataOperationResult> {
  const view = await getEvidenceTracker();
  const options: SaveDialogOptions = {
    title: 'Export evidence report',
    defaultPath: join(app.getPath('documents'), `kokincrypto-evidence-${new Date().toISOString().slice(0, 10)}.md`),
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  };
  const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options);
  if (res.canceled || !res.filePath) return { ok: false, error: 'Export cancelled.' };
  try {
    writeFileSync(res.filePath, evidenceReportMarkdown(view), 'utf8');
    return { ok: true, path: res.filePath };
  } catch (e) {
    return { ok: false, path: res.filePath, error: e instanceof Error ? e.message : 'Evidence export failed.' };
  }
}

/**
 * Dry-run a proposed sale against the OPEN lot ledger under every cost-basis
 * method (pure compareSaleTax) at the user's assumed marginal rates. Preview
 * only — nothing is recorded, and none of this is tax advice.
 */
function getSaleTaxPreview(assetId: string, quantity: number, proceedsUsd: number): SaleTaxPreviewView {
  const now = Date.now();
  const settings = currentSettings();
  const rates = { shortTermPct: settings.taxShortTermPct, longTermPct: settings.taxLongTermPct };
  const qty = Number(quantity);
  const proceeds = Number(proceedsUsd);
  if (!db || !assetId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(proceeds) || proceeds < 0) {
    return { comparison: null, rates, asOf: now };
  }
  const openLots = listTaxLots(db, true);
  const comparison = compareSaleTax(openLots, assetId, qty, proceeds, settings.costBasisMethod, rates, now);
  return { comparison: comparison.previews.some((p) => p.shortfall < qty) ? comparison : null, rates, asOf: now };
}

/**
 * Live bot view (Bot tab): what the paper automation is running, the dry-run
 * of its NEXT action (policy → plan → guardrails; nothing executed), its
 * cooldown clock, and the recent activity trail. Pure observability.
 */
const MANAGED_BUDGET_KEY = 'managed_budget';

function readManagedBudget(): ManagedBudget | null {
  const raw = readJsonSetting<Partial<ManagedBudget>>(MANAGED_BUDGET_KEY, {});
  const amount = Number(raw.amountUsd);
  const src = raw.fundingSource;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (src !== 'usdc_balance' && src !== 'debit_card') return null;
  const grantedAt = Number(raw.grantedAt);
  return { amountUsd: amount, fundingSource: src, grantedAt: Number.isFinite(grantedAt) ? grantedAt : Date.now() };
}

/**
 * Record (or revoke, with null) the explicitly-granted bot budget. This is a
 * consent record for a future live sleeve; it does not fund or resize Paper.
 */
async function setManagedBudget(
  budget: { amountUsd: number; fundingSource: BudgetFundingSource } | null,
): Promise<BotView> {
  if (!db) return getBotView();
  if (budget === null) {
    setSetting(MANAGED_BUDGET_KEY, '{}', db);
    return getBotView();
  }
  const amountUsd = Math.max(0, Number(budget.amountUsd) || 0);
  const fundingSource: BudgetFundingSource =
    budget.fundingSource === 'debit_card' ? 'debit_card' : 'usdc_balance';
  if (amountUsd <= 0) return getBotView();
  const record: ManagedBudget = { amountUsd, fundingSource, grantedAt: Date.now() };
  setSetting(MANAGED_BUDGET_KEY, JSON.stringify(record), db);
  return getBotView();
}

async function getBotView(): Promise<BotView> {
  const now = Date.now();
  const state = getAutoTrade();
  const armed = canExecute(state.mode, state.killed);
  const monitor = readPaperMonitor();
  const activity = readPaperActivity();
  const lastApplied = readPaperAutoApplied();
  const running = state.resolvedStrategy;

  let planSource: BotView['planSource'] = null;
  let exposure: BotView['exposure'] = null;
  let targets: BotView['targets'] = [];
  let plan: BotView['plan'] = null;
  let realReadiness: BotView['realReadiness'] = null;
  let dryPowderUsd = 0;
  const managedBudget = readManagedBudget();

  // Recommended grant = the paper profit the bot's latest froth-trim (sell)
  // had locked in vs baseline; else current paper profit; else null.
  const recommendedBudgetUsd = (() => {
    const profitAt = (atMs: number): number | null => {
      let best: (typeof activity.equity)[number] | null = null;
      for (const pt of activity.equity) if (pt.at <= atMs && (!best || pt.at > best.at)) best = pt;
      if (!best || best.baselineUsd === null || best.baselineUsd <= 0) return null;
      const profit = best.totalUsd - best.baselineUsd;
      return profit > 1 ? Math.round(profit * 100) / 100 : null;
    };
    const lastSell = [...activity.trades].filter((t) => t.side === 'sell').sort((a, b) => b.at - a.at)[0];
    if (lastSell) {
      const p = profitAt(lastSell.at);
      if (p !== null) return p;
    }
    const last = activity.equity[activity.equity.length - 1];
    return last ? profitAt(last.at) : null;
  })();

  if (running) {
    const stored = listPaperPositions();
    let holdings: Holding[];
    if (stored.length > 0) {
      holdings = await paperHoldingsFromStoredPositions(stored);
      planSource = 'paper';
    } else {
      holdings = [];
      planSource = null;
    }
    dryPowderUsd = holdings
      .filter((h) => isStablecoin(h.asset))
      .reduce((sum, h) => sum + Math.max(0, h.valueUsd ?? 0), 0);
    if (holdings.length > 0) {
      const policy = policyForStrategy(running, holdings);
      // No saved allocation targets → the policy is empty; report that rather
      // than a misleading "100% cash defensive" read.
      if (policy.targets.length === 0) {
        return {
          state,
          armed,
          monitorEnabled: monitor.enabled,
          planSource,
          exposure: null,
          dryPowderUsd,
          managedBudget,
          recommendedBudgetUsd,
          targets: [],
          plan: null,
          realReadiness,
          lastRunAt: lastApplied?.at ?? null,
          nextRunAt: armed && monitor.enabled ? (lastApplied ? lastApplied.at + TACTICAL_CADENCE_MS : now) : null,
          cooldownMs: TACTICAL_CADENCE_MS,
          events: [...activity.events].sort((a, b) => b.at - a.at).slice(0, 12),
          equity: activity.equity.slice(-180),
          asOf: now,
        };
      }
      const invested = Math.min(1, policy.targets.reduce((sum, t) => sum + Math.max(0, t.weight), 0));
      exposure = { investedPct: invested * 100, cashPct: Math.max(0, 1 - invested) * 100 };
      targets = [...policy.targets]
        .filter((t) => t.weight > 0)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 8)
        .map((t) => ({ symbol: t.assetId, weightPct: t.weight * 100 }));
      // Preview with the SAME size-aware guardrails the bot actually runs, so the
      // Bot-tab dry-run matches runPaperAutoTrade rather than the looser defaults.
      const riskState = paperRiskControlState();
      const botSizing = resolvePortfolioSizingPolicy({
        portfolioValueUsd: portfolioValueUsdFromHoldings(holdings),
        riskState,
      });
      const botGuardrails = guardrailsForPortfolioSizing(botSizing);
      const guarded = applyAutoTradeGuardrails(planAutoRebalance(holdings, policy, now), holdings, botGuardrails);
      const bt = await latestReadinessForStrategy(running);
      const profile = resolveVenueCostProfile(currentSettings().venueCostProfile);
      const marketQuality = paperMarketQuality(profile);
      const expectedEdgePct = expectedEdgePctForPaperTrade(running, bt);
      const profitability = applyProfitabilityGate(
        guarded.intents,
        profile,
        expectedEdgePct,
        (intent) => sellTaxDragUsd(intent, holdings, now),
        { riskState, marketQuality },
      );
      const blockedByProfitability = profitability.skippedTrades.length;
      const readinessReport =
        state.strategy === 'auto'
          ? (bt?.realism.bestActive ?? null)
          : (bt?.realism.reports[running as ConcreteAutoStrategy] ?? null);
      realReadiness = withBlockedTrades(
        readinessReport,
        blockedByProfitability,
      );
      const turnoverUsd = profitability.intents.reduce((sum, i) => sum + Math.abs(i.amountUsd), 0);
      const profitWarnings =
        blockedByProfitability > 0
          ? [`${blockedByProfitability} move${blockedByProfitability === 1 ? '' : 's'} blocked by profitability/tax gate.`]
          : [];
      plan = {
        legs: profitability.intents.map((i) => ({
          symbol: i.asset.symbol.toUpperCase(),
          side: i.side,
          amountUsd: i.amountUsd,
          reason: i.reason ?? null,
        })),
        skipped: [...guarded.skippedTrades, ...profitability.skippedTrades].map((t) => ({
          symbol: t.symbol,
          side: t.side,
          reason: t.reason,
        })),
        warnings: [...guarded.warnings, ...profitWarnings],
        turnoverUsd,
        estCostUsd: estimateTurnoverCostUsd(turnoverUsd, tradeCostConfigFromVenue(profile)),
        blockedByProfitability,
        profitabilityChecks: profitability.checks,
        riskState,
        marketQuality,
        wouldTrade: profitability.intents.length > 0,
      };
    }
  }

  const nextRunAt =
    armed && monitor.enabled ? (lastApplied ? lastApplied.at + TACTICAL_CADENCE_MS : now) : null;

  return {
    state,
    armed,
    monitorEnabled: monitor.enabled,
    planSource,
    exposure,
    dryPowderUsd,
    managedBudget,
    recommendedBudgetUsd,
    targets,
    plan,
    realReadiness,
    lastRunAt: lastApplied?.at ?? null,
    nextRunAt,
    cooldownMs: TACTICAL_CADENCE_MS,
    events: [...activity.events].sort((a, b) => b.at - a.at).slice(0, 12),
    equity: activity.equity.slice(-180),
    asOf: now,
  };
}

// ---------------------------------------------------------------------------
// News + policy readout (free RSS + Federal Register/SEC; NEVER a signal)
// ---------------------------------------------------------------------------

let newsCache: { view: NewsView; at: number } | null = null;
const NEWS_TTL_MS = 15 * 60_000;
const POLICY_SEEN_KEY = 'policy_seen_urls';

async function getNewsView(): Promise<NewsView> {
  if (newsCache && Date.now() - newsCache.at < NEWS_TTL_MS) return newsCache.view;
  const now = Date.now();
  const http = marketHttp;
  if (!http) return newsCache?.view ?? { headlines: [], policy: [], asOf: now };
  const [headlines, policy] = await Promise.all([
    fetchNewsHeadlines(http, 12).catch(() => []),
    fetchPolicyItems(http, 10).catch(() => []),
  ]);
  const view: NewsView = { headlines, policy, asOf: now };
  if (headlines.length > 0 || policy.length > 0) newsCache = { view, at: now };
  return view;
}

/**
 * Policy alerts: fire a native notification the first time an official
 * crypto-relevant document (Federal Register / SEC) shows up. Keyword-matched,
 * no LLM, cooldown = the seen-URL set. Awareness only — no trading behavior.
 */
async function policyAlertCandidates(now: number): Promise<Alert[]> {
  if (!db) return [];
  const view = await getNewsView().catch(() => null);
  if (!view || view.policy.length === 0) return [];
  const seen = new Set(readJsonSetting<string[]>(POLICY_SEEN_KEY, []));
  const firstRun = seen.size === 0; // don't blast history on the very first tick
  const fresh = view.policy.filter((p) => !seen.has(p.url));
  if (fresh.length > 0) {
    const next = [...seen, ...fresh.map((p) => p.url)].slice(-200);
    setSetting(POLICY_SEEN_KEY, JSON.stringify(next), db);
  }
  if (firstRun) return [];
  return fresh.slice(0, 3).map((p) => ({
    key: `policy:${p.url}`,
    kind: 'policy_event' as const,
    severity: 'info' as const,
    title: `${p.source}: crypto policy item`,
    body: `${p.title} (matched: ${p.matched.join(', ')}). Awareness only — the strategy does not trade on news.`,
    at: now,
  }));
}

/**
 * Honest situation-aware disclaimers (Erick's ask): is this portfolio big enough
 * for a strategy to matter, is the edge proven, is the book concentrated, what
 * does paper miss. Advisory only — the guard layer, not this, blocks trades.
 */
async function getRealityCheck(): Promise<RealityCheckView> {
  const now = Date.now();
  const holdings = await pricedHoldings();
  const value = portfolioValueUsdFromHoldings(holdings);
  let topAssetWeight: number | null = null;
  let topAssetSymbol: string | null = null;
  if (value > 0) {
    for (const h of holdings) {
      const w = (h.valueUsd ?? 0) / value;
      if (topAssetWeight === null || w > topAssetWeight) {
        topAssetWeight = w;
        topAssetSymbol = h.asset.symbol.toUpperCase();
      }
    }
  }
  const auto = getAutoTrade();
  const costs = DEFAULT_TRADE_COST_CONFIG;
  const notices = realityCheckNotices({
    portfolioValueUsd: value,
    minTradeUsd: DEFAULT_AUTO_TRADE_GUARDRAILS.minTradeUsd,
    roundTripCostBps: costs.feeBps + costs.spreadBps + costs.slippageBps,
    rebalanceEveryDays: 7,
    topAssetWeight,
    topAssetSymbol,
    significanceVerdict: lastBacktestMeta?.verdict ?? null,
    backtestDays: lastBacktestMeta?.days ?? null,
    paperArmed: canExecute(auto.mode, auto.killed),
  });
  return { notices, asOf: now };
}

const TRACK_LABEL: Record<string, string> = {
  passive: 'Passive',
  signal: 'Signal',
  momentum: 'Momentum',
  voltarget: 'Vol-target',
  trendvol: 'Trend+Vol',
};

/**
 * Contribution planner ("Grow"): fee-aware batching + drift-correcting buy
 * schedule + honest projections. Targets come from the saved allocation, else
 * equal-weight current holdings. Historical-return scenarios come from the
 * scoreboard (hold + the auto pick's track) and are labeled as illustrations.
 */
async function getContributionPlan(
  budgetUsd: number,
  cadence: ContributionCadence,
): Promise<ContributionPlanView> {
  const now = Date.now();
  const holdings = await pricedHoldings();
  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: 5 };
  let basedOn: ContributionPlanView['basedOn'] = 'none';
  let targets: { assetId: string; weight: number }[] = [];
  if (stored.targets.length > 0) {
    basedOn = 'targets';
    targets = stored.targets;
  } else if (holdings.some((h) => !isStablecoin(h.asset))) {
    basedOn = 'holdings';
    const risk = holdings.filter((h) => !isStablecoin(h.asset));
    targets = risk.map((h) => ({ assetId: h.asset.id, weight: 1 / risk.length }));
  }

  const scenarios: { label: string; annualReturnPct: number }[] = [];
  try {
    const bt = await getStrategyBacktest(DEFAULT_SCOREBOARD_CADENCE_DAYS);
    if (bt.days >= 200) {
      const years = (bt.days / 365).toFixed(1);
      scenarios.push({
        label: `If it grew like buy & hold did (last ${years}y)`,
        annualReturnPct: bt.hold.metrics.annualizedReturnPct,
      });
      const pick = pickAutoStrategy(bt);
      if (pick.basis !== 'fallback') {
        scenarios.push({
          label: `If it grew like ${TRACK_LABEL[pick.strategy] ?? pick.strategy} did (last ${years}y)`,
          annualReturnPct: bt[pick.strategy].metrics.annualizedReturnPct,
        });
      }
    }
  } catch {
    // No history → projections just show the contributions-only row.
  }

  const cad: ContributionCadence =
    cadence === 'biweekly' || cadence === 'monthly' ? cadence : 'weekly';
  const plan = planContribution({
    budgetUsd: Number(budgetUsd) || 0,
    cadence: cad,
    targets,
    holdings: holdings.map((h) => ({ assetId: h.asset.id, valueUsd: h.valueUsd ?? 0 })),
    scenarios,
  });
  return { plan, basedOn: targets.length === 0 ? 'none' : basedOn, asOf: now };
}

/** Build the base-mix's weighted, normalized close index (start = 100) for the ML study. */
function baseMixIndex(mix: MixCloses): number[] {
  const ids = mix.baseMix.map((b) => b.assetId).filter((id) => (mix.closesById[id]?.length ?? 0) > 0);
  if (ids.length === 0) return [];
  const L = Math.min(...ids.map((id) => mix.closesById[id]!.length));
  const wsum = mix.baseMix.reduce((s, b) => (ids.includes(b.assetId) ? s + Math.max(0, b.weight) : s), 0);
  const weight = (id: string) => {
    const w = mix.baseMix.find((b) => b.assetId === id)?.weight ?? 0;
    return wsum > 0 ? Math.max(0, w) / wsum : 1 / ids.length;
  };
  const index: number[] = [];
  for (let j = 0; j < L; j++) {
    let v = 0;
    for (const id of ids) {
      const arr = mix.closesById[id]!.slice(-L);
      const p0 = arr[0]!;
      if (p0 > 0) v += weight(id) * (arr[j]! / p0);
    }
    index.push(v * 100);
  }
  return index;
}

/** Meta-label supervised study over the portfolio's base-mix index (purged CV). */
async function getMetaLabelStudy(): Promise<MetaLabelStudyView> {
  const now = Date.now();
  const mix = await resolveMixCloses();
  const basedOn: MetaLabelStudyView['basedOn'] = mix.basedOn === 'coin' ? 'majors' : mix.basedOn;
  const index = baseMixIndex(mix);
  const result = runMetaLabelStudy(index);
  return { ...result, basedOn, label: mix.label, asOf: now };
}

const PLAYBACK_DAY_MS = 86_400_000;

/**
 * Playback series (Phase: Playback tab) — normalized wallet-value paths per $1 for
 * buy-&-hold, DCA, and the signal strategy over the same window, so the renderer
 * can animate a cursor along them and scale to any invest amount live. Reuses the
 * backtest engine (hold + signal equity); DCA is derived from the hold path.
 */
async function getPlaybackData(coinId?: string, dcaEveryDays = 30): Promise<PlaybackData> {
  const dca = Math.max(1, Math.min(90, Math.floor(Number(dcaEveryDays) || 30)));
  await getLongTermSignals().catch(() => []);
  const mix = await resolveMixCloses(coinId);
  const bt = backtestStrategies(mix.closesById, mix.baseMix, {
    warmup: DEFAULT_LONG_TERM_PARAMS.trendPeriod,
    rebalanceEveryDays: 7,
    commissionPct: 0.1,
    tilt: readStrategyConfig(),
    evalSignal: backtestEvalSignal,
  });
  const holdEq = bt.hold.equity;
  const sigEq = bt.signal.equity;
  const days = holdEq.length;
  const empty: PlaybackData = {
    label: mix.label,
    basedOn: mix.basedOn,
    days: 0,
    startMs: Date.now(),
    dayMs: PLAYBACK_DAY_MS,
    hold: [],
    signal: [],
    dca: [],
    dcaDeployed: [],
    dcaEveryDays: dca,
  };
  if (days < 2 || holdEq[0]!.value <= 0) return empty;

  const h0 = holdEq[0]!.value;
  const s0 = sigEq[0]?.value || h0;
  const priceIndex = holdEq.map((p) => p.value / h0); // mix growth per $1 (hold)
  const signalIdx = sigEq.map((p) => p.value / s0);

  // DCA per $1 total: buy an equal chunk every `dca` days into the mix.
  const buyDays: number[] = [];
  for (let i = 0; i < days; i += dca) buyDays.push(i);
  const chunk = 1 / (buyDays.length || 1);
  const dcaSeries = priceIndex.map((_, i) => {
    let v = 0;
    for (const j of buyDays) {
      if (j > i) break;
      v += chunk * (priceIndex[i]! / priceIndex[j]!);
    }
    return v;
  });
  const dcaDeployed = priceIndex.map((_, i) => buyDays.filter((j) => j <= i).length * chunk);

  return {
    label: mix.label,
    basedOn: mix.basedOn,
    days,
    startMs: Date.now() - (days - 1) * PLAYBACK_DAY_MS,
    dayMs: PLAYBACK_DAY_MS,
    hold: priceIndex,
    signal: signalIdx,
    dca: dcaSeries,
    dcaDeployed,
    dcaEveryDays: dca,
  };
}

// ---------------------------------------------------------------------------
// Paper wallet — a persistent pretend bag of coins, valued live, that the user
// can backtest against real history (rebalanced vs buy-and-hold). Fully a sim;
// stored in app_settings, never touches the real lot ledger.
// ---------------------------------------------------------------------------

const PAPER_WALLET_KEY = 'paper_wallet';
const PAPER_MONITOR_KEY = 'paper_monitor';
const PAPER_ACTIVITY_KEY = 'paper_activity';
const PAPER_AUTO_LAST_APPLIED_KEY = 'paper_auto_last_applied';
const KOKIBOT_LEARNING_KEY = 'kokibot_learning_state';
const KOKIBOT_WORKER_STATE_KEY = 'kokibot_worker_state';
const RESEARCH_INBOX_KEY = 'lab_research_inbox_state';
const PAPER_ACTIVITY_CAP = 100;
const PAPER_EQUITY_CAP = 500;
// The paper bot TRADES only at the tested cadence — every backtest, sweep,
// holdout, and evidence claim is for this rebalance interval, and forward paper
// evidence only counts if the bot replicates it. Monitoring (equity snapshots,
// alerts) still runs every tick.
const TACTICAL_CADENCE_MS = DEFAULT_SCOREBOARD_CADENCE_DAYS * 86_400_000;

interface StoredPaperPosition {
  asset: AssetRef;
  quantity: number;
}

interface StoredPaperMonitor {
  enabled: boolean;
  baselineUsd: number | null;
  baselineAt: number | null;
  source: 'manual' | 'budget' | 'allocator';
  baselinePositions: StoredPaperPosition[];
}

interface StoredPaperActivity {
  trades: PaperTradeJournalEntry[];
  equity: PaperEquityPoint[];
  events: PaperActivityEvent[];
}

interface StoredPaperAutoApplied {
  at: number;
  signature: string;
}

function sanitizePaperPositions(raw: unknown): StoredPaperPosition[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p) => {
    const asset = sanitizeAssetRef((p as { asset?: unknown })?.asset);
    const quantity = Number((p as { quantity?: unknown })?.quantity);
    return asset && Number.isFinite(quantity) && quantity > 0 ? [{ asset, quantity }] : [];
  });
}

function normalizePaperEquityPoint(raw: unknown): PaperEquityPoint | null {
  const p = raw as Partial<PaperEquityPoint> | null;
  if (!p || typeof p.at !== 'number' || !Number.isFinite(p.at)) return null;
  const totalUsd = Number(p.totalUsd);
  if (!Number.isFinite(totalUsd)) return null;
  return {
    at: p.at,
    totalUsd,
    baselineUsd:
      typeof p.baselineUsd === 'number' && Number.isFinite(p.baselineUsd) ? p.baselineUsd : null,
    returnPct:
      typeof p.returnPct === 'number' && Number.isFinite(p.returnPct) ? p.returnPct : null,
    holdValueUsd:
      typeof p.holdValueUsd === 'number' && Number.isFinite(p.holdValueUsd) ? p.holdValueUsd : null,
    holdReturnPct:
      typeof p.holdReturnPct === 'number' && Number.isFinite(p.holdReturnPct) ? p.holdReturnPct : null,
  };
}

function normalizePaperTradeJournalEntry(raw: unknown): PaperTradeJournalEntry | null {
  const t = raw as Partial<PaperTradeJournalEntry> | null;
  if (!t || typeof t.id !== 'string' || typeof t.at !== 'number' || !Number.isFinite(t.at)) return null;
  if (typeof t.assetId !== 'string' || typeof t.symbol !== 'string') return null;
  const side = t.side === 'buy' || t.side === 'sell' ? t.side : null;
  if (!side) return null;
  const action = t.action === 'BUY' || t.action === 'SELL' || t.action === 'HOLD'
    ? t.action
    : side === 'buy' ? 'BUY' : 'SELL';
  const reasonCode = typeof t.reasonCode === 'string' && t.reasonCode.trim()
    ? t.reasonCode
    : action === 'BUY' ? 'BUY_ENTRY_SIGNAL_CONFIRMED' : 'SELL_REBALANCE_SIGNAL_CONFIRMED';
  const reason = typeof t.reason === 'string' ? t.reason : null;
  const strategy: AutoStrategy =
    t.strategy === 'auto' ||
    t.strategy === 'signal' ||
    t.strategy === 'momentum' ||
    t.strategy === 'voltarget' ||
    t.strategy === 'trendvol' ||
    t.strategy === 'passive'
      ? t.strategy
      : 'passive';
  return {
    id: t.id,
    at: t.at,
    strategy,
    assetId: t.assetId,
    symbol: t.symbol,
    side,
    action,
    reasonCode,
    amountUsd: Number.isFinite(Number(t.amountUsd)) ? Number(t.amountUsd) : 0,
    quantity: Number.isFinite(Number(t.quantity)) ? Number(t.quantity) : 0,
    reason,
    explanation: typeof t.explanation === 'string' && t.explanation.trim() ? t.explanation : reason ?? reasonLabel(reasonCode),
    notice: typeof t.notice === 'string' && t.notice.trim() ? t.notice : actionNotice(action),
    estimatedCostUsd: Number.isFinite(Number(t.estimatedCostUsd)) ? Number(t.estimatedCostUsd) : 0,
    riskCheckResult: typeof t.riskCheckResult === 'string' ? t.riskCheckResult : null,
    realTrade: false,
    note: typeof t.note === 'string' && t.note.trim() ? t.note : 'PAPER SIM ONLY - no real order placed',
  };
}

function readPaperMonitor(): StoredPaperMonitor {
  const raw = readJsonSetting<Partial<StoredPaperMonitor>>(PAPER_MONITOR_KEY, {});
  return {
    enabled: raw.enabled === true,
    baselineUsd: typeof raw.baselineUsd === 'number' && Number.isFinite(raw.baselineUsd) ? raw.baselineUsd : null,
    baselineAt: typeof raw.baselineAt === 'number' && Number.isFinite(raw.baselineAt) ? raw.baselineAt : null,
    source: raw.source === 'budget' || raw.source === 'allocator' ? raw.source : 'manual',
    baselinePositions: sanitizePaperPositions(raw.baselinePositions),
  };
}

function savePaperMonitor(state: StoredPaperMonitor): void {
  if (db) setSetting(PAPER_MONITOR_KEY, JSON.stringify(state), db);
}

function readPaperActivity(): StoredPaperActivity {
  const raw = readJsonSetting<Partial<StoredPaperActivity>>(PAPER_ACTIVITY_KEY, {});
  return {
    trades: Array.isArray(raw.trades)
      ? raw.trades.flatMap((t) => {
        const trade = normalizePaperTradeJournalEntry(t);
        return trade ? [trade] : [];
      }).slice(0, PAPER_ACTIVITY_CAP)
      : [],
    equity: Array.isArray(raw.equity)
      ? raw.equity.flatMap((p) => {
        const point = normalizePaperEquityPoint(p);
        return point ? [point] : [];
      }).slice(0, PAPER_EQUITY_CAP)
      : [],
    events: Array.isArray(raw.events) ? raw.events.slice(0, PAPER_ACTIVITY_CAP) : [],
  };
}

function savePaperActivity(activity: StoredPaperActivity): void {
  if (!db) return;
  setSetting(
    PAPER_ACTIVITY_KEY,
    JSON.stringify({
      trades: activity.trades.slice(0, PAPER_ACTIVITY_CAP),
      equity: activity.equity.slice(0, PAPER_EQUITY_CAP),
      events: activity.events.slice(0, PAPER_ACTIVITY_CAP),
    }),
    db,
  );
}

function listPaperPositions(): StoredPaperPosition[] {
  if (!db) return [];
  const raw = getSetting(PAPER_WALLET_KEY, db);
  if (!raw) return [];
  try {
    return sanitizePaperPositions(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

function savePaperPositions(positions: StoredPaperPosition[]): void {
  if (db) setSetting(PAPER_WALLET_KEY, JSON.stringify(positions), db);
}

/** A CoinMeta for price/closes lookups, derived from a stored AssetRef. */
function paperCoinMeta(asset: AssetRef): CoinMeta {
  return asset.coingeckoId
    ? { id: asset.coingeckoId, symbol: asset.symbol, name: asset.name, kind: 'major' }
    : { id: asset.id, symbol: asset.symbol, name: asset.name, kind: 'custom' };
}

async function valueStoredPaperPositions(stored: StoredPaperPosition[]): Promise<PaperWalletView> {
  const assets = stored.map((p) => p.asset);
  const prices = await priceAssets(assets);
  const valued = valuePositions(
    stored.map((p) => ({ assetId: p.asset.id, symbol: p.asset.symbol, quantity: p.quantity })),
    prices,
  );
  const byId = new Map(stored.map((p) => [p.asset.id, p.asset]));
  return {
    positions: valued.positions.map((v) => ({
      asset: byId.get(v.assetId) ?? { id: v.assetId, symbol: v.symbol, name: v.symbol, coinbaseProductId: null, coingeckoId: null },
      quantity: v.quantity,
      priceUsd: v.priceUsd,
      valueUsd: v.valueUsd,
    })),
    totalUsd: valued.totalUsd,
    unpriced: valued.unpriced,
    asOf: Date.now(),
  };
}

async function getPaperWallet(): Promise<PaperWalletView> {
  return valueStoredPaperPositions(listPaperPositions());
}

function uniquePaperAssets(assets: AssetRef[]): AssetRef[] {
  const byId = new Map<string, AssetRef>();
  for (const asset of assets) {
    const clean = sanitizeAssetRef(asset);
    if (clean && !byId.has(clean.id)) byId.set(clean.id, enrichAssetRef(clean));
  }
  return [...byId.values()];
}

async function paperBudgetSeedAssets(
  source: PaperBudgetSeedSource | undefined,
): Promise<{ source: PaperBudgetSeedSource; assets: AssetRef[] }> {
  void source;
  return { source: 'tracked', assets: uniquePaperAssets(trackedCoins.map(coinMetaToAssetRef)) };
}

function fallbackAssetRef(assetId: string): AssetRef {
  const symbol = assetId.toUpperCase();
  return { id: assetId, symbol, name: symbol, coinbaseProductId: `${symbol}-USD`, coingeckoId: null };
}

async function knownPaperAllocationAssets(): Promise<AssetRef[]> {
  return uniquePaperAssets([
    ...listPaperPositions().map((p) => p.asset),
    ...trackedCoins.map(coinMetaToAssetRef),
    ...COIN_CATALOG.map(coinMetaToAssetRef),
  ]);
}

async function paperAutoAllocationTargets(): Promise<{
  source: PaperAutoAllocateSource;
  targets: { asset: AssetRef; weight: number }[];
}> {
  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: currentSettings().rebalanceBandPct };
  const savedTargets = stored.targets.filter((t) => Number.isFinite(t.weight) && t.weight > 0);
  if (savedTargets.length > 0) {
    const known = await knownPaperAllocationAssets();
    const byId = new Map(known.map((a) => [a.id, a]));
    const bySymbol = new Map(known.map((a) => [a.symbol.toUpperCase(), a]));
    const targets = savedTargets.map((t) => ({
      asset: byId.get(t.assetId) ?? bySymbol.get(t.assetId.toUpperCase()) ?? fallbackAssetRef(t.assetId),
      weight: t.weight,
    }));
    return { source: 'targets', targets };
  }

  const assets = uniquePaperAssets(trackedCoins.map(coinMetaToAssetRef));
  const weight = assets.length > 0 ? 1 / assets.length : 0;
  return { source: 'tracked', targets: assets.map((asset) => ({ asset, weight })) };
}

function mergePaperPositionAdds(
  current: StoredPaperPosition[],
  additions: StoredPaperPosition[],
): StoredPaperPosition[] {
  const byId = new Map<string, StoredPaperPosition>();
  for (const pos of current) byId.set(pos.asset.id, { asset: pos.asset, quantity: pos.quantity });
  for (const add of additions) {
    const prev = byId.get(add.asset.id);
    byId.set(add.asset.id, {
      asset: prev?.asset ?? add.asset,
      quantity: (prev?.quantity ?? 0) + add.quantity,
    });
  }
  return [...byId.values()].filter((p) => p.quantity > 0.0000000001);
}

async function paperHoldingsFromStoredPositions(stored: StoredPaperPosition[]): Promise<Holding[]> {
  const wallet = await valueStoredPaperPositions(stored);
  return wallet.positions.map((p) => {
    const cost = p.priceUsd ?? 0;
    return {
      asset: p.asset,
      quantity: p.quantity,
      avgCostUsd: cost,
      priceUsd: p.priceUsd,
      valueUsd: p.valueUsd,
      unrealizedPnlUsd: p.valueUsd === null ? null : 0,
      unrealizedPnlPct: p.valueUsd === null ? null : 0,
    };
  });
}

async function valueBaselineHold(state: StoredPaperMonitor): Promise<{ valueUsd: number | null; returnPct: number | null }> {
  if (state.baselinePositions.length === 0 || state.baselineUsd === null || state.baselineUsd <= 0) {
    return { valueUsd: null, returnPct: null };
  }
  const hold = await valueStoredPaperPositions(state.baselinePositions);
  const valueUsd = hold.totalUsd > 0 ? hold.totalUsd : null;
  return {
    valueUsd,
    returnPct: valueUsd !== null ? (valueUsd / state.baselineUsd - 1) * 100 : null,
  };
}

async function buildPaperEquityPoint(
  wallet: PaperWalletView,
  state: StoredPaperMonitor,
  at: number,
): Promise<PaperEquityPoint | null> {
  if (state.baselineUsd === null || state.baselineUsd <= 0) return null;
  const hold = await valueBaselineHold(state);
  return {
    at,
    totalUsd: wallet.totalUsd,
    baselineUsd: state.baselineUsd,
    returnPct: (wallet.totalUsd / state.baselineUsd - 1) * 100,
    holdValueUsd: hold.valueUsd,
    holdReturnPct: hold.returnPct,
  };
}

async function getPaperMonitor(): Promise<PaperMonitorView> {
  const state = readPaperMonitor();
  const wallet = await getPaperWallet();
  const returnPct =
    state.baselineUsd !== null && state.baselineUsd > 0
      ? (wallet.totalUsd / state.baselineUsd - 1) * 100
      : null;
  const hold = await valueBaselineHold(state);
  const algoVsHoldPct = returnPct !== null && hold.returnPct !== null ? returnPct - hold.returnPct : null;
  // Profit attribution ($): split total P&L into natural market movement (what
  // buy-and-hold of the starting bag made) and algorithm alpha (what the trades
  // added/subtracted vs holding). market + algo = total, exactly.
  const active = state.baselineUsd !== null && state.baselineUsd > 0;
  const totalPnlUsd = active ? wallet.totalUsd - state.baselineUsd! : null;
  const marketPnlUsd = active && hold.valueUsd !== null ? hold.valueUsd - state.baselineUsd! : null;
  const algoPnlUsd = active && hold.valueUsd !== null ? wallet.totalUsd - hold.valueUsd : null;
  return {
    enabled: state.enabled,
    baselineUsd: state.baselineUsd,
    baselineAt: state.baselineAt,
    source: state.source,
    currentValueUsd: wallet.totalUsd,
    returnPct,
    holdValueUsd: hold.valueUsd,
    holdReturnPct: hold.returnPct,
    algoVsHoldPct,
    totalPnlUsd,
    marketPnlUsd,
    algoPnlUsd,
    asOf: wallet.asOf,
  };
}

function paperMaxDrawdownPct(points: PaperEquityPoint[]): number | null {
  let peak = 0;
  let maxDd = 0;
  let seen = false;
  for (const p of [...points].reverse()) {
    if (p.totalUsd <= 0) continue;
    seen = true;
    peak = Math.max(peak, p.totalUsd);
    if (peak > 0) maxDd = Math.min(maxDd, (p.totalUsd / peak - 1) * 100);
  }
  return seen ? maxDd : null;
}

async function getPaperActivity(): Promise<PaperActivityView> {
  const monitor = await getPaperMonitor();
  const activity = readPaperActivity();
  return {
    trades: activity.trades,
    equity: activity.equity,
    events: activity.events,
    summary: {
      baselineUsd: monitor.baselineUsd,
      currentValueUsd: monitor.currentValueUsd,
      returnPct: monitor.returnPct,
      holdValueUsd: monitor.holdValueUsd,
      holdReturnPct: monitor.holdReturnPct,
      algoVsHoldPct: monitor.algoVsHoldPct,
      maxDrawdownPct: paperMaxDrawdownPct(activity.equity),
      tradeCount: activity.trades.length,
      estimatedCostUsd: activity.trades.reduce((sum, t) => sum + Math.max(0, t.estimatedCostUsd), 0),
      lastEventAt: activity.events[0]?.at ?? activity.trades[0]?.at ?? activity.equity[0]?.at ?? null,
    },
    asOf: Date.now(),
  };
}

async function clearPaperActivity(): Promise<PaperActivityView> {
  savePaperActivity({ trades: [], equity: [], events: [] });
  saveLearningState({ ...DEFAULT_LEARNING_STATE, decisions: [], outcomes: [], lessons: [] });
  return getPaperActivity();
}

function appendPaperEquityPoint(point: PaperEquityPoint): void {
  const activity = readPaperActivity();
  if (activity.equity[0] && Math.abs(activity.equity[0].at - point.at) < ALERT_TICK_MS / 2) return;
  savePaperActivity({ ...activity, equity: [point, ...activity.equity] });
}

function appendPaperEvent(event: Omit<PaperActivityEvent, 'id' | 'realTrade'>): void {
  const activity = readPaperActivity();
  savePaperActivity({
    ...activity,
    events: [{ id: randomUUID(), realTrade: false, ...event }, ...activity.events],
  });
}

function appendPaperTrades(strategy: AutoStrategy, result: PaperResult): void {
  if (result.trades.length === 0) return;
  const costByKey = new Map(
    result.costEstimate.trades.map((t) => [`${t.assetId}:${t.side}`, t.totalCostUsd]),
  );
  const rows: PaperTradeJournalEntry[] = result.trades.map((t) => ({
    id: randomUUID(),
    at: t.at,
    strategy,
    assetId: t.assetId,
    symbol: t.symbol,
    side: t.side,
    action: t.action,
    reasonCode: t.reasonCode,
    amountUsd: t.amountUsd,
    quantity: t.quantity,
    reason: t.reason,
    explanation: t.explanation,
    notice: t.notice,
    estimatedCostUsd: costByKey.get(`${t.assetId}:${t.side}`) ?? 0,
    riskCheckResult: t.riskCheckResult,
    realTrade: false,
    note: 'PAPER SIM ONLY - no real order placed',
  }));
  const activity = readPaperActivity();
  savePaperActivity({ ...activity, trades: rows.concat(activity.trades) });
}

function readPaperAutoApplied(): StoredPaperAutoApplied | null {
  const raw = readJsonSetting<Partial<StoredPaperAutoApplied>>(PAPER_AUTO_LAST_APPLIED_KEY, {});
  const at = Number(raw.at);
  return Number.isFinite(at) && at > 0 && typeof raw.signature === 'string'
    ? { at, signature: raw.signature }
    : null;
}

function paperAutoApplyDue(now: number): boolean {
  const last = readPaperAutoApplied();
  return !last || now - last.at >= TACTICAL_CADENCE_MS;
}

function paperResultSignature(strategy: AutoStrategy, result: PaperResult): string {
  const trades = result.trades
    .map((t) => `${t.side}:${t.assetId}:${t.amountUsd.toFixed(2)}:${t.quantity.toPrecision(8)}`)
    .sort()
    .join('|');
  return `${strategy}:${trades}`;
}

function markPaperAutoApplied(strategy: AutoStrategy, result: PaperResult, now: number): void {
  if (db) setSetting(PAPER_AUTO_LAST_APPLIED_KEY, JSON.stringify({ at: now, signature: paperResultSignature(strategy, result) }), db);
}

function resetPaperAutoApplied(): void {
  if (db) setSetting(PAPER_AUTO_LAST_APPLIED_KEY, '{}', db);
}

function readLearningState(): LearningState {
  if (!db) return { ...DEFAULT_LEARNING_STATE, decisions: [], outcomes: [], lessons: [] };
  const raw = getSetting(KOKIBOT_LEARNING_KEY, db);
  if (!raw) return { ...DEFAULT_LEARNING_STATE, decisions: [], outcomes: [], lessons: [] };
  try {
    return sanitizeLearningState(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_LEARNING_STATE, decisions: [], outcomes: [], lessons: [] };
  }
}

function saveLearningState(state: LearningState): void {
  if (db) setSetting(KOKIBOT_LEARNING_KEY, JSON.stringify(sanitizeLearningState(state)), db);
}

function readWorkerState(): KokibotWorkerState {
  if (!db || BUILD_CHANNEL !== 'lab') return { ...DEFAULT_WORKER_STATE, proposals: [], runs: [] };
  const raw = getSetting(KOKIBOT_WORKER_STATE_KEY, db);
  if (!raw) return { ...DEFAULT_WORKER_STATE, proposals: [], runs: [] };
  try {
    return sanitizeWorkerState(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_WORKER_STATE, proposals: [], runs: [] };
  }
}

function saveWorkerState(state: KokibotWorkerState): void {
  if (db && BUILD_CHANNEL === 'lab') setSetting(KOKIBOT_WORKER_STATE_KEY, JSON.stringify(sanitizeWorkerState(state)), db);
}

function reviewableDecisionCount(state: LearningState, now = Date.now()): number {
  const outcomes = new Set(state.outcomes.map((o) => o.id));
  let count = 0;
  for (const snapshot of state.decisions) {
    if (snapshot.reviewWindowsDays.some((days) => now - snapshot.at >= days * DAY_MS && !outcomes.has(`${snapshot.id}:${days}`))) {
      count += 1;
    }
  }
  return count;
}

async function reviewedLearningState(now = Date.now()): Promise<LearningState> {
  const state = readLearningState();
  const activity = await getPaperActivity();
  const existing = new Set(state.outcomes.map((outcome) => outcome.id));
  const outcomes = [...state.outcomes];
  const newOutcomes: LearningOutcome[] = [];
  const botReturnPct = activity.summary.returnPct ?? 0;
  const holdReturnPct = activity.summary.holdReturnPct ?? botReturnPct;
  const passiveReturnPct = holdReturnPct;
  const maxDrawdownPct = activity.summary.maxDrawdownPct;

  for (const snapshot of state.decisions) {
    for (const windowDays of snapshot.reviewWindowsDays) {
      if (now - snapshot.at < windowDays * DAY_MS) continue;
      const id = `${snapshot.id}:${windowDays}`;
      if (existing.has(id)) continue;
      const outcome = scoreLearningOutcome({
        snapshot,
        reviewedAt: now,
        windowDays,
        botReturnPct,
        holdReturnPct,
        passiveReturnPct,
        maxDrawdownPct,
      });
      existing.add(outcome.id);
      outcomes.unshift(outcome);
      newOutcomes.push(outcome);
    }
  }

  const next = sanitizeLearningState({
    ...state,
    outcomes,
    lessons: newOutcomes.length > 0
      ? updateLearningLessons(state.lessons, state.decisions, newOutcomes, now)
      : state.lessons,
  });
  saveLearningState(next);
  return next;
}

async function recordLearningSnapshots(
  strategy: ResolvedAutoStrategy,
  result: PaperResult,
  guardrails: ReturnType<typeof guardrailsForPortfolioSizing>,
  now: number,
): Promise<void> {
  if (!db) return;
  const activity = await getPaperActivity();
  const decisions = decisionSnapshotsFromPaperResult(result, {
    now,
    strategy,
    accountSizeUsd: activity.summary.currentValueUsd,
    botReturnPct: activity.summary.returnPct,
    holdReturnPct: activity.summary.holdReturnPct,
    algoVsHoldPct: activity.summary.algoVsHoldPct,
    maxDrawdownPct: activity.summary.maxDrawdownPct,
    regime: longTermCache?.signals[0]?.regime ?? 'unknown',
    guardrails,
    taxDragUsd: result.skippedTrades.reduce(
      (sum, skipped) => sum + (skipped.reason.toLowerCase().includes('tax') ? skipped.amountUsd : 0),
      0,
    ),
  });
  if (decisions.length === 0) return;
  saveLearningState(appendLearningDecisions(readLearningState(), decisions));
}

async function buildWorkerTelemetry(state: LearningState, labStatus: string | null): Promise<KokibotWorkerTelemetry> {
  const activity = await getPaperActivity();
  const inbox = readResearchInboxState();
  const rejectedResearchCount = inbox.results.filter((r) => r.outOfSampleVerdict === 'rejected_overfit').length;
  const pendingResearchCount = inbox.hypotheses.filter((h) => h.status === 'queued' || h.status === 'ready_to_test').length;
  const regimeSignal = longTermCache?.signals[0] ?? null;
  return {
    paper: {
      currentValueUsd: activity.summary.currentValueUsd,
      returnPct: activity.summary.returnPct,
      holdReturnPct: activity.summary.holdReturnPct,
      algoVsHoldPct: activity.summary.algoVsHoldPct,
      maxDrawdownPct: activity.summary.maxDrawdownPct,
      tradeCount: activity.summary.tradeCount,
      estimatedCostUsd: activity.summary.estimatedCostUsd,
    },
    recentDecisions: state.decisions.slice(0, 40),
    reviewableDecisions: reviewableDecisionCount(state),
    labStatus,
    rejectedResearchCount,
    pendingResearchCount,
    regime: regimeSignal?.regime ?? null,
    volatilityPct: regimeSignal?.volatilityPct ?? null,
  };
}

async function runKokibotWorkerChecks(force = true, labStatus: string | null = null): Promise<KokibotWorkerState> {
  if (BUILD_CHANNEL !== 'lab') return { ...DEFAULT_WORKER_STATE, proposals: [], runs: [] };
  const current = readWorkerState();
  const now = Date.now();
  if (!force && current.runs.length > 0 && current.runs.every((r) => r.nextCheckAt > now)) {
    return sanitizeWorkerState(current, now);
  }
  const state = await reviewedLearningState(now);
  const telemetry = await buildWorkerTelemetry(state, labStatus);
  const next = runCoreKokibotWorkerChecks(current, telemetry, now);
  saveWorkerState(next);
  return next;
}

async function getKokibotCrew(
  forceWorkerChecks = false,
  options: { refreshLabStatus?: boolean; refreshReadiness?: boolean; reviewOutcomes?: boolean } = {},
): Promise<KokibotCrewReport> {
  const state = options.reviewOutcomes ? await reviewedLearningState() : readLearningState();
  const auto = getAutoTrade();
  const strategy = auto.strategy === 'auto' ? (auto.resolvedStrategy ?? 'auto') : auto.strategy;
  let labStatus: string | null;
  if (options.refreshLabStatus) {
    try {
      labStatus = (await getSimulationLab()).status;
    } catch {
      labStatus = null;
    }
  } else {
    labStatus = null;
  }
  const workerState = forceWorkerChecks ? await runKokibotWorkerChecks(true, labStatus) : readWorkerState();
  const autoAppliedWorkerState = markControllerAutoApplyProposals(
    workerState,
    BUILD_CHANNEL,
    auto.mode,
    auto.killed,
    state.autonomyEnabled,
    state.controllerAutoApplyEnabled,
  );
  if (autoAppliedWorkerState !== workerState) saveWorkerState(autoAppliedWorkerState);
  const controller = applyAdaptivePaperController({
    buildChannel: BUILD_CHANNEL,
    mode: auto.mode,
    killed: auto.killed,
    autonomyEnabled: state.autonomyEnabled,
    baseStrategy: strategy,
    guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
    lessons: state.lessons,
    proposals: autoAppliedWorkerState.proposals,
  });
  const readiness =
    options.refreshReadiness && auto.resolvedStrategy && auto.resolvedStrategy !== 'passive'
      ? (await latestReadinessForStrategy(auto.resolvedStrategy))?.realism.reports[auto.resolvedStrategy]?.status ?? null
      : null;
  return buildKokibotCrewReport({
    buildChannel: BUILD_CHANNEL,
    state,
    controller,
    labStatus,
    realReadiness: readiness,
    workerState: autoAppliedWorkerState,
    mode: auto.mode,
    killed: auto.killed,
    asOf: Date.now(),
  });
}

async function applyKokibotSafeProposals(): Promise<KokibotCrewReport> {
  const auto = getAutoTrade();
  const next = markSafeWorkerProposalsApplied(
    readWorkerState(),
    BUILD_CHANNEL,
    auto.mode,
    auto.killed,
    readLearningState().autonomyEnabled,
  );
  saveWorkerState(next);
  return getKokibotCrew(false, { reviewOutcomes: false });
}

async function setKokibotAutonomy(enabled: boolean): Promise<KokibotCrewReport> {
  const state = readLearningState();
  saveLearningState({
    ...state,
    autonomyEnabled: BUILD_CHANNEL === 'lab' && enabled,
    autonomousWorkersEnabled: BUILD_CHANNEL === 'lab' && enabled ? state.autonomousWorkersEnabled : false,
    controllerAutoApplyEnabled: BUILD_CHANNEL === 'lab' && enabled ? state.controllerAutoApplyEnabled : false,
  });
  return getKokibotCrew(false, { reviewOutcomes: false });
}

async function setKokibotWorkersEnabled(enabled: boolean): Promise<KokibotCrewReport> {
  const state = readLearningState();
  saveLearningState({
    ...state,
    autonomousWorkersEnabled: BUILD_CHANNEL === 'lab' && state.autonomyEnabled && enabled,
  });
  return getKokibotCrew(false, { reviewOutcomes: false });
}

async function setKokibotControllerAutoApply(enabled: boolean): Promise<KokibotCrewReport> {
  const state = readLearningState();
  saveLearningState({
    ...state,
    controllerAutoApplyEnabled: BUILD_CHANNEL === 'lab' && state.autonomyEnabled && enabled,
  });
  return getKokibotCrew(false, { reviewOutcomes: false });
}

function readResearchInboxState(): ResearchInboxState {
  if (!db || BUILD_CHANNEL !== 'lab') return { ...DEFAULT_RESEARCH_INBOX_STATE, hypotheses: [], results: [] };
  const raw = getSetting(RESEARCH_INBOX_KEY, db);
  if (!raw) return { ...DEFAULT_RESEARCH_INBOX_STATE, hypotheses: [], results: [] };
  try {
    return sanitizeResearchInboxState(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_RESEARCH_INBOX_STATE, hypotheses: [], results: [] };
  }
}

function saveResearchInboxState(state: ResearchInboxState): void {
  if (db && BUILD_CHANNEL === 'lab') setSetting(RESEARCH_INBOX_KEY, JSON.stringify(sanitizeResearchInboxState(state)), db);
}

function researchInboxView(state = readResearchInboxState()): ResearchInboxView {
  return {
    ...state,
    labAvailable: BUILD_CHANNEL === 'lab',
    manualOnly: !state.redditApi.enabled,
    asOf: Date.now(),
  };
}

function addResearchHypothesis(input: ResearchHypothesisInput): ResearchInboxView {
  if (BUILD_CHANNEL !== 'lab') return researchInboxView();
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (!note) return researchInboxView();
  const source = input.source === 'screenshot' || input.source === 'reddit_api' ? input.source : 'manual_note';
  const hypothesis = createResearchHypothesis({ source, note, link: input.link ?? null });
  const next = appendResearchHypothesis(readResearchInboxState(), hypothesis);
  saveResearchInboxState(next);
  return researchInboxView(next);
}

async function validateResearchHypothesis(hypothesisId: string): Promise<ResearchInboxView> {
  if (BUILD_CHANNEL !== 'lab') return researchInboxView();
  const state = readResearchInboxState();
  const hypothesis = state.hypotheses.find((h) => h.id === hypothesisId);
  if (!hypothesis) return researchInboxView(state);

  const now = Date.now();
  if (!hypothesis.tags.includes('vol-filter')) {
    const unsupported = attachResearchResult(state, {
      id: `research-result:${now}:${hypothesis.id}`,
      hypothesisId: hypothesis.id,
      ranAt: now,
      testName: 'Vol Filter Validation',
      tunedPeriod: { rawReturnPct: 0, filteredReturnPct: 0, edgePct: 0, rawMaxDrawdownPct: 0, filteredMaxDrawdownPct: 0, falseSignalReductionPct: 0 },
      untouchedPeriod: { rawReturnPct: 0, filteredReturnPct: 0, edgePct: 0, rawMaxDrawdownPct: 0, filteredMaxDrawdownPct: 0, falseSignalReductionPct: 0 },
      crossAsset: { rawReturnPct: 0, filteredReturnPct: 0, edgePct: 0, rawMaxDrawdownPct: 0, filteredMaxDrawdownPct: 0, falseSignalReductionPct: 0 },
      costShock: { rawReturnPct: 0, filteredReturnPct: 0, edgePct: 0, rawMaxDrawdownPct: 0, filteredMaxDrawdownPct: 0, falseSignalReductionPct: 0 },
      outOfSampleVerdict: 'unsupported',
      costSlippageVerdict: 'unsupported',
      recommendation: 'This hypothesis is queued for research, but only Vol Filter Validation is implemented in this pass.',
    });
    saveResearchInboxState(unsupported);
    return researchInboxView(unsupported);
  }

  const mix = await resolveMixCloses();
  const profile = resolveVenueCostProfile(currentSettings().venueCostProfile);
  const result = runVolFilterValidation(hypothesis.id, mix.closesById, mix.baseMix, {
    costBps: profile.takerFeeBps + profile.spreadBps + profile.slippageBps,
    costShockMultiplier: 3,
    now,
  });
  const next = attachResearchResult(state, result);
  saveResearchInboxState(next);
  return researchInboxView(next);
}

async function runPaperAutoTrade(now: number): Promise<PaperAutoTradeRun | null> {
  const { mode, killed } = getAutoTrade();
  if (!canExecute(mode, killed)) return null;
  const stored = listPaperPositions();
  if (stored.length === 0) return null;
  const baseStrategy = await resolveStrategyChoice();
  const holdings = await paperHoldingsFromStoredPositions(stored);
  const sizing = paperSizingPolicy(holdings);
  const baseGuardrails = guardrailsForPortfolioSizing(sizing);
  const state = readLearningState();
  const workerState = markControllerAutoApplyProposals(
    readWorkerState(),
    BUILD_CHANNEL,
    mode,
    killed,
    state.autonomyEnabled,
    state.controllerAutoApplyEnabled,
    now,
  );
  saveWorkerState(workerState);
  const controller = applyAdaptivePaperController({
    buildChannel: BUILD_CHANNEL,
    mode,
    killed,
    autonomyEnabled: state.autonomyEnabled,
    baseStrategy,
    guardrails: baseGuardrails,
    lessons: state.lessons,
    proposals: workerState.proposals,
  });
  const strategy = controller.strategy === 'auto' ? baseStrategy : (controller.strategy as ResolvedAutoStrategy);
  let policy = policyForStrategy(strategy, holdings);
  const overlay = await candidateOverlayForStrategy(strategy, holdings, policy, sizing);
  const planningHoldings = overlay ? [...holdings, ...overlay.candidateHoldings] : holdings;
  if (overlay) policy = { ...policy, targets: overlay.targets };
  const candidatesById = new Map((overlay?.selected ?? []).map((c) => [c.asset.id, c]));
  const intents = planAutoRebalance(planningHoldings, policy, now).map((intent) =>
    annotateCandidateBuyIntent(intent, candidatesById.get(intent.asset.id)),
  );
  const guarded = applyAutoTradeGuardrails(intents, planningHoldings, controller.guardrails);
  const bt = await latestReadinessForStrategy(strategy);
  const profile = resolveVenueCostProfile(currentSettings().venueCostProfile);
  const riskState = paperRiskControlState();
  const marketQuality = paperMarketQuality(profile);
  const profitability = applyProfitabilityGate(
    guarded.intents,
    profile,
    expectedEdgePctForPaperTrade(strategy, bt),
    (intent) => sellTaxDragUsd(intent, planningHoldings, now),
    { riskState, marketQuality },
  );
  const profitWarnings =
    profitability.skippedTrades.length > 0
      ? [`${profitability.skippedTrades.length} paper move${profitability.skippedTrades.length === 1 ? '' : 's'} blocked by profitability/tax gate.`]
      : [];
  const result = simulateRebalance(planningHoldings, profitability.intents, now, () => randomUUID(), {
    skippedTrades: [...guarded.skippedTrades, ...profitability.skippedTrades],
    warnings: [...guarded.warnings, ...profitWarnings, ...controller.notes.filter((note) => controller.applied && note)],
  });
  return { result, strategy, guardrails: controller.guardrails };
}

function applyPaperResultToWallet(result: PaperResult): void {
  const assetById = new Map(listPaperPositions().map((p) => [p.asset.id, p.asset]));
  const next = result.positions.flatMap((p) => {
    const asset = p.asset ?? assetById.get(p.assetId);
    return asset && p.quantity > 0.0000000001 ? [{ asset, quantity: p.quantity }] : [];
  });
  savePaperPositions(next);
}

async function setPaperMonitor(enabled: boolean): Promise<PaperMonitorView> {
  const wallet = await getPaperWallet();
  const currentPositions = listPaperPositions();
  const prev = readPaperMonitor();
  const next: StoredPaperMonitor = {
    enabled,
    baselineUsd: enabled && (prev.baselineUsd === null || prev.baselineUsd <= 0) ? wallet.totalUsd : prev.baselineUsd,
    baselineAt: enabled && prev.baselineAt === null ? Date.now() : prev.baselineAt,
    source: prev.source,
    baselinePositions: enabled && prev.baselinePositions.length === 0 ? currentPositions : prev.baselinePositions,
  };
  savePaperMonitor(next);
  if (enabled && next.baselineUsd !== null && wallet.totalUsd > 0) {
    const point = await buildPaperEquityPoint(wallet, next, Date.now());
    if (point) appendPaperEquityPoint(point);
  }
  return getPaperMonitor();
}

async function startPaperRun(): Promise<PaperActivityView> {
  const positions = listPaperPositions();
  const source: StoredPaperMonitor['source'] = positions.length > 0 ? readPaperMonitor().source : 'manual';
  if (positions.length === 0) {
    appendPaperEvent({
      at: Date.now(),
      kind: 'paper_run',
      title: 'Paper run not started',
      body: 'Paper wallet is empty. Add a coin, spread a tracked-coin budget, or use Auto allocator first.',
    });
    return getPaperActivity();
  }

  const wallet = await valueStoredPaperPositions(positions);
  if (positions.length === 0 || wallet.totalUsd <= 0) return getPaperActivity();

  const now = Date.now();
  const next: StoredPaperMonitor = {
    enabled: true,
    baselineUsd: wallet.totalUsd,
    baselineAt: now,
    source,
    baselinePositions: positions,
  };
  savePaperMonitor(next);
  resetPaperAutoApplied();
  savePaperActivity({ trades: [], equity: [], events: [] });
  const point = await buildPaperEquityPoint(wallet, next, now);
  if (point) appendPaperEquityPoint(point);
  appendPaperEvent({
    at: now,
    kind: 'paper_run',
    title: 'Paper run started',
    body: `Started from ${formatUsd(wallet.totalUsd)} using the isolated paper wallet. Simulated fills only; no real order placed.`,
  });
  return getPaperActivity();
}

async function endPaperRun(): Promise<PaperActivityView> {
  const state = readPaperMonitor();
  const now = Date.now();
  const wallet = await getPaperWallet();
  if (state.baselineUsd !== null && state.baselineUsd > 0) {
    const point = await buildPaperEquityPoint(wallet, state, now);
    if (point) appendPaperEquityPoint(point);
  }
  savePaperMonitor({ ...state, enabled: false });
  resetPaperAutoApplied();
  appendPaperEvent({
    at: now,
    kind: 'paper_run',
    title: 'Paper run ended',
    body: `Ended at ${formatUsd(wallet.totalUsd)}. Paper wallet remains editable; no real order was placed.`,
  });
  return getPaperActivity();
}

async function seedPaperWalletEvenBudget(input: PaperBudgetSeedInput): Promise<PaperBudgetSeedResult> {
  const budgetUsd = Number(input?.budgetUsd);
  const requestedSource = input?.source === 'tracked' ? input.source : undefined;
  const { source, assets } = await paperBudgetSeedAssets(requestedSource);
  const emptyResult = async (): Promise<PaperBudgetSeedResult> => ({
    wallet: await getPaperWallet(),
    budgetUsd: Number.isFinite(budgetUsd) ? Math.max(0, budgetUsd) : 0,
    perCoinUsd: 0,
    source,
    usedSymbols: [],
    skippedSymbols: assets.map((a) => a.symbol),
  });
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0 || assets.length === 0) return emptyResult();

  const prices = await priceAssets(assets);
  const priced = assets.flatMap((asset) => {
    const priceUsd = prices[asset.id];
    return typeof priceUsd === 'number' && Number.isFinite(priceUsd) && priceUsd > 0
      ? [{ asset, priceUsd }]
      : [];
  });
  if (priced.length === 0) return emptyResult();

  const perCoinUsd = budgetUsd / priced.length;
  const positions: StoredPaperPosition[] = priced.map(({ asset, priceUsd }) => ({
    asset,
    quantity: perCoinUsd / priceUsd,
  }));
  savePaperPositions(positions);
  const wallet = await getPaperWallet();
  const canMonitor = wallet.positions.length > 0 && wallet.totalUsd > 0;
  const now = Date.now();
  savePaperMonitor({
    enabled: canMonitor,
    baselineUsd: canMonitor ? wallet.totalUsd : null,
    baselineAt: canMonitor ? now : null,
    source: 'budget',
    baselinePositions: canMonitor ? positions : [],
  });
  const monitor = readPaperMonitor();
  const point = canMonitor ? await buildPaperEquityPoint(wallet, monitor, now) : null;
  savePaperActivity({
    trades: [],
    events: [],
    equity: point ? [point] : [],
  });
  return {
    wallet,
    budgetUsd,
    perCoinUsd,
    source,
    usedSymbols: priced.map((p) => p.asset.symbol),
    skippedSymbols: assets
      .filter((asset) => !priced.some((p) => p.asset.id === asset.id))
      .map((asset) => asset.symbol),
  };
}

async function autoAllocatePaperWallet(input: PaperAutoAllocateInput): Promise<PaperAutoAllocateResult> {
  const amountUsd = Number(input?.amountUsd);
  const { source, targets } = await paperAutoAllocationTargets();
  const emptyResult = async (): Promise<PaperAutoAllocateResult> => ({
    wallet: await getPaperWallet(),
    amountUsd: Number.isFinite(amountUsd) ? Math.max(0, amountUsd) : 0,
    investedUsd: 0,
    source,
    usedSymbols: [],
    skippedSymbols: targets.map((t) => t.asset.symbol),
    activeRunAdjusted: false,
  });
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || targets.length === 0) return emptyResult();

  const prices = await priceAssets(targets.map((t) => t.asset));
  const priced = targets.flatMap((target) => {
    const priceUsd = prices[target.asset.id];
    return typeof priceUsd === 'number' && Number.isFinite(priceUsd) && priceUsd > 0
      ? [{ ...target, priceUsd }]
      : [];
  });
  const totalWeight = priced.reduce((sum, target) => sum + Math.max(0, target.weight), 0);
  if (priced.length === 0 || totalWeight <= 0) return emptyResult();

  const additions = priced.map(({ asset, weight, priceUsd }) => {
    const allocationUsd = amountUsd * (Math.max(0, weight) / totalWeight);
    return {
      asset,
      quantity: allocationUsd / priceUsd,
      amountUsd: allocationUsd,
    };
  });
  const storedAdds: StoredPaperPosition[] = additions.map(({ asset, quantity }) => ({ asset, quantity }));
  savePaperPositions(mergePaperPositionAdds(listPaperPositions(), storedAdds));

  const now = Date.now();
  const investedUsd = additions.reduce((sum, a) => sum + a.amountUsd, 0);
  let activeRunAdjusted = false;
  const monitor = readPaperMonitor();
  if (monitor.enabled && monitor.baselineUsd !== null && monitor.baselineUsd > 0) {
    const nextMonitor: StoredPaperMonitor = {
      ...monitor,
      source: 'allocator',
      baselineUsd: monitor.baselineUsd + investedUsd,
      baselinePositions: mergePaperPositionAdds(monitor.baselinePositions, storedAdds),
    };
    savePaperMonitor(nextMonitor);
    const point = await buildPaperEquityPoint(await getPaperWallet(), nextMonitor, now);
    if (point) appendPaperEquityPoint(point);
    activeRunAdjusted = true;
  } else {
    savePaperMonitor({
      enabled: false,
      baselineUsd: null,
      baselineAt: null,
      source: 'allocator',
      baselinePositions: [],
    });
  }

  appendPaperEvent({
    at: now,
    kind: 'paper_run',
    title: 'Paper auto allocation added',
    body: `Added ${formatUsd(investedUsd)} of paper-only capital across ${additions.length} target coin${additions.length === 1 ? '' : 's'} using ${source === 'targets' ? 'saved allocation targets' : 'tracked coins'}. Bot budget was not changed.`,
  });

  const used = new Set(priced.map((p) => p.asset.id));
  return {
    wallet: await getPaperWallet(),
    amountUsd,
    investedUsd,
    source,
    usedSymbols: priced.map((p) => p.asset.symbol),
    skippedSymbols: targets.filter((t) => !used.has(t.asset.id)).map((t) => t.asset.symbol),
    activeRunAdjusted,
  };
}

/** Add/update a pretend position; quantity ≤ 0 removes it. Returns the view. */
async function setPaperPosition(input: PaperPositionInput): Promise<PaperWalletView> {
  const asset = input ? sanitizeAssetRef(input.asset) : null;
  const quantity = Number(input?.quantity);
  if (asset && Number.isFinite(quantity)) {
    const rest = listPaperPositions().filter((p) => p.asset.id !== asset.id);
    if (quantity > 0) rest.push({ asset, quantity });
    savePaperPositions(rest);
    const monitor = readPaperMonitor();
    savePaperMonitor({ ...monitor, baselineUsd: null, baselineAt: null, source: 'manual', baselinePositions: [] });
    savePaperActivity({ trades: [], equity: [], events: [] });
  }
  return getPaperWallet();
}

async function clearPaperWallet(): Promise<PaperWalletView> {
  savePaperPositions([]);
  savePaperMonitor({ enabled: false, baselineUsd: null, baselineAt: null, source: 'manual', baselinePositions: [] });
  savePaperActivity({ trades: [], equity: [], events: [] });
  return getPaperWallet();
}

// ---------------------------------------------------------------------------
// Recommendations — algorithm-ranked buy candidates (paper-only). The same
// buy-candidate engine the paper auto-trader uses, surfaced as a manual list you
// can apply to the pretend wallet (rotating a small sleeve, never real money),
// plus an opt-in auto-apply on the tick. LIVE order placement stays hard-disabled.
// ---------------------------------------------------------------------------

const RECOMMEND_AUTO_APPLY_KEY = 'recommend_auto_apply';
const RECOMMEND_AUTO_LAST_KEY = 'recommend_auto_last';
const RECOMMEND_SLEEVE_PCT = 0.08;
const RECOMMEND_AUTO_COOLDOWN_MS = 6 * 60 * 60_000;

function readRecommendAutoApply(): boolean {
  return db ? getSetting(RECOMMEND_AUTO_APPLY_KEY, db) === '1' : false;
}

function setRecommendAutoApply(on: boolean): boolean {
  if (db) setSetting(RECOMMEND_AUTO_APPLY_KEY, on ? '1' : '0', db);
  return readRecommendAutoApply();
}

/** Score the current buy-candidate universe against held assets, best score first. */
async function scoredRecommendations(): Promise<BuyCandidateScore[]> {
  const holdings = await pricedHoldings();
  const markets = await buyCandidateMarkets(holdings);
  const heldIds = new Set<string>();
  for (const h of holdings) {
    heldIds.add(h.asset.id);
    heldIds.add(h.asset.symbol.toUpperCase());
  }
  return markets.map((m) => scoreBuyCandidate(m, heldIds)).sort((a, b) => b.score - a.score);
}

async function getRecommendations(): Promise<RecommendationsView> {
  const [candidates, wallet] = await Promise.all([scoredRecommendations(), getPaperWallet()]);
  return {
    candidates: candidates.slice(0, 12),
    paperWalletUsd: wallet.totalUsd,
    paperFunded: wallet.positions.length > 0 && wallet.totalUsd > 0,
    sleevePct: RECOMMEND_SLEEVE_PCT,
    autoApply: readRecommendAutoApply(),
    asOf: Date.now(),
  };
}

/** Rotate a sleeve of the paper wallet into a candidate. Paper must be funded separately. */
async function applyCandidateSleeve(
  asset: AssetRef,
  fallbackPriceUsd: number,
  reasonNote: string,
): Promise<ApplyRecommendationResult> {
  const positions = listPaperPositions();
  if (positions.length === 0) {
    return {
      wallet: await getPaperWallet(),
      applied: false,
      reason: 'Your paper wallet is empty. Fund Paper first with manual coins, tracked-coin budget spread, or Auto allocator.',
    };
  }
  const prices = await priceAssets([...positions.map((p) => p.asset), asset]);
  const priceById: Record<string, number | undefined> = {};
  for (const [k, v] of Object.entries(prices)) priceById[k] = typeof v === 'number' ? v : undefined;
  const px = typeof prices[asset.id] === 'number' ? (prices[asset.id] as number) : fallbackPriceUsd;
  const rot = rotateIntoCandidate({
    positions: positions.map((p) => ({ assetId: p.asset.id, quantity: p.quantity })),
    priceById,
    candidateId: asset.id,
    candidatePriceUsd: px,
    sleevePct: RECOMMEND_SLEEVE_PCT,
  });
  if (!rot.ok) {
    return {
      wallet: await getPaperWallet(),
      applied: false,
      reason: 'Could not rotate — the paper wallet is unpriced or the candidate price is unavailable.',
    };
  }
  const assetById = new Map(positions.map((p) => [p.asset.id, p.asset]));
  assetById.set(asset.id, asset);
  const next: StoredPaperPosition[] = rot.positions.flatMap((p) => {
    const a = assetById.get(p.assetId);
    return a && p.quantity > 0 ? [{ asset: a, quantity: p.quantity }] : [];
  });
  savePaperPositions(next);
  appendPaperEvent({
    at: Date.now(),
    kind: 'paper_trade',
    title: `PAPER — bought ${asset.symbol}`,
    body: `Rotated ${(RECOMMEND_SLEEVE_PCT * 100).toFixed(0)}% of the paper wallet (${formatUsd(rot.sleeveUsd)}) into ${asset.symbol} at ${formatUsd(px)}. ${reasonNote} No real order placed.`,
    action: 'BUY',
    assetId: asset.id,
    symbol: asset.symbol,
  });
  return { wallet: await getPaperWallet(), applied: true };
}

async function applyRecommendationToPaper(input: ApplyRecommendationInput): Promise<ApplyRecommendationResult> {
  const asset = input ? sanitizeAssetRef(input.asset) : null;
  if (!asset) return { wallet: await getPaperWallet(), applied: false, reason: 'Invalid asset.' };
  return applyCandidateSleeve(asset, Number(input.priceUsd) || 0, 'Manual apply from Recommendations.');
}

/** When auto-apply is on + paper armed, rotate the top candidate in on a cooldown. */
async function maybeAutoApplyRecommendation(now: number): Promise<void> {
  if (!db || !readRecommendAutoApply()) return;
  const auto = getAutoTrade();
  if (!canExecute(auto.mode, auto.killed)) return; // paper-armed only; LIVE is never executable
  const last = Number(getSetting(RECOMMEND_AUTO_LAST_KEY, db)) || 0;
  if (now - last < RECOMMEND_AUTO_COOLDOWN_MS) return;
  const top = (await scoredRecommendations()).find((c) => c.action === 'BUY');
  if (top) await applyCandidateSleeve(top.asset, top.priceUsd, `Auto-applied (score ${top.score}/100).`);
  setSetting(RECOMMEND_AUTO_LAST_KEY, String(now), db);
}

/** Backtest the pretend wallet against real daily closes; null when too little history. */
async function runPaperBacktest(input: PaperBacktestInput): Promise<PaperBacktest | null> {
  const stored = listPaperPositions();
  if (stored.length === 0) return null;
  const days = Math.max(2, Math.min(365, Math.floor(Number(input?.days) || 90)));
  const cadence = Math.max(1, Math.min(days, Math.floor(Number(input?.rebalanceEveryDays) || 7)));

  // Fetch each asset's daily closes (cached; cold fetches spaced to dodge 429s),
  // trimmed to the requested window.
  const closesById: Record<string, number[]> = {};
  for (let i = 0; i < stored.length; i++) {
    const coin = paperCoinMeta(stored[i]!.asset);
    if (i > 0) await sleep(LONG_TERM_FETCH_GAP_MS);
    const closes = await getClosesCached(coin);
    if (closes.length > 0) closesById[stored[i]!.asset.id] = closes.slice(-days);
  }

  const positions: PaperWalletPosition[] = stored.map((p) => ({
    assetId: p.asset.id,
    symbol: p.asset.symbol,
    quantity: p.quantity,
  }));
  const band = currentSettings().rebalanceBandPct;
  const stored2 = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: band };
  const targets = input?.useAllocationTargets ? stored2.targets : undefined;
  return backtestPaperWallet(positions, closesById, {
    rebalanceEveryDays: cadence,
    now: Date.now(),
    ...(targets && targets.length > 0 ? { targets } : {}),
  });
}

// ---------------------------------------------------------------------------
// Coinbase import (read-only API key → holdings as lots). Optional, fail-safe.
// ---------------------------------------------------------------------------

const COINBASE_CREDENTIALS_MARKER = 'credentials.coinbase.v2';
const GEMINI_CREDENTIALS_MARKER = 'credentials.gemini.v2';

function credentialConfigured(marker: string, database: Db | null = db): boolean {
  return database ? getSetting(marker, database) === '1' : false;
}

function setCredentialConfigured(marker: string, configured: boolean, database: Db | null = db): void {
  if (database) setSetting(marker, configured ? '1' : '0', database);
}

/** Read the single Coinbase credential record only for a user-triggered sync. */
async function coinbaseCreds(): Promise<{ credentials: CoinbaseCredentials | null; error: string | null }> {
  if (!credentialConfigured(COINBASE_CREDENTIALS_MARKER)) {
    return { credentials: null, error: 'Not connected' };
  }
  if (!secretStore) return { credentials: null, error: 'Keychain is unavailable' };
  const stored = await readSecret(secretStore, 'coinbase-credentials');
  if (!stored.found) {
    return { credentials: null, error: `Could not access Coinbase credentials: ${stored.reason}` };
  }
  const credentials = parseCoinbaseCredentials(stored.value);
  return credentials
    ? { credentials, error: null }
    : { credentials: null, error: 'Stored Coinbase credentials are invalid. Reconnect Coinbase.' };
}

async function getCoinbaseStatus(): Promise<CoinbaseStatus> {
  return { connected: credentialConfigured(COINBASE_CREDENTIALS_MARKER) };
}

function coinbaseAccountHttp(credentials: CoinbaseCredentials): HttpClient {
  return createFullHttpClient({
    fetch: createCoinbaseSignedFetch(credentials),
    ...(rateRegistry ? { rateLimiter: rateRegistry.forDomain(COINBASE_API_HOST) } : {}),
  });
}

async function probeCoinbase(http: HttpClient): Promise<string | null> {
  const probe = await http.getJson(`https://${COINBASE_API_HOST}/api/v3/brokerage/accounts?limit=1`);
  if (probe.ok) return null;
  const hint = probe.status === 401 ? 'invalid or non-read key?' : `HTTP ${probe.status}`;
  return `Coinbase request failed (${hint})`;
}

async function importCoinbaseWithHttp(
  http: HttpClient,
  epoch: number,
  dbRef: Db | null,
): Promise<CoinbaseSyncResult> {
  if (!dbRef) return { imported: 0, error: 'No database', portfolio: await getPortfolioView() };
  try {
    const { lots, disposals } = await importCoinbaseLedger({
      http,
      method: currentSettings().costBasisMethod,
    });
    if (epoch !== walletEpoch) {
      return {
        imported: 0,
        error: 'Wallet was switched during sync — cancelled.',
        portfolio: await getPortfolioView(),
      };
    }
    const persist = dbRef.transaction(() => {
      deleteLotsBySource('coinbase', dbRef);
      deleteDisposalsBySource('coinbase', dbRef);
      saveTaxLots(lots, dbRef);
      insertDisposals(disposals, dbRef);
    });
    persist();
    void recordSnapshot();
    return { imported: lots.length, error: null, portfolio: await getPortfolioView() };
  } catch (error) {
    return {
      imported: 0,
      error: error instanceof Error ? error.message : String(error),
      portfolio: await getPortfolioView(),
    };
  }
}

async function connectCoinbase(input: CoinbaseConnectInput): Promise<CoinbaseConnectResult> {
  const epoch = walletEpoch;
  const dbRef = db;
  const storeRef = secretStore;
  let validatedHttp: HttpClient | null = null;
  return connectAndSyncCoinbase(input, {
    status: getCoinbaseStatus,
    portfolio: getPortfolioView,
    async validate(credentials) {
      if (!storeRef || !dbRef) return 'Secure credential storage is unavailable.';
      const http = coinbaseAccountHttp(credentials);
      const error = await probeCoinbase(http);
      if (error) return error;
      if (epoch !== walletEpoch) return 'Wallet was switched during connection — cancelled.';
      validatedHttp = http;
      return null;
    },
    async save(credentials) {
      if (!storeRef || !dbRef || epoch !== walletEpoch) {
        throw new Error('Wallet was switched during connection — cancelled.');
      }
      await storeRef.set('coinbase-credentials', serializeCoinbaseCredentials(credentials));
      if (epoch !== walletEpoch) {
        throw new Error('Wallet was switched during connection — cancelled.');
      }
      setCredentialConfigured(COINBASE_CREDENTIALS_MARKER, true, dbRef);
    },
    async sync(credentials) {
      const http = validatedHttp ?? coinbaseAccountHttp(credentials);
      return importCoinbaseWithHttp(http, epoch, dbRef);
    },
  });
}

async function disconnectCoinbase(): Promise<CoinbaseDisconnectResult> {
  if (secretStore) await secretStore.delete('coinbase-credentials');
  setCredentialConfigured(COINBASE_CREDENTIALS_MARKER, false);
  if (db) {
    deleteLotsBySource('coinbase', db);
    deleteDisposalsBySource('coinbase', db);
  }
  return { status: { connected: false }, portfolio: await getPortfolioView() };
}

/**
 * Import current Coinbase holdings as `coinbase`-sourced lots, replacing any
 * prior ones in a single transaction. Fail-safe: a probe validates auth first,
 * and any error leaves the existing ledger untouched.
 */
async function syncCoinbase(): Promise<CoinbaseSyncResult> {
  const epoch = walletEpoch;
  const dbRef = db;
  const loaded = await coinbaseCreds();
  if (!loaded.credentials) {
    return { imported: 0, error: loaded.error, portfolio: await getPortfolioView() };
  }
  try {
    const http = coinbaseAccountHttp(loaded.credentials);
    const probeError = await probeCoinbase(http);
    if (probeError) return { imported: 0, error: probeError, portfolio: await getPortfolioView() };
    return importCoinbaseWithHttp(http, epoch, dbRef);
  } catch (error) {
    return {
      imported: 0,
      error: error instanceof Error ? error.message : String(error),
      portfolio: await getPortfolioView(),
    };
  }
}

// ---------------------------------------------------------------------------
// On-chain wallet import (read-only address → native balances as lots).
// ---------------------------------------------------------------------------

const WALLETS_KEY = 'wallets';
const WALLET_CHAINS: WalletChain[] = ['bitcoin', 'ethereum', 'solana'];

function listWallets(): TrackedWallet[] {
  if (!db) return [];
  const raw = getSetting(WALLETS_KEY, db);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (w): w is TrackedWallet =>
        !!w &&
        typeof w === 'object' &&
        typeof (w as TrackedWallet).id === 'string' &&
        WALLET_CHAINS.includes((w as TrackedWallet).chain) &&
        typeof (w as TrackedWallet).address === 'string',
    );
  } catch {
    return [];
  }
}

function addWallet(input: WalletAddInput): TrackedWallet[] {
  const chain = input?.chain;
  const address = typeof input?.address === 'string' ? input.address.trim() : '';
  if (db && WALLET_CHAINS.includes(chain) && address) {
    const wallets = listWallets();
    if (!wallets.some((w) => w.chain === chain && w.address === address)) {
      const label = typeof input.label === 'string' ? input.label.trim() : '';
      wallets.push({ id: randomUUID(), chain, address, ...(label ? { label } : {}) });
      setSetting(WALLETS_KEY, JSON.stringify(wallets), db);
    }
  }
  return listWallets();
}

function removeWallet(id: string): TrackedWallet[] {
  if (db && typeof id === 'string') {
    setSetting(WALLETS_KEY, JSON.stringify(listWallets().filter((w) => w.id !== id)), db);
  }
  return listWallets();
}

const shortAddr = (a: string): string => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/**
 * Read native balances for every tracked wallet and import them as `onchain`
 * lots, replacing prior ones in a single transaction. Fail-safe per wallet.
 */
async function syncWallets(): Promise<WalletSyncResult> {
  const dbRef = db;
  if (!dbRef || !walletHttp) {
    return { imported: 0, errors: ['Not ready'], portfolio: await getPortfolioView() };
  }
  const now = Date.now();
  const lots: TaxLot[] = [];
  const errors: string[] = [];
  for (const w of listWallets()) {
    const balance = await fetchWalletBalance(walletHttp, w.chain, w.address);
    if (balance === null) {
      errors.push(`${w.chain} ${shortAddr(w.address)}: couldn't fetch`);
      continue;
    }
    if (balance > 0) lots.push(walletLot(w.chain, w.address, balance, now));
  }
  const persist = dbRef.transaction(() => {
    deleteLotsBySource('onchain', dbRef);
    saveTaxLots(lots, dbRef);
  });
  persist();
  void recordSnapshot();
  return { imported: lots.length, errors, portfolio: await getPortfolioView() };
}

// ---------------------------------------------------------------------------
// Watchlist — read-only tracking of OTHER people's public wallets (politicians /
// government / etc.). Separate from the user's holdings: never imported into the
// lot ledger. Seed entries ship with the app; users add their own. Balances are
// fetched live (best-effort) and never persisted.
// ---------------------------------------------------------------------------

const WATCHLIST_KEY = 'watchlist';

/** Native asset per chain, for pricing a watched wallet's balance. */
const CHAIN_ASSET: Record<WalletChain, AssetRef> = {
  bitcoin: { id: 'BTC', symbol: 'BTC', name: 'Bitcoin', coinbaseProductId: 'BTC-USD', coingeckoId: 'bitcoin' },
  ethereum: { id: 'ETH', symbol: 'ETH', name: 'Ethereum', coinbaseProductId: 'ETH-USD', coingeckoId: 'ethereum' },
  solana: { id: 'SOL', symbol: 'SOL', name: 'Solana', coinbaseProductId: 'SOL-USD', coingeckoId: 'solana' },
};

function listUserWatchEntries(): WatchEntry[] {
  if (!db) return [];
  const raw = getSetting(WATCHLIST_KEY, db);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((e) => {
      const id = typeof (e as WatchEntry)?.id === 'string' ? (e as WatchEntry).id : randomUUID();
      const entry = sanitizeWatchEntry(e as WatchEntryInput, id);
      return entry ? [entry] : [];
    });
  } catch {
    return [];
  }
}

/** Seed entries first, then the user's own. Seeds aren't removable or duplicated. */
function listWatchEntries(): WatchEntry[] {
  const seedAddrs = new Set(SEED_WATCHLIST.map((e) => `${e.chain}:${e.address.toLowerCase()}`));
  const user = listUserWatchEntries().filter((e) => !seedAddrs.has(`${e.chain}:${e.address.toLowerCase()}`));
  return [...SEED_WATCHLIST, ...user];
}

async function getWatchlist(): Promise<WatchlistView> {
  const entries = listWatchEntries();
  // Price the native assets in play once.
  const chains = [...new Set(entries.map((e) => e.chain))];
  const prices = await priceAssets(chains.map((c) => CHAIN_ASSET[c]));
  const valued = await Promise.all(
    entries.map(async (e): Promise<WatchEntryView> => {
      const balance = walletHttp ? await fetchWalletBalance(walletHttp, e.chain, e.address) : null;
      const priceUsd = prices[CHAIN_ASSET[e.chain].id] ?? null;
      const valueUsd = balance !== null && priceUsd !== null ? balance * priceUsd : null;
      return { ...e, balance, priceUsd, valueUsd };
    }),
  );
  return { entries: valued, asOf: Date.now() };
}

async function addWatchEntry(input: WatchEntryInput): Promise<WatchlistView> {
  const entry = sanitizeWatchEntry(input, randomUUID());
  if (db && entry) {
    const dup = listWatchEntries().some(
      (e) => e.chain === entry.chain && e.address.toLowerCase() === entry.address.toLowerCase(),
    );
    if (!dup) setSetting(WATCHLIST_KEY, JSON.stringify([...listUserWatchEntries(), entry]), db);
  }
  return getWatchlist();
}

async function removeWatchEntry(id: string): Promise<WatchlistView> {
  if (db && typeof id === 'string') {
    setSetting(WATCHLIST_KEY, JSON.stringify(listUserWatchEntries().filter((e) => e.id !== id)), db);
  }
  return getWatchlist();
}

// ---------------------------------------------------------------------------
// Advisor (onboarding + Q&A). AI via optional Gemini key; scripted fallback
// lives in the renderer. The user's PORTFOLIO is never sent to the AI — only a
// public LIVE MARKET DATA snapshot (Fear & Greed, the app's long-term action
// signals, top 24h movers) so Iznob's directional guidance is grounded in the
// same feeds the app shows, not the model's stale memory.
// ---------------------------------------------------------------------------

const ADVISOR_MODEL_KEY = 'advisor_model';
const ADVISOR_WELCOME_KEY = 'advisor_seen_welcome';

function advisorModel(): string {
  return (db ? getSetting(ADVISOR_MODEL_KEY, db) : null) || DEFAULT_GEMINI_MODEL;
}
async function advisorKey(): Promise<string | null> {
  if (secretStore && credentialConfigured(GEMINI_CREDENTIALS_MARKER)) {
    const r = await readSecret(secretStore, 'gemini-api-key');
    if (r.found) return r.value;
  }
  // Dev/personal fallback: a key in the environment (.env GEMINI_API_KEY).
  const env = process.env['GEMINI_API_KEY'];
  return env && env.trim() ? env.trim() : null;
}
async function getAdvisorStatus(): Promise<AdvisorStatus> {
  const env = process.env['GEMINI_API_KEY'];
  return {
    aiConnected:
      credentialConfigured(GEMINI_CREDENTIALS_MARKER) || (typeof env === 'string' && !!env.trim()),
    model: advisorModel(),
    seenWelcome: db ? getSetting(ADVISOR_WELCOME_KEY, db) === '1' : false,
  };
}
async function connectAdvisor(key: string): Promise<AdvisorStatus> {
  if (secretStore && typeof key === 'string' && key.trim()) {
    await secretStore.set('gemini-api-key', key.trim());
    setCredentialConfigured(GEMINI_CREDENTIALS_MARKER, true);
  }
  return getAdvisorStatus();
}
async function disconnectAdvisor(): Promise<AdvisorStatus> {
  if (secretStore) await secretStore.delete('gemini-api-key');
  setCredentialConfigured(GEMINI_CREDENTIALS_MARKER, false);
  return getAdvisorStatus();
}
async function setAdvisorModelSetting(model: string): Promise<AdvisorStatus> {
  if (db && typeof model === 'string' && model.trim()) setSetting(ADVISOR_MODEL_KEY, model.trim(), db);
  return getAdvisorStatus();
}
function markAdvisorWelcomeSeen(): void {
  if (db) setSetting(ADVISOR_WELCOME_KEY, '1', db);
}

function containsProfanity(text: string): boolean {
  return /\b(fuck|fucking|shit|bullshit|damn|ass|asshole|bitch|crap|wtf)\b/i.test(text);
}

function wantsTechnicalAdvisorResponse(text: string): boolean {
  return /\b(technical|technically|deep dive|detailed|details|under the hood|internals?|math|formula|algorithm|implementation|explain exactly|why exactly|advanced)\b/i.test(text);
}

/** Synthesize Iznob's voice via Gemini TTS; null → renderer uses the system voice. */
async function synthSpeech(input: SynthSpeechInput) {
  const key = await advisorKey();
  const text = typeof input?.text === 'string' ? input.text.slice(0, 1500) : '';
  if (!key || !geminiHttp || !text.trim()) return null;
  const voice = typeof input?.voice === 'string' && input.voice ? input.voice : DEFAULT_AI_VOICE;
  return synthesizeSpeech(geminiHttp, { apiKey: key, voice, text });
}

/**
 * A compact, live market snapshot fed to the advisor so its directional guidance
 * is grounded in the app's own feeds, not the model's training memory. Pulls only
 * cheap/cached sources — Fear & Greed, the markets board, and the long-term cache
 * if already warm — so a question never blocks on a cold long-term fetch. Returns
 * '' when nothing is available (Iznob then says he has no live read).
 */
/**
 * Compact readout of the paper bot's live state for Iznob — Kokibot "talking"
 * to the advisor. STRICTLY explanatory: the prompt forbids Iznob from claiming
 * any control, and nothing the LLM says flows back into strategy decisions
 * (LLM-as-explainer, never LLM-as-authority — the research reports' line).
 * Cheap by design: built from cached picks + one bot-view read, only when the
 * user actually asks Iznob something.
 */
async function buildBotContext(): Promise<string> {
  try {
    const bot = await getBotView();
    const lines: string[] = ['KOKIBOT (the paper trading bot) LIVE STATE:'];
    lines.push(
      `- status: ${bot.state.killed ? 'HALTED by kill switch' : bot.armed ? 'armed (paper mode)' : 'tracking only (not armed)'}${bot.monitorEnabled ? ', activity monitor on' : ''}`,
    );
    const running = bot.state.resolvedStrategy ?? 'none';
    lines.push(
      `- strategy: ${bot.state.strategy === 'auto' ? `Auto mode, currently running ${running}` : running}${bot.state.pickReason ? ` — pick reason: ${bot.state.pickReason}` : ''}`,
    );
    if (bot.exposure) {
      lines.push(
        `- sizing: ${bot.exposure.investedPct.toFixed(0)}% invested / ${bot.exposure.cashPct.toFixed(0)}% cash; targets ${bot.targets.map((t) => `${t.symbol} ${t.weightPct.toFixed(0)}%`).join(', ')}`,
      );
    } else if (bot.planSource) {
      lines.push('- sizing: no allocation targets saved yet, so the bot has nothing to manage.');
    }
    if (bot.dryPowderUsd > 0) {
      lines.push(
        `- dry powder: $${bot.dryPowderUsd.toFixed(2)} in stablecoins — treated as cash, redeployed only when the strategy's tested re-entry conditions fire (trend resuming / volatility normalizing), never on dip guesses.`,
      );
    }
    if (bot.managedBudget) {
      lines.push(
        `- managed budget: the user explicitly granted $${bot.managedBudget.amountUsd} (funding preference: ${bot.managedBudget.fundingSource === 'debit_card' ? 'debit card (~3-4% fee per purchase)' : 'USDC balance (~0.6% per trade)'}) — PAPER only today.`,
      );
    }
    if (bot.plan) {
      lines.push(
        bot.plan.wouldTrade
          ? `- next action (dry-run): ${bot.plan.legs.map((l) => `${l.side} $${Math.round(l.amountUsd)} ${l.symbol}`).join(', ')} (~$${bot.plan.estCostUsd.toFixed(2)} est. cost)`
          : `- next action (dry-run): hold — book on target${bot.plan.skipped.length > 0 ? `; guardrails blocked ${bot.plan.skipped.length} trade(s): ${bot.plan.warnings[0] ?? bot.plan.skipped[0]?.reason ?? ''}` : ''}`,
      );
    }
    if (lastBacktestMeta) {
      lines.push(
        `- evidence: scoreboard verdict "${lastBacktestMeta.verdict}" over ${lastBacktestMeta.days} tradeable days (LIVE trading stays hard-disabled until the evidence gate is fully met).`,
      );
    }
    const recent = bot.events.slice(0, 3).map((e) => `${e.title}`).join(' | ');
    if (recent) lines.push(`- recent activity: ${recent}`);
    lines.push(
      'Rules for you: you can EXPLAIN the bot and its reasoning in plain words, but you do not control it and must never claim to have changed, traded, or configured anything. Trading decisions come only from the tested strategy engine; everything is paper money.',
    );
    return lines.join('\n');
  } catch {
    return '';
  }
}

async function buildMarketContext(): Promise<string> {
  const lines: string[] = [];

  const fg = await getFearGreed();
  if (fg) lines.push(`Fear & Greed: ${fg.value}/100 (${fg.classification}).`);

  // The app's own long-term read on majors — action + rationale + RSI/trend.
  // Use the existing cache only; never force a slow cold computation here.
  const signals = longTermCache?.signals ?? [];
  if (signals.length > 0) {
    lines.push("Long-term signals (the app's own read on majors):");
    for (const s of signals.slice(0, 12)) {
      const bits = [
        s.priceUsd != null ? `$${s.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : null,
        s.change24hPct != null ? `${s.change24hPct >= 0 ? '+' : ''}${s.change24hPct.toFixed(1)}% 24h` : null,
        s.rsi != null ? `RSI ${Math.round(s.rsi)}` : null,
        s.pctFromTrend != null ? `${s.pctFromTrend >= 0 ? '+' : ''}${s.pctFromTrend.toFixed(0)}% vs 200d` : null,
      ].filter(Boolean);
      lines.push(`- ${s.symbol}: ${s.action.toUpperCase()} — ${s.rationale}${bits.length ? ` (${bits.join(', ')})` : ''}`);
    }
  }

  // Biggest 24h movers from the markets board (single cached fetch).
  const markets = await getMarkets();
  const movers = markets
    .filter((m) => m.change24hPct != null)
    .sort((a, b) => Math.abs(b.change24hPct!) - Math.abs(a.change24hPct!))
    .slice(0, 6);
  if (movers.length > 0) {
    lines.push(
      'Biggest 24h movers: ' +
        movers.map((m) => `${m.symbol} ${m.change24hPct! >= 0 ? '+' : ''}${m.change24hPct!.toFixed(1)}%`).join(', ') +
        '.',
    );
  }

  // Today's headlines + official policy items (readout — cached 15m, free feeds).
  const news = await getNewsView().catch(() => null);
  if (news && news.headlines.length > 0) {
    lines.push(
      'Latest crypto headlines: ' + news.headlines.slice(0, 5).map((n) => `"${n.title}" (${n.source})`).join('; ') + '.',
    );
  }
  if (news && news.policy.length > 0) {
    lines.push(
      'Recent official policy items: ' + news.policy.slice(0, 3).map((p) => `"${p.title}" (${p.source})`).join('; ') + '.',
    );
  }

  if (lines.length === 0) return '';
  return `LIVE MARKET DATA (as of now, from the app's feeds — base any market guidance on THIS, not memory):\n${lines.join('\n')}`;
}

/** Ask the AI advisor; null when no key/failure → the renderer uses scripted help. */
async function askAdvisor(input: AdvisorAskInput): Promise<string | null> {
  const key = await advisorKey();
  const question = typeof input?.question === 'string' ? input.question.trim() : '';
  if (!key || !geminiHttp || !question) return null;
  const prior = (Array.isArray(input?.history) ? input.history : [])
    .filter(
      (t): t is AdvisorTurn =>
        !!t && (t.role === 'user' || t.role === 'model') && typeof t.text === 'string',
    )
    .slice(-10);
  const name = typeof input.userName === 'string' ? input.userName.trim().slice(0, 40) : '';
  const market = await buildMarketContext().catch(() => '');
  const botContext = await buildBotContext();
  const recentText = [question, ...prior.slice(-3).map((t) => t.text)].join('\n');
  const canMirrorProfanity = currentSettings().iznobSwearing && containsProfanity(recentText);
  const tone = canMirrorProfanity
    ? 'The user used profanity recently, so you may lightly mirror that tone if it feels natural. Use at most one mild profanity in the answer; stay professional, helpful, and never use slurs.'
    : 'Use a clean, professional tone. Do not swear or use profanity unless the user swears first in this conversation and the app explicitly allows mirroring.';
  const depth = wantsTechnicalAdvisorResponse(question)
    ? 'Response depth: the user asked for technical detail. You may explain internals or math, but keep it organized and connect each technical point to the practical meaning.'
    : 'Response depth: default to simple mode. Keep this answer brief and plain-English; avoid technical detail unless it is necessary to answer the question.';
  const language = input.language === 'es'
    ? 'Language: answer in Spanish by default. If the user clearly asks in English, follow that message.'
    : 'Language: answer in English by default. If the user clearly asks in Spanish, follow that message.';
  const extra = [
    name ? `The user's name is ${name}; address them by it occasionally and warmly.` : '',
    tone,
    depth,
    language,
    market,
    botContext,
  ]
    .filter(Boolean)
    .join('\n\n');
  return askGemini(geminiHttp, {
    apiKey: key,
    model: advisorModel(),
    history: [...prior, { role: 'user', text: question }],
    ...(extra ? { extraSystem: extra } : {}),
  });
}

// ---------------------------------------------------------------------------
// Social "intuition" layer — confluence modifier (§1A / [[17]] Phase E).
// Two independent reads per coin → consensus: CoinGecko community signals
// (quantitative, FREE + keyless — the primary) + Gemini (qualitative, reuses the
// advisor key). Both fail-safe; a MODIFIER only, never a trigger, never overrides
// trend/regime. (Superseded the paywalled LunarCrush feed — free default path.)
// ---------------------------------------------------------------------------

async function getSocialStatus(): Promise<{
  geminiConnected: boolean;
  primaryConnected: boolean;
  primarySource: 'coingecko' | null;
}> {
  return {
    geminiConnected: (await getAdvisorStatus()).aiConnected,
    // CoinGecko is keyless: the primary read is available whenever market data is.
    primaryConnected: marketHttp !== null,
    primarySource: marketHttp !== null ? 'coingecko' : null,
  };
}

/**
 * Build the social consensus for the majors (+ any held coins), on demand. For each
 * coin: fetch CoinGecko community signals (free/keyless — the primary) + ask Gemini
 * for a directional read over the coin's PUBLIC market context (if connected), then
 * combine. Slow (one Gemini call per coin) so it's caller-triggered, not polled.
 * Degrade-safe: no market data / no Gemini key → the affected read is simply null.
 */
async function getSocialConsensus(): Promise<SocialView> {
  const geminiK = await advisorKey();
  const now = Date.now();
  const status = {
    geminiConnected: geminiK !== null,
    primaryConnected: marketHttp !== null,
    primarySource: (marketHttp !== null ? 'coingecko' : null) as 'coingecko' | null,
  };
  if (!geminiK && !marketHttp) return { consensus: [], ...status, asOf: now };

  // Warm long-term reads (cached) for per-coin context; global Fear & Greed.
  await getLongTermSignals().catch(() => []);
  const signals = longTermCache?.signals ?? [];
  const fg = await getFearGreed();
  const held = new Set((await pricedHoldings()).map((h) => h.asset.symbol.toUpperCase()));

  // Rank: held coins first, then the rest of the majors; cap to keep AI calls bounded.
  const ranked = [...signals].sort(
    (a, b) => Number(held.has(b.symbol.toUpperCase())) - Number(held.has(a.symbol.toUpperCase())),
  );
  const picked = ranked.slice(0, 8);

  // Trending list (fetched once) → a 1-based rank per CoinGecko id for the attention tilt.
  const trendingRank = new Map<string, number>();
  if (marketHttp) {
    const trending = await getTrending().catch(() => []);
    trending.forEach((c, i) => trendingRank.set(c.id, i + 1));
  }

  const out: SocialView['consensus'] = [];
  for (const s of picked) {
    const signal: SocialSignal | null = marketHttp
      ? await fetchCoinGeckoSocialSignal(marketHttp, s.id, s.symbol, trendingRank.get(s.id) ?? null).catch(
          () => null,
        )
      : null;
    let judgment: SocialJudgment | null = null;
    if (geminiK && geminiHttp) {
      const context = {
        priceUsd: s.priceUsd,
        change24hPct: s.change24hPct,
        rsi: s.rsi,
        longTermAction: s.action,
        fearGreed: fg?.value ?? null,
        galaxyScore: signal?.galaxyScore ?? null,
        socialSentiment: signal?.sentiment ?? null,
        ...(s.pctFromTrend != null
          ? { trend: s.pctFromTrend >= 0 ? 'above 200-day trend' : 'below 200-day trend' }
          : {}),
      };
      judgment = await askGeminiSocialJudge(geminiHttp, geminiK, {
        symbol: s.symbol,
        name: s.name,
        context,
      }).catch(() => null);
    }
    out.push(combineSocialConsensus(s.symbol.toUpperCase(), signal, judgment));
  }

  // Most actionable first: strongest |modifier| with meaningful confidence.
  out.sort((a, b) => Math.abs(b.modifier) * b.confidence - Math.abs(a.modifier) * a.confidence);
  return { consensus: out, ...status, asOf: now };
}

// ---------------------------------------------------------------------------
// Charts (Coinbase candles primary, CoinGecko OHLC fallback)
// ---------------------------------------------------------------------------

const CANDLE_TF: Record<
  CandleTimeframe,
  { granularity: CoinbaseGranularity; days: number; limit: number }
> = {
  '1H': { granularity: 60, days: 1, limit: 60 },
  '1D': { granularity: 300, days: 1, limit: 288 },
  '1W': { granularity: 3600, days: 7, limit: 168 },
  '1M': { granularity: 21600, days: 30, limit: 120 },
  '1Y': { granularity: 86400, days: 365, limit: 365 },
};

const candleCache = new Map<string, { value: CandleSeries; at: number }>();
async function getCoinCandles(coinId: string, timeframe: CandleTimeframe): Promise<CandleSeries> {
  const key = `${coinId}:${timeframe}`;
  const ttl = timeframe === '1H' || timeframe === '1D' ? 60_000 : 5 * 60_000;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.at < ttl) return cached.value;

  const coin: CoinMeta = COIN_CATALOG.find((c) => c.id === coinId) ??
    trackedCoins.find((c) => c.id === coinId) ?? {
      id: coinId,
      symbol: coinId.toUpperCase(),
      name: coinId,
      kind: 'custom',
    };
  const cfg = CANDLE_TF[timeframe];

  let candles: Ohlc[] = [];
  let source: CandleSeries['source'] = 'none';
  if (coinbaseHttp && coinbaseProduct(coin)) {
    const cb = await fetchCoinbaseCandles(coinbaseHttp, coin, cfg.granularity);
    if (cb.length > 0) {
      candles = cb.slice(-cfg.limit);
      source = 'coinbase';
    }
  }
  if (candles.length === 0 && marketHttp) {
    const cg = await fetchCoinGeckoOhlc(marketHttp, coin.id, cfg.days);
    if (cg.length > 0) {
      candles = cg;
      source = 'coingecko';
    }
  }

  if (candles.length > 0) {
    const value: CandleSeries = { candles, source };
    candleCache.set(key, { value, at: Date.now() });
    return value;
  }
  return cached?.value ?? { candles: [], source: 'none' };
}

// ---------------------------------------------------------------------------
// Long-term majors (trend + buy-the-dip, decision-support — v1.5 experiment)
// ---------------------------------------------------------------------------

const closesCache = new Map<string, { closes: number[]; at: number }>();
/** Deep-history cap: ~8 years spans two full crypto cycles for the backtests. */
const DEEP_HISTORY_MAX_DAYS = 3000;
/** Re-fetch the last cached days so a stored partial (today's) close gets finalized. */
const DEEP_HISTORY_OVERLAP_S = 2 * 86_400;

async function getClosesCached(coin: CoinMeta): Promise<number[]> {
  const c = closesCache.get(coin.id);
  if (c && Date.now() - c.at < LONG_TERM_TTL_MS) return c.closes;

  // Deep path: SQLite-cached paginated Coinbase history. First hit backfills
  // years (a dozen paged calls); afterward it's one cheap delta fetch per day.
  if (db && coinbaseHttp) {
    const latest = latestDailyCloseTime(coin.id, db);
    const fresh = await fetchCoinbaseDailyHistory(coinbaseHttp, coin, {
      maxDays: DEEP_HISTORY_MAX_DAYS,
      ...(latest !== null ? { sinceTimeS: latest - DEEP_HISTORY_OVERLAP_S } : {}),
    }).catch(() => []);
    if (fresh.length > 0) upsertDailyCloses(coin.id, fresh, db);
    const stored = listDailyCloses(coin.id, db);
    if (stored.length > 0) {
      const closes = stored.map((r) => r.close);
      closesCache.set(coin.id, { closes, at: Date.now() });
      return closes;
    }
  }

  // Shallow fallback (no DB, or no Coinbase product for this coin): CoinGecko
  // 365d, then the single-page Coinbase fetch.
  if (!marketHttp) return c?.closes ?? [];
  let closes = await fetchDailyCloses(marketHttp, coin.id, 365);
  if (closes.length === 0 && coinbaseHttp) {
    closes = await fetchCoinbaseDailyCloses(coinbaseHttp, coin);
  }
  if (closes.length > 0) closesCache.set(coin.id, { closes, at: Date.now() });
  return closesCache.get(coin.id)?.closes ?? [];
}

let longTermCache: { signals: LongTermSignal[]; at: number; complete: boolean } | null = null;
const LONG_TERM_TTL_MS = 60 * 60 * 1000;
const LONG_TERM_RETRY_TTL_MS = 2 * 60 * 1000;
const LONG_TERM_FETCH_GAP_MS = 1200;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function getLongTermSignals(): Promise<LongTermSignal[]> {
  if (longTermCache) {
    const ttl = longTermCache.complete ? LONG_TERM_TTL_MS : LONG_TERM_RETRY_TTL_MS;
    if (Date.now() - longTermCache.at < ttl) return longTermCache.signals;
  }
  if (!marketHttp) return longTermCache?.signals ?? [];

  const coins = longTermCoins();
  const ticker = await getMarketPrices();
  const byId = new Map(ticker.map((c) => [c.id, c]));
  const fearGreed = await getFearGreed();
  const now = Date.now();
  const signals: LongTermSignal[] = [];

  for (let i = 0; i < coins.length; i++) {
    const coin = coins[i]!;
    const cached = closesCache.get(coin.id);
    const fresh = cached !== undefined && Date.now() - cached.at < LONG_TERM_TTL_MS;
    if (i > 0 && !fresh) await sleep(LONG_TERM_FETCH_GAP_MS);
    const closes = await getClosesCached(coin);
    if (closes.length === 0) continue;
    const a = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS, {
      fearGreed: fearGreed?.value ?? null,
    });
    const live = byId.get(coin.id);
    const unlock = await getUnlockCached(coin);
    signals.push({
      id: coin.id,
      symbol: coin.symbol,
      name: coin.name,
      action: a.action,
      rationale: a.rationale,
      priceUsd: live?.priceUsd ?? a.priceUsd,
      change24hPct: live?.change24hPct ?? null,
      pctFromTrend: a.pctFromTrend,
      rsi: a.rsi,
      bull: a.bull,
      spark: closes.slice(-60),
      volatilityPct: a.volatilityPct,
      regime: a.regime,
      backtest: backtestLongTerm(closes),
      unlock,
      asOf: now,
    });
  }

  const merged = new Map<string, LongTermSignal>();
  for (const s of longTermCache?.signals ?? []) merged.set(s.id, s);
  for (const s of signals) merged.set(s.id, s);
  const ordered = coins
    .map((c) => merged.get(c.id))
    .filter((s): s is LongTermSignal => s !== undefined);
  const complete = ordered.length === coins.length;

  if (ordered.length > 0) longTermCache = { signals: ordered, at: now, complete };
  return longTermCache?.signals ?? [];
}

async function runLongTermSim(coinId: string, windowDays: number): Promise<LongTermSim> {
  const eligible = longTermCoins();
  const coin = eligible.find((c) => c.id === coinId) ?? eligible[0] ?? MAJOR_COINS[0]!;
  const closes = await getClosesCached(coin);
  return {
    id: coin.id,
    symbol: coin.symbol,
    name: coin.name,
    windowDays,
    backtest:
      closes.length > 0 ? backtestLongTerm(closes, DEFAULT_LONG_TERM_PARAMS, { windowDays }) : null,
    asOf: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Alerts — watch the portfolio for things worth surfacing (allocation drift past
// the band, a major changing its long-term regime, big 24h moves on held coins),
// fire a native OS notification when something new crosses, and keep a small
// history the header bell reads. State lives in app_settings. A timer ticks every
// few minutes; the renderer polls getAlerts for the badge.
// ---------------------------------------------------------------------------

const ALERTS_CONFIG_KEY = 'alerts_config';
const ALERTS_FIRED_KEY = 'alerts_fired';
const ALERTS_ACTIONS_KEY = 'alerts_actions';
const ALERTS_LOG_KEY = 'alerts_log';
const ALERTS_READ_AT_KEY = 'alerts_read_at';
const ALERTS_PRICE_TARGETS_KEY = 'alerts_price_targets';
const ALERTS_LOG_CAP = 50;
const ALERT_TICK_MS = 3 * 60_000;

const ALERT_COOLDOWN_MS: Record<AlertKind, number> = {
  allocation_drift: 6 * 60 * 60_000,
  regime_change: 60 * 60_000,
  big_move: 12 * 60 * 60_000,
  // Price targets are one-shot (disabled on fire); the cooldown is only a safety net.
  price_target: 60 * 60_000,
  // Policy items are deduped by URL (seen-set); cooldown is only a safety net.
  policy_event: 60 * 60_000,
  // Evidence moves are compared once per recorded day; cooldown is a safety net.
  evidence_change: 12 * 60 * 60_000,
  paper_trade: 60 * 60_000,
  paper_profit: 6 * 60 * 60_000,
  algo_alpha: 12 * 60 * 60_000,
};

let alertTimer: ReturnType<typeof setInterval> | null = null;
let backgroundMonitorBlockerId: number | null = null;

function formatUsd(n: number): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function startBackgroundMonitorBlocker(): void {
  if (backgroundMonitorBlockerId !== null && powerSaveBlocker.isStarted(backgroundMonitorBlockerId)) return;
  // Keep alert/paper-monitor timers eligible to run while allowing the display to sleep.
  // Do not use `prevent-display-sleep`; screen sleep should still work to avoid burn-in.
  backgroundMonitorBlockerId = powerSaveBlocker.start('prevent-app-suspension');
}

function stopBackgroundMonitorBlocker(): void {
  if (backgroundMonitorBlockerId !== null && powerSaveBlocker.isStarted(backgroundMonitorBlockerId)) {
    powerSaveBlocker.stop(backgroundMonitorBlockerId);
  }
  backgroundMonitorBlockerId = null;
}

function readJsonSetting<T>(key: string, fallback: T): T {
  if (!db) return fallback;
  const raw = getSetting(key, db);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function alertRules(): AlertRulesConfig {
  return { ...DEFAULT_ALERT_RULES, ...readJsonSetting<Partial<AlertRulesConfig>>(ALERTS_CONFIG_KEY, {}) };
}

function alertLog(): Alert[] {
  return readJsonSetting<Alert[]>(ALERTS_LOG_KEY, []);
}

function isPaperAlert(alert: Alert): boolean {
  return alert.kind === 'paper_trade' || alert.kind === 'paper_profit' || alert.kind === 'algo_alpha';
}

function priceTargets(): PriceTarget[] {
  return readJsonSetting<PriceTarget[]>(ALERTS_PRICE_TARGETS_KEY, []);
}

function savePriceTargets(targets: PriceTarget[]): void {
  if (db) setSetting(ALERTS_PRICE_TARGETS_KEY, JSON.stringify(targets), db);
}

function unreadCount(log: Alert[]): number {
  const readAt = Number(db ? getSetting(ALERTS_READ_AT_KEY, db) : 0) || 0;
  return log.filter((a) => a.at > readAt).length;
}

function alertsView(): AlertsView {
  const log = alertLog().filter((alert) => !isPaperAlert(alert));
  return {
    alerts: log,
    unread: unreadCount(log),
    config: alertRules(),
    priceTargets: priceTargets(),
    notificationsSupported: Notification.isSupported(),
  };
}

interface PaperAlertBatch {
  alerts: Alert[];
  wallet: PaperWalletView | null;
  monitor: StoredPaperMonitor | null;
  autoResult: PaperResult | null;
  strategy: ResolvedAutoStrategy | null;
  guardrails: ReturnType<typeof guardrailsForPortfolioSizing> | null;
  applyAutoResult: boolean;
}

async function paperAlertCandidates(config: AlertRulesConfig, now: number): Promise<PaperAlertBatch> {
  const empty: PaperAlertBatch = { alerts: [], wallet: null, monitor: null, autoResult: null, strategy: null, guardrails: null, applyAutoResult: false };
  if (!db || !config.paperEnabled) return empty;
  const alerts: Alert[] = [];
  let monitor = readPaperMonitor();
  let wallet: PaperWalletView | null = null;
  let autoResult: PaperResult | null = null;
  let strategy: ResolvedAutoStrategy | null = null;
  let guardrails: ReturnType<typeof guardrailsForPortfolioSizing> | null = null;
  let applyAutoResult = false;
  const auto = getAutoTrade();
  const paperArmed = canExecute(auto.mode, auto.killed);

  if (monitor.enabled && paperArmed) {
    wallet = await getPaperWallet();
    if (wallet.positions.length > 0 && wallet.totalUsd > 0) {
      if (monitor.baselineUsd === null || monitor.baselineUsd <= 0) {
        monitor = {
          ...monitor,
          baselineUsd: wallet.totalUsd,
          baselineAt: now,
          baselinePositions: monitor.baselinePositions.length > 0 ? monitor.baselinePositions : listPaperPositions(),
        };
        savePaperMonitor(monitor);
      } else if (config.paperProfitEnabled) {
        const returnPct = (wallet.totalUsd / monitor.baselineUsd - 1) * 100;
        const step = Math.max(1, Math.min(50, config.paperProfitStepPct));
        const milestone = Math.floor(returnPct / step) * step;
        if (milestone >= step) {
          alerts.push({
            key: `paper:profit:${milestone}`,
            kind: 'paper_profit',
            severity: 'info',
            title: `Paper wallet +${milestone}%`,
            body: `Paper wallet is up ${returnPct.toFixed(1)}% since the ${monitor.source === 'budget' ? 'budget spread' : monitor.source === 'allocator' ? 'auto allocation' : 'paper baseline'} (${formatUsd(wallet.totalUsd)} now).`,
            at: now,
          });
        }
      }

      // Profit attribution: is the algorithm actually beating (or lagging) just
      // holding the starting bag? Fire when the alpha vs buy-and-hold crosses a band.
      if (config.algoAlphaEnabled && monitor.baselineUsd !== null && monitor.baselineUsd > 0) {
        const hold = await valueBaselineHold(monitor);
        if (hold.returnPct !== null && hold.valueUsd !== null) {
          const returnPct = (wallet.totalUsd / monitor.baselineUsd - 1) * 100;
          const alpha = returnPct - hold.returnPct;
          const step = Math.max(1, config.algoAlphaPct);
          if (Math.abs(alpha) >= step) {
            const bucket = Math.trunc(alpha / step) * step; // signed milestone → de-nag
            const beating = alpha >= 0;
            const algoUsd = wallet.totalUsd - hold.valueUsd;
            alerts.push({
              key: `paper:alpha:${bucket}`,
              kind: 'algo_alpha',
              severity: 'info',
              title: `Algorithm ${beating ? 'beating' : 'lagging'} buy-and-hold by ${Math.abs(alpha).toFixed(1)}pp`,
              body: `Your paper wallet is ${beating ? 'ahead of' : 'behind'} just holding the starting bag by ${Math.abs(alpha).toFixed(1)} points — the algorithm ${beating ? 'added' : 'cost'} about ${formatUsd(algoUsd)} vs hold. Paper only.`,
              at: now,
            });
          }
        }
      }
    }
  }

  if (config.paperTradeEnabled && paperArmed && monitor.enabled && paperAutoApplyDue(now)) {
    const run = await runPaperAutoTrade(now);
    const result = run?.result ?? null;
    autoResult = result;
    strategy = run?.strategy ?? null;
    guardrails = run?.guardrails ?? null;
    const ran = run?.strategy ?? (await resolveStrategyChoice());
    if (result && result.trades.length > 0) {
      applyAutoResult = true;
      const symbols = result.trades.map((t) => `${t.side}:${t.symbol}`).sort().join(',');
      alerts.push({
        key: `paper:trade:${ran}:${symbols}`,
        kind: 'paper_trade',
        severity: 'info',
        title: `Paper auto filled ${result.trades.length} simulated trade${result.trades.length === 1 ? '' : 's'}`,
        body: `${ran} strategy moved the paper wallet by ${formatUsd(result.turnoverUsd)} with about ${formatUsd(result.costEstimate.totalCostUsd)} estimated cost. No real order was placed.`,
        at: now,
      });
    } else if (result && result.skippedTrades.length > 0 && result.warnings.length > 0) {
      const skipped = result.skippedTrades[0];
      const detail = skipped
        ? `${skipped.side.toUpperCase()} ${skipped.symbol} skipped: ${skipped.reason}.`
        : '';
      alerts.push({
        key: `paper:trade:guarded:${ran}`,
        kind: 'paper_trade',
        severity: 'info',
        title: 'Paper auto stood down',
        body: `${result.warnings[0]} ${detail} No real order was placed.`,
        at: now,
      });
    } else if (result && result.trades.length === 0) {
      alerts.push({
        key: `paper:trade:hold:${ran}`,
        kind: 'paper_trade',
        severity: 'info',
        title: 'Paper auto held',
        body: `${ran} strategy held because no confirmed trade trigger passed the current rules. No real order was placed.`,
        at: now,
      });
    }
  }

  return { alerts, wallet, monitor, autoResult, strategy, guardrails, applyAutoResult };
}

async function recordPaperActivityFromFresh(batch: PaperAlertBatch, fresh: Alert[], now: number): Promise<void> {
  let wallet = batch.wallet;

  if (batch.applyAutoResult && batch.autoResult && batch.strategy && batch.autoResult.trades.length > 0) {
    appendPaperTrades(batch.strategy, batch.autoResult);
    applyPaperResultToWallet(batch.autoResult);
    markPaperAutoApplied(batch.strategy, batch.autoResult, now);
    wallet = await getPaperWallet();
  }

  if (batch.autoResult && batch.strategy && batch.guardrails) {
    await recordLearningSnapshots(batch.strategy, batch.autoResult, batch.guardrails, now).catch(() => undefined);
  }

  if (BUILD_CHANNEL === 'lab') {
    await runKokibotWorkerChecks(false).catch(() => undefined);
  }

  if (batch.monitor?.enabled && wallet && batch.monitor.baselineUsd !== null && batch.monitor.baselineUsd > 0) {
    const point = await buildPaperEquityPoint(wallet, batch.monitor, now);
    if (point) appendPaperEquityPoint(point);
  }

  if (
    batch.autoResult &&
    batch.strategy &&
    batch.autoResult.trades.length === 0 &&
    (batch.autoResult.skippedTrades.length > 0 || batch.autoResult.warnings.length > 0 || fresh.some((a) => a.key.startsWith('paper:trade:hold')))
  ) {
    markPaperAutoApplied(batch.strategy, batch.autoResult, now);
  }

  const paperFresh = fresh.filter((a) => a.kind === 'paper_profit' || a.kind === 'paper_trade');
  if (paperFresh.length === 0) return;

  for (const alert of paperFresh) {
    const body = /no real order/i.test(alert.body) ? alert.body : `${alert.body} No real order placed.`;
    const kind: PaperActivityEvent['kind'] = alert.key.startsWith('paper:trade:guarded')
      ? 'paper_guardrail'
      : alert.kind === 'paper_profit'
        ? 'paper_profit'
        : 'paper_trade';
    const skipped = alert.key.startsWith('paper:trade:guarded') ? batch.autoResult?.skippedTrades[0] : undefined;
    const action = alert.key.startsWith('paper:trade:hold') || skipped ? 'HOLD' : undefined;
    const reasonCode = skipped
      ? reasonCodeForSkippedTrade(skipped.reason)
      : alert.key.startsWith('paper:trade:hold')
        ? 'HOLD_NO_CONFIRMED_ENTRY_SIGNAL'
        : undefined;
    const explanation = skipped
      ? `${skipped.side.toUpperCase()} ${skipped.symbol} skipped: ${skipped.reason}.`
      : reasonCode
        ? reasonLabel(reasonCode)
        : undefined;
    appendPaperEvent({
      at: alert.at,
      kind,
      title: `PAPER - ${alert.title}`,
      body,
      ...(action ? { action } : {}),
      ...(reasonCode ? { reasonCode } : {}),
      ...(explanation ? { explanation } : {}),
      ...(skipped ? { assetId: skipped.assetId, symbol: skipped.symbol } : {}),
      ...(batch.strategy && (action || reasonCode) ? { strategy: batch.strategy } : {}),
      ...(action ? { riskCheckResult: kind === 'paper_guardrail' ? 'blocked by guardrail' : 'no trade submitted', notice: actionNotice(action) } : {}),
    });
  }
}

/** Gather current state, evaluate the rules, fire fresh alerts, persist. */
/**
 * Keep the DSR evidence trail unbroken even when the scoreboard is never
 * opened: once per day, run the default-cadence backtest (it upserts today's
 * snapshot). Fire-and-forget with an in-flight guard so the 3-min alert tick
 * never blocks; the SQLite closes cache makes this a cheap delta fetch.
 */
let evidenceSnapshotInFlight = false;
function ensureDailyEvidenceSnapshot(now: number): void {
  if (!db || !marketHttp || evidenceSnapshotInFlight) return;
  const rows = listEvidenceSnapshots(db, now - 3 * 86_400_000);
  const latest = rows[rows.length - 1];
  if (latest && latest.dayMs >= dayKey(now)) return;
  evidenceSnapshotInFlight = true;
  void getStrategyBacktest(DEFAULT_SCOREBOARD_CADENCE_DAYS)
    .catch(() => null)
    .finally(() => {
      evidenceSnapshotInFlight = false;
    });
}

const EVIDENCE_ALERTED_DAY_KEY = 'evidence_alerted_day';

/**
 * Alert when the LIVE-gate evidence moves: a checklist item flips (met ↔ unmet)
 * or DSR crosses the 90%/95% marks vs the previous recorded day. Compared once
 * per recorded day (app_settings guard), then rides the normal alert pipeline.
 */
function evidenceAlertCandidates(now: number): Alert[] {
  if (!db) return [];
  const rows = listEvidenceSnapshots(db, now - 30 * 86_400_000);
  if (rows.length < 2) return [];
  const cur = rows[rows.length - 1]!;
  const prev = rows[rows.length - 2]!;
  const alertedDay = Number(getSetting(EVIDENCE_ALERTED_DAY_KEY, db)) || 0;
  if (cur.dayMs <= alertedDay) return [];
  setSetting(EVIDENCE_ALERTED_DAY_KEY, String(cur.dayMs), db);

  const out: Alert[] = [];
  const toSnap = (r: (typeof rows)[number]) => ({
    dayMs: r.dayMs,
    leader: r.leader,
    dsr: r.dsr,
    psr: r.psr,
    sigVerdict: r.sigVerdict as 'significant' | 'inconclusive' | 'no_edge' | 'insufficient_data',
    wfVerdict: r.wfVerdict as 'adds_value' | 'matches_passive' | 'lags_passive' | 'insufficient_data',
    leaderSortino: r.leaderSortino,
    holdSortino: r.holdSortino,
    passiveSortino: r.passiveSortino,
    sampleDays: r.sampleDays,
  });
  const curGate = evidenceGateChecklist(toSnap(cur));
  const prevGate = evidenceGateChecklist(toSnap(prev));
  for (const item of curGate.items) {
    const before = prevGate.items.find((i) => i.id === item.id);
    if (before && before.met !== item.met) {
      out.push({
        key: `evidence:check:${item.id}:${cur.dayMs}`,
        kind: 'evidence_change',
        severity: 'info',
        title: item.met ? `Evidence check now MET: ${item.label}` : `Evidence check slipped: ${item.label}`,
        body: `${item.detail} ${curGate.items.filter((i) => i.met).length}/${curGate.items.length} checks met toward the live gate. Paper evidence only — nothing changes automatically.`,
        at: now,
      });
    }
  }
  for (const mark of [0.9, 0.95]) {
    const was = prev.dsr ?? 0;
    const is = cur.dsr ?? 0;
    if (was < mark && is >= mark) {
      out.push({
        key: `evidence:dsr:${mark}:${cur.dayMs}`,
        kind: 'evidence_change',
        severity: 'info',
        title: `DSR crossed ${Math.round(mark * 100)}% (now ${Math.round(is * 100)}%)`,
        body: mark === 0.95
          ? 'The leading strategy cleared the deflated-Sharpe bar — the statistical check of the live gate. Evidence, not a switch: live stays disabled.'
          : 'The leading strategy is closing in on the 95% deflated-Sharpe bar.',
        at: now,
      });
    }
  }
  return out;
}

async function alertsTick(): Promise<void> {
  if (!db) return;
  const epoch = walletEpoch;
  try {
    const config = alertRules();
    const [alloc, movers] = await Promise.all([getAllocationView(), getDashboardMovers()]);
    // Long-term reads only from the warm cache — never force a cold fetch on a tick.
    const regimes = (longTermCache?.signals ?? []).map((s) => ({
      symbol: s.symbol,
      action: s.action,
      bull: s.bull,
    }));
    const drifts = alloc.allocation.slices
      .filter(
        (s): s is typeof s & { targetWeight: number; driftPct: number } =>
          s.targetWeight !== null && s.targetWeight > 0 && s.driftPct !== null,
      )
      .map((s) => ({ symbol: s.asset.symbol, driftPct: s.driftPct, bandPct: alloc.policy.rebalanceBandPct }));

    // Price targets: fetch live spot only for the armed ones (any Coinbase coin).
    const targets = priceTargets();
    const armed = targets.filter((t) => t.enabled);
    let prices: Record<string, number> = {};
    if (config.priceTargetEnabled && armed.length > 0) {
      const spot = await priceAssets(armed.map((t) => t.asset));
      prices = Object.fromEntries(
        Object.entries(spot).filter((e): e is [string, number] => typeof e[1] === 'number'),
      );
    }

    const now = Date.now();
    const { alerts: candidates, actions } = evaluateAlerts({
      drifts,
      regimes,
      movers: movers.map((m) => ({ symbol: m.symbol, change24hPct: m.change24hPct })),
      priceTargets: armed,
      prices,
      config,
      prevActions: readJsonSetting<Record<string, string>>(ALERTS_ACTIONS_KEY, {}),
      now,
    });
    const paperBatch = await paperAlertCandidates(config, now);
    candidates.push(...paperBatch.alerts);
    candidates.push(...(await policyAlertCandidates(now)));
    ensureDailyEvidenceSnapshot(now);
    candidates.push(...evidenceAlertCandidates(now));
    // The active wallet may have changed while the reads above were in flight — don't let
    // a stale tick write this wallet's alert/paper state into whatever wallet is active now.
    if (epoch !== walletEpoch || !db) return;
    setSetting(ALERTS_ACTIONS_KEY, JSON.stringify(actions), db);

    const { fresh, fired } = applyCooldown(
      candidates,
      readJsonSetting<Record<string, number>>(ALERTS_FIRED_KEY, {}),
      now,
      ALERT_COOLDOWN_MS,
    );

    // One-shot: disable any price target that fired so it never re-nags. `key` is
    // `price:<id>`; the user can re-arm it from the Alerts tab.
    const firedTargetIds = new Set(
      fresh.filter((a) => a.kind === 'price_target').map((a) => a.key.slice('price:'.length)),
    );
    if (firedTargetIds.size > 0) {
      savePriceTargets(
        targets.map((t) =>
          firedTargetIds.has(t.id) ? { ...t, enabled: false, triggeredAt: now } : t,
        ),
      );
    }

    await recordPaperActivityFromFresh(paperBatch, fresh, now);
    if (epoch !== walletEpoch || !db) return;
    setSetting(ALERTS_FIRED_KEY, JSON.stringify(fired), db);

    // Opt-in: auto-apply the top buy candidate into the paper wallet (cooldowned).
    if (epoch === walletEpoch) await maybeAutoApplyRecommendation(now);

    const globalFresh = fresh.filter((alert) => !isPaperAlert(alert));
    if (globalFresh.length === 0) return;

    // Prepend fresh alerts to the capped log (newest-first).
    const log = [...globalFresh].reverse().concat(alertLog().filter((alert) => !isPaperAlert(alert))).slice(0, ALERTS_LOG_CAP);
    setSetting(ALERTS_LOG_KEY, JSON.stringify(log), db);

    // Fire native notifications (one per fresh alert; OS coalesces if many).
    // Quiet hours suppress the OS popup + beep, but alerts still land in the log.
    const quiet =
      config.quietHoursEnabled &&
      isQuietHour(new Date(now).getHours(), config.quietStartHour, config.quietEndHour);
    if (!quiet) {
      if (config.soundEnabled) shell.beep();
      if (Notification.isSupported()) {
        for (const a of globalFresh) {
          new Notification({ title: a.title, body: a.body, silent: false }).show();
        }
      }
    }
  } catch {
    /* alerts are best-effort; never break the app on a bad tick */
  }
}

function getAlerts(): AlertsView {
  return alertsView();
}

function setAlertRules(patch: Partial<AlertRulesConfig>): AlertsView {
  if (db) {
    const next: AlertRulesConfig = { ...alertRules() };
    if (typeof patch?.driftEnabled === 'boolean') next.driftEnabled = patch.driftEnabled;
    if (typeof patch?.regimeEnabled === 'boolean') next.regimeEnabled = patch.regimeEnabled;
    if (typeof patch?.bigMoveEnabled === 'boolean') next.bigMoveEnabled = patch.bigMoveEnabled;
    if (typeof patch?.priceTargetEnabled === 'boolean') next.priceTargetEnabled = patch.priceTargetEnabled;
    if (typeof patch?.paperEnabled === 'boolean') next.paperEnabled = patch.paperEnabled;
    if (typeof patch?.paperTradeEnabled === 'boolean') next.paperTradeEnabled = patch.paperTradeEnabled;
    if (typeof patch?.paperProfitEnabled === 'boolean') next.paperProfitEnabled = patch.paperProfitEnabled;
    if (typeof patch?.algoAlphaEnabled === 'boolean') next.algoAlphaEnabled = patch.algoAlphaEnabled;
    if (typeof patch?.algoAlphaPct === 'number' && patch.algoAlphaPct > 0)
      next.algoAlphaPct = Math.min(50, patch.algoAlphaPct);
    if (typeof patch?.soundEnabled === 'boolean') next.soundEnabled = patch.soundEnabled;
    if (typeof patch?.quietHoursEnabled === 'boolean') next.quietHoursEnabled = patch.quietHoursEnabled;
    if (typeof patch?.paperProfitStepPct === 'number' && patch.paperProfitStepPct > 0)
      next.paperProfitStepPct = Math.min(50, Math.max(1, patch.paperProfitStepPct));
    if (typeof patch?.bigMovePct === 'number' && patch.bigMovePct > 0)
      next.bigMovePct = Math.min(100, patch.bigMovePct);
    if (typeof patch?.quietStartHour === 'number' && Number.isInteger(patch.quietStartHour))
      next.quietStartHour = Math.min(23, Math.max(0, patch.quietStartHour));
    if (typeof patch?.quietEndHour === 'number' && Number.isInteger(patch.quietEndHour))
      next.quietEndHour = Math.min(23, Math.max(0, patch.quietEndHour));
    setSetting(ALERTS_CONFIG_KEY, JSON.stringify(next), db);
  }
  return alertsView();
}

function markAlertsRead(): AlertsView {
  if (db) setSetting(ALERTS_READ_AT_KEY, String(Date.now()), db);
  return alertsView();
}

function clearAlerts(): AlertsView {
  if (db) {
    setSetting(ALERTS_LOG_KEY, '[]', db);
    setSetting(ALERTS_READ_AT_KEY, String(Date.now()), db);
  }
  return alertsView();
}

function addPriceTarget(input: PriceTargetInput): AlertsView {
  const asset = input ? sanitizeAssetRef(input.asset) : null;
  if (db && asset && Number.isFinite(input.price) && input.price > 0) {
    const target: PriceTarget = {
      id: randomUUID(),
      asset,
      direction: input.direction === 'below' ? 'below' : 'above',
      price: input.price,
      note: typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 80) : null,
      enabled: true,
      createdAt: Date.now(),
      triggeredAt: null,
    };
    savePriceTargets([target, ...priceTargets()]);
  }
  return alertsView();
}

function removePriceTarget(id: string): AlertsView {
  savePriceTargets(priceTargets().filter((t) => t.id !== id));
  return alertsView();
}

function setPriceTargetEnabled(id: string, enabled: boolean): AlertsView {
  savePriceTargets(
    priceTargets().map((t) =>
      // Re-arming a triggered target clears its triggered mark.
      t.id === id ? { ...t, enabled, triggeredAt: enabled ? null : t.triggeredAt } : t,
    ),
  );
  return alertsView();
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#060e07',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
    if (process.env['KOKINCRYPTO_OPEN_DEVTOOLS'] === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openHttpUrl(url);
    return { action: 'deny' };
  });
}

// ---------------------------------------------------------------------------
// Core initialization — DB + the free/keyless market HTTP clients
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Wallet profiles — one SQLite file per named wallet, a small JSON manifest
// (outside any wallet's db) records which wallets exist and which is active.
// ---------------------------------------------------------------------------

/** Directory holding wallet-profiles.json and every wallet's db file: userData when
 * packaged, the same directory the legacy default db path already resolves to in dev. */
function resolveWalletsDir(): string {
  return app.isPackaged ? app.getPath('userData') : dirname(defaultConfig.databasePath);
}

function walletManifestPath(): string {
  return join(resolveWalletsDir(), 'wallet-profiles.json');
}

/** Read the manifest from disk, or false if the wallet-profile system isn't active in this
 * run (an explicit KOKINCRYPTO_DB_PATH override is set — dev/test bypass, unchanged). */
function currentManifest(): WalletManifest | null {
  if (activeWalletId === null) return null;
  return loadWalletManifest(walletManifestPath());
}

/**
 * Switch the active wallet: pause the alert timer, close the current db, open the target
 * wallet's db (creating + migrating it if this is its first use), reload the runtime state
 * that's derived from the db, and persist the new active wallet + its lastOpenedAt.
 * Modeled on the existing restoreData() close/reopen precedent.
 */
async function switchActiveWallet(walletId: string): Promise<WalletProfileRecord | null> {
  const manifest = currentManifest();
  const record = manifest?.wallets.find((w) => w.id === walletId);
  if (!manifest || !record) return null;
  if (walletId === activeWalletId) return record;

  if (alertTimer) {
    clearInterval(alertTimer);
    alertTimer = null;
  }
  db?.close();
  db = null; // in-flight handlers with an `if (!db) return` guard now bail safely
  walletEpoch++;

  activeDbPath = join(resolveWalletsDir(), record.dbFilename);
  db = openDatabase(activeDbPath); // creates + migrates if this wallet's db is new
  activeWalletId = walletId;
  reloadRuntimeStateFromDb();

  const updated = markWalletOpened(manifest, walletId);
  saveWalletManifestAtomic(walletManifestPath(), updated);

  alertTimer = setInterval(() => void alertsTick(), ALERT_TICK_MS);
  return record;
}

async function initCore(): Promise<void> {
  const { config } = await loadConfigAsync();
  appConfig = config;
  // The default databasePath is relative ('./data/...'), which only resolves when the CWD
  // is the repo root (dev); the wallet system below puts wallet db files in the per-user
  // app-data dir in a packaged app instead. An explicit KOKINCRYPTO_DB_PATH override
  // (config.databasePath !== default) bypasses the wallet-profile system entirely and is
  // honored verbatim — dev/test behavior is unchanged in that mode.
  const usingDefaultDbPath = config.databasePath === defaultConfig.databasePath;
  if (usingDefaultDbPath) {
    const walletsDir = resolveWalletsDir();
    const legacyDbFilename = BUILD_CHANNEL === 'lab' ? 'kokincrypto-lab.db' : 'kokintrader.db';
    const manifestPath = walletManifestPath();
    let manifest = loadWalletManifest(manifestPath);
    if (!manifest || manifest.wallets.length === 0) {
      // Distinguish a real upgrade (pre-existing single-wallet data) from a fresh
      // install — only the former shows the one-time "now organized as Main Wallet" banner.
      justMigratedToMainWallet = existsSync(join(walletsDir, legacyDbFilename));
      manifest = buildDefaultManifest(legacyDbFilename);
      saveWalletManifestAtomic(manifestPath, manifest);
    }
    const record = manifest.wallets.find((w) => w.id === manifest.activeWalletId) ?? manifest.wallets[0]!;
    activeWalletId = record.id;
    activeDbPath = join(walletsDir, record.dbFilename);
  } else {
    activeWalletId = null;
    activeDbPath = config.databasePath;
  }
  db = openDatabase(activeDbPath);
  secretStore = createKeytarStore(() => activeWalletId);
  loadTrackedCoins();
  userSettings = loadUserSettings(config);

  rateRegistry = createRateLimiterRegistry();
  marketHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(COINGECKO_HOST) });
  coinbaseHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(COINBASE_HOST) });
  assetCatalog = createCoinbaseAssetCatalog(coinbaseHttp);
  fngHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(FNG_HOST) });
  unlockHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(UNLOCKS_HOST) });
  yieldsHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(YIELDS_HOST) });
  walletHttp = createFullHttpClient();
  geminiHttp = createFullHttpClient();
}

// ---------------------------------------------------------------------------
// Wallet profiles — IPC handler functions. Distinct from the WALLET_* handlers
// above (read-only on-chain address tracking) — these manage app-level wallet
// identities: which SQLite file + keychain scope is "the active wallet".
// ---------------------------------------------------------------------------

const PROFILE_SECRET_KEYS: SecretKey[] = ['coinbase-credentials', 'gemini-api-key'];

function walletProfileView(record: WalletProfileRecord, activeId: string | null): WalletProfileView {
  return {
    id: record.id,
    name: record.name,
    color: record.color,
    icon: record.icon,
    isActive: record.id === activeId,
    createdAt: record.createdAt,
    lastOpenedAt: record.lastOpenedAt,
    order: record.order,
  };
}

function sortedWalletViews(manifest: WalletManifest): WalletProfileView[] {
  return [...manifest.wallets]
    .sort((a, b) => a.order - b.order)
    .map((w) => walletProfileView(w, manifest.activeWalletId));
}

function listWalletProfilesHandler(): WalletProfileView[] {
  const manifest = currentManifest();
  return manifest ? sortedWalletViews(manifest) : [];
}

function getActiveWalletProfileHandler(): WalletProfileView | null {
  const manifest = currentManifest();
  if (!manifest) return null;
  const record = manifest.wallets.find((w) => w.id === manifest.activeWalletId);
  return record ? walletProfileView(record, manifest.activeWalletId) : null;
}

function createWalletProfileHandler(input: WalletProfileCreateInput): WalletProfileView | null {
  const manifest = currentManifest();
  if (!manifest) return null;
  const { manifest: updated, record } = createWalletRecord(manifest, input);
  saveWalletManifestAtomic(walletManifestPath(), updated);
  return walletProfileView(record, updated.activeWalletId);
}

function updateWalletProfileHandler(input: WalletProfileUpdateInput): WalletProfileView | null {
  const manifest = currentManifest();
  if (!manifest || !manifest.wallets.some((w) => w.id === input.id)) return null;
  const updated = updateWalletRecord(manifest, input.id, input);
  saveWalletManifestAtomic(walletManifestPath(), updated);
  const record = updated.wallets.find((w) => w.id === input.id);
  return record ? walletProfileView(record, updated.activeWalletId) : null;
}

function reorderWalletProfilesHandler(orderedIds: string[]): WalletProfileView[] {
  const manifest = currentManifest();
  if (!manifest) return [];
  let updated: WalletManifest;
  try {
    updated = reorderManifest(manifest, orderedIds);
  } catch {
    return sortedWalletViews(manifest); // bad permutation from the renderer — no-op, keep current order
  }
  saveWalletManifestAtomic(walletManifestPath(), updated);
  return sortedWalletViews(updated);
}

async function switchWalletProfileHandler(id: string): Promise<WalletProfileView | null> {
  const record = await switchActiveWallet(id);
  return record ? walletProfileView(record, id) : null;
}

async function duplicateWalletProfileHandler(
  input: WalletProfileDuplicateInput,
): Promise<WalletProfileView | null> {
  const manifest = currentManifest();
  const source = manifest?.wallets.find((w) => w.id === input.id);
  if (!manifest || !source) return null;

  const { manifest: withNew, record } = createWalletRecord(manifest, {
    name: input.name,
    color: source.color,
    icon: source.icon,
  });
  const walletsDir = resolveWalletsDir();
  const destPath = join(walletsDir, record.dbFilename);
  if (source.id === activeWalletId && db) {
    await db.backup(destPath);
  } else {
    const sourcePath = join(walletsDir, source.dbFilename);
    const srcDb = openDatabase(sourcePath);
    try {
      await srcDb.backup(destPath);
    } finally {
      srcDb.close();
    }
  }

  const copiedCredentials = new Set<SecretKey>();
  if (input.copyCredentials) {
    const sourceSecrets = createKeytarStore(() => source.id);
    const destSecrets = createKeytarStore(() => record.id);
    for (const key of PROFILE_SECRET_KEYS) {
      const value = await sourceSecrets.get(key);
      if (value) {
        await destSecrets.set(key, value);
        copiedCredentials.add(key);
      }
    }
  }

  const destDb = openDatabase(destPath);
  try {
    setCredentialConfigured(
      COINBASE_CREDENTIALS_MARKER,
      copiedCredentials.has('coinbase-credentials'),
      destDb,
    );
    setCredentialConfigured(
      GEMINI_CREDENTIALS_MARKER,
      copiedCredentials.has('gemini-api-key'),
      destDb,
    );
  } finally {
    destDb.close();
  }

  saveWalletManifestAtomic(walletManifestPath(), withNew);
  return walletProfileView(record, withNew.activeWalletId);
}

async function previewWalletProfileDeleteHandler(id: string): Promise<WalletProfileDeletePreview | null> {
  const manifest = currentManifest();
  const record = manifest?.wallets.find((w) => w.id === id);
  if (!manifest || !record) return null;

  const path = join(resolveWalletsDir(), record.dbFilename);
  let openLots = 0;
  let disposals = 0;
  let paperPositions = 0;
  let paperTrades = 0;
  if (existsSync(path)) {
    const wdb = openDatabase(path);
    try {
      openLots = listTaxLots(wdb, true).length;
      disposals = listDisposals(wdb).length;
      const rawPositions = getSetting(PAPER_WALLET_KEY, wdb);
      if (rawPositions) {
        try {
          paperPositions = sanitizePaperPositions(JSON.parse(rawPositions) as unknown).length;
        } catch {
          /* corrupt setting — treat as empty */
        }
      }
      const rawActivity = getSetting(PAPER_ACTIVITY_KEY, wdb);
      if (rawActivity) {
        try {
          const parsed = JSON.parse(rawActivity) as { trades?: unknown[] };
          paperTrades = Array.isArray(parsed.trades) ? parsed.trades.length : 0;
        } catch {
          /* corrupt setting — treat as empty */
        }
      }
    } finally {
      wdb.close();
    }
  }

  let hasCoinbaseCredentials = false;
  let hasGeminiCredentials = false;
  if (existsSync(path)) {
    const wdb = openDatabase(path);
    try {
      hasCoinbaseCredentials = credentialConfigured(COINBASE_CREDENTIALS_MARKER, wdb);
      hasGeminiCredentials = credentialConfigured(GEMINI_CREDENTIALS_MARKER, wdb);
    } finally {
      wdb.close();
    }
  }

  return {
    id,
    name: record.name,
    openLots,
    disposals,
    paperPositions,
    paperTrades,
    hasCoinbaseCredentials,
    hasGeminiCredentials,
    isLastWallet: manifest.wallets.length <= 1,
  };
}

async function deleteWalletProfileHandler(id: string): Promise<DataOperationResult> {
  const manifest = currentManifest();
  if (!manifest) return { ok: false, error: 'Wallets are not available in this mode.' };
  const record = manifest.wallets.find((w) => w.id === id);
  if (!record) return { ok: false, error: 'Wallet not found.' };
  if (manifest.wallets.length <= 1) return { ok: false, error: 'Cannot delete the last wallet.' };

  if (id === activeWalletId) {
    const fallback = manifest.wallets
      .filter((w) => w.id !== id)
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0];
    if (!fallback) return { ok: false, error: 'No fallback wallet available.' };
    await switchActiveWallet(fallback.id);
  }

  const path = join(resolveWalletsDir(), record.dbFilename);
  rmSync(path, { force: true });
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });

  const scopedSecrets = createKeytarStore(() => id);
  for (const key of PROFILE_SECRET_KEYS) {
    try {
      await scopedSecrets.delete(key);
    } catch {
      /* best-effort — a missing keychain entry is not an error */
    }
  }

  // Re-read: if this wallet was active, switchActiveWallet above already persisted the
  // new activeWalletId — must not clobber that with the stale `manifest` captured earlier.
  const latest = currentManifest() ?? manifest;
  saveWalletManifestAtomic(walletManifestPath(), removeWalletRecord(latest, id));
  return { ok: true };
}

/** Paper-wallet value for one wallet's raw stored `paper_wallet` setting, live-priced. */
async function paperWalletValueUsd(raw: string | null): Promise<number> {
  if (!raw) return 0;
  let positions: StoredPaperPosition[];
  try {
    positions = sanitizePaperPositions(JSON.parse(raw) as unknown);
  } catch {
    return 0;
  }
  if (positions.length === 0) return 0;
  const prices = await priceAssets(positions.map((p) => p.asset));
  return positions.reduce((sum, p) => {
    const price = prices[p.asset.id];
    return price !== undefined ? sum + price * p.quantity : sum;
  }, 0);
}

/** Read-only compare summary for one wallet, given an already-open db handle (the caller
 * decides whether that's the live singleton `db` or a short-lived extra connection). */
async function walletCompareSummaryFor(record: WalletProfileRecord, wdb: Db): Promise<WalletCompareSummary> {
  const openLots = listTaxLots(wdb, true);
  const disposalsCount = listDisposals(wdb).length;
  const assets = [...new Map(openLots.map((l) => [l.asset.id, l.asset])).values()];
  const prices = await priceAssets(assets);
  const holdings = holdingsFromLots(openLots, prices);
  const portfolio = summarizePortfolio(holdings, Date.now());
  const paperValueUsd = await paperWalletValueUsd(getSetting(PAPER_WALLET_KEY, wdb));
  return {
    id: record.id,
    name: record.name,
    color: record.color,
    icon: record.icon,
    totalValueUsd: portfolio.totalValueUsd,
    totalUnrealizedPnlUsd: portfolio.totalUnrealizedPnlUsd,
    openLots: openLots.length,
    disposals: disposalsCount,
    paperWalletValueUsd: paperValueUsd,
    unpriced: portfolio.unpriced,
  };
}

async function compareWalletProfilesHandler(ids?: string[]): Promise<WalletCompareSummary[]> {
  const manifest = currentManifest();
  if (!manifest) return [];
  const targets = ids && ids.length > 0 ? manifest.wallets.filter((w) => ids.includes(w.id)) : manifest.wallets;
  const walletsDir = resolveWalletsDir();
  const results: WalletCompareSummary[] = [];
  for (const record of targets) {
    if (record.id === activeWalletId && db) {
      results.push(await walletCompareSummaryFor(record, db));
      continue;
    }
    const path = join(walletsDir, record.dbFilename);
    if (!existsSync(path)) {
      results.push({
        id: record.id,
        name: record.name,
        color: record.color,
        icon: record.icon,
        totalValueUsd: 0,
        totalUnrealizedPnlUsd: 0,
        openLots: 0,
        disposals: 0,
        paperWalletValueUsd: 0,
        unpriced: 0,
      });
      continue;
    }
    const wdb = openDatabase(path);
    try {
      results.push(await walletCompareSummaryFor(record, wdb));
    } finally {
      wdb.close();
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// IPC handlers (only the kept, portfolio/markets surface)
// ---------------------------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle(IPC.MARKET_PRICES, () => getMarketPrices());
  ipcMain.handle(IPC.FEAR_GREED, () => getFearGreed());
  ipcMain.handle(IPC.COIN_CANDLES, (_event, coinId: string, timeframe: CandleTimeframe) =>
    getCoinCandles(coinId, timeframe),
  );
  ipcMain.handle(IPC.MARKETS, () => getMarkets());
  ipcMain.handle(IPC.TRENDING, () => getTrending());
  ipcMain.handle(IPC.YIELDS, () => getYields());
  ipcMain.handle(IPC.DCA_PLAN, (_event, coinId: string, contribUsd: number, everyNDays: number) =>
    getDcaPlan(coinId, contribUsd, everyNDays),
  );

  ipcMain.handle(IPC.CATALOG_SEARCH, (_event, query: string) => searchCatalog(query));
  ipcMain.handle(IPC.PORTFOLIO_VIEW, () => getPortfolioView());
  ipcMain.handle(IPC.LOT_ADD, (_event, input: AddLotInput) => addLot(input));
  ipcMain.handle(IPC.ASSET_LOTS, (_event, assetId: string): TaxLot[] => listAssetLots(assetId));
  ipcMain.handle(IPC.LOT_REMOVE, (_event, lotId: string) => removeLot(lotId));
  ipcMain.handle(IPC.ASSET_REMOVE, (_event, assetId: string) => removeAsset(assetId));
  ipcMain.handle(IPC.DASHBOARD_MOVERS, () => getDashboardMovers());
  ipcMain.handle(IPC.ALLOCATION_VIEW, () => getAllocationView());
  ipcMain.handle(IPC.ALLOCATION_SAVE_TARGETS, (_event, targets: AllocationTargetInput[]) =>
    saveAllocationTargets(targets),
  );
  ipcMain.handle(IPC.ALLOCATION_SUGGEST, (_event, method?: AllocationMethod) =>
    getSuggestedTargets(method),
  );
  ipcMain.handle(IPC.TAX_VIEW, () => getTaxView());
  ipcMain.handle(IPC.RECORD_SALE, (_event, input: RecordSaleInput) => recordSale(input));
  ipcMain.handle(IPC.DELETE_DISPOSAL, (_event, id: string) => deleteDisposal(id));
  ipcMain.handle(IPC.HARVEST_VIEW, () => getHarvestView());
  ipcMain.handle(IPC.TAX_EXPORT, (_event, year?: number) => exportTaxCsv(year));
  ipcMain.handle(IPC.COINBASE_STATUS, () => getCoinbaseStatus());
  ipcMain.handle(IPC.COINBASE_CONNECT, (_event, input: CoinbaseConnectInput) =>
    connectCoinbase(input),
  );
  ipcMain.handle(IPC.COINBASE_SYNC, () => syncCoinbase());
  ipcMain.handle(IPC.COINBASE_DISCONNECT, () => disconnectCoinbase());
  ipcMain.handle(IPC.AUTOTRADE_GET, (): AutoTradeState => getAutoTrade());
  ipcMain.handle(IPC.AUTOTRADE_SET_MODE, (_event, mode: AutoTradeMode) => setAutoTradeMode(mode));
  ipcMain.handle(IPC.AUTOTRADE_KILL, (_event, on: boolean) => setKillSwitch(on));
  ipcMain.handle(IPC.AUTOTRADE_RUN, () => runAutoTrade());
  ipcMain.handle(IPC.AUTOTRADE_SET_STRATEGY, (_event, strategy: AutoStrategy) =>
    setAutoStrategy(strategy),
  );
  ipcMain.handle(IPC.STRATEGY_COMPARE, () => getStrategyComparison());
  ipcMain.handle(IPC.META_LABEL_STUDY, () => getMetaLabelStudy());
  ipcMain.handle(IPC.REALITY_CHECK, () => getRealityCheck());
  ipcMain.handle(IPC.CONTRIBUTION_PLAN, (_event, budgetUsd: number, cadence: ContributionCadence) =>
    getContributionPlan(budgetUsd, cadence),
  );
  ipcMain.handle(IPC.EVIDENCE_TRACKER, () => getEvidenceTracker());
  ipcMain.handle(IPC.EVIDENCE_EXPORT, () => exportEvidenceReport());
  ipcMain.handle(IPC.TAX_PREVIEW, (_event, assetId: string, quantity: number, proceedsUsd: number) =>
    getSaleTaxPreview(assetId, quantity, proceedsUsd),
  );
  ipcMain.handle(IPC.BOT_VIEW, () => getBotView());
  ipcMain.handle(IPC.NEWS_VIEW, () => getNewsView());
  ipcMain.handle(
    IPC.BOT_SET_BUDGET,
    (_event, budget: { amountUsd: number; fundingSource: BudgetFundingSource } | null) =>
      setManagedBudget(budget),
  );
  ipcMain.handle(IPC.STRATEGY_BACKTEST, (_event, rebalanceEveryDays?: number) =>
    getStrategyBacktest(rebalanceEveryDays),
  );
  ipcMain.handle(IPC.SIMULATION_LAB, () => getSimulationLab());
  ipcMain.handle(IPC.KOKIBOT_CREW, () => getKokibotCrew(false, { reviewOutcomes: false }));
  ipcMain.handle(IPC.KOKIBOT_WORKERS_RUN, () => getKokibotCrew(true, { refreshLabStatus: true, refreshReadiness: true, reviewOutcomes: true }));
  ipcMain.handle(IPC.KOKIBOT_PROPOSALS_APPLY, () => applyKokibotSafeProposals());
  ipcMain.handle(IPC.KOKIBOT_AUTONOMY_SET, (_event, enabled: boolean) => setKokibotAutonomy(!!enabled));
  ipcMain.handle(IPC.KOKIBOT_WORKERS_SET, (_event, enabled: boolean) => setKokibotWorkersEnabled(!!enabled));
  ipcMain.handle(IPC.KOKIBOT_CONTROLLER_AUTO_APPLY_SET, (_event, enabled: boolean) => setKokibotControllerAutoApply(!!enabled));
  ipcMain.handle(IPC.RESEARCH_INBOX, () => researchInboxView());
  ipcMain.handle(IPC.RESEARCH_ADD_HYPOTHESIS, (_event, input: ResearchHypothesisInput) => addResearchHypothesis(input));
  ipcMain.handle(IPC.RESEARCH_VALIDATE_HYPOTHESIS, (_event, hypothesisId: string) => validateResearchHypothesis(hypothesisId));
  ipcMain.handle(IPC.STRATEGY_CONFIG_GET, (): TiltConfig => readStrategyConfig());
  ipcMain.handle(IPC.STRATEGY_CONFIG_SET, (_event, patch: StrategyConfigPatch): TiltConfig =>
    setStrategyConfig(patch),
  );
  ipcMain.handle(IPC.PLAYBACK_DATA, (_event, coinId?: string, dcaEveryDays?: number) =>
    getPlaybackData(coinId, dcaEveryDays),
  );
  ipcMain.handle(IPC.PAPER_WALLET_GET, () => getPaperWallet());
  ipcMain.handle(IPC.PAPER_WALLET_SET, (_event, input: PaperPositionInput) => setPaperPosition(input));
  ipcMain.handle(IPC.PAPER_WALLET_CLEAR, () => clearPaperWallet());
  ipcMain.handle(IPC.PAPER_WALLET_SEED_BUDGET, (_event, input: PaperBudgetSeedInput) =>
    seedPaperWalletEvenBudget(input),
  );
  ipcMain.handle(IPC.PAPER_WALLET_AUTO_ALLOCATE, (_event, input: PaperAutoAllocateInput) =>
    autoAllocatePaperWallet(input),
  );
  ipcMain.handle(IPC.PAPER_MONITOR_GET, () => getPaperMonitor());
  ipcMain.handle(IPC.PAPER_MONITOR_SET, (_event, enabled: boolean) => setPaperMonitor(enabled));
  ipcMain.handle(IPC.PAPER_RUN_START, () => startPaperRun());
  ipcMain.handle(IPC.PAPER_RUN_END, () => endPaperRun());
  ipcMain.handle(IPC.PAPER_ACTIVITY_GET, () => getPaperActivity());
  ipcMain.handle(IPC.PAPER_ACTIVITY_CLEAR, () => clearPaperActivity());
  ipcMain.handle(IPC.PAPER_WALLET_BACKTEST, (_event, input: PaperBacktestInput) => runPaperBacktest(input));
  ipcMain.handle(IPC.RECOMMENDATIONS_GET, (): Promise<RecommendationsView> => getRecommendations());
  ipcMain.handle(IPC.RECOMMENDATION_APPLY, (_event, input: ApplyRecommendationInput) =>
    applyRecommendationToPaper(input),
  );
  ipcMain.handle(IPC.RECOMMEND_AUTO_APPLY_SET, (_event, on: boolean): boolean => setRecommendAutoApply(!!on));
  ipcMain.handle(IPC.WALLET_LIST, (): TrackedWallet[] => listWallets());
  ipcMain.handle(IPC.WALLET_ADD, (_event, input: WalletAddInput) => addWallet(input));
  ipcMain.handle(IPC.WALLET_REMOVE, (_event, id: string) => removeWallet(id));
  ipcMain.handle(IPC.WALLET_SYNC, () => syncWallets());
  ipcMain.handle(IPC.WATCHLIST_GET, () => getWatchlist());
  ipcMain.handle(IPC.WATCHLIST_ADD, (_event, input: WatchEntryInput) => addWatchEntry(input));
  ipcMain.handle(IPC.WATCHLIST_REMOVE, (_event, id: string) => removeWatchEntry(id));
  ipcMain.handle(IPC.ADVISOR_STATUS, () => getAdvisorStatus());
  ipcMain.handle(IPC.ADVISOR_CONNECT, (_event, key: string) => connectAdvisor(key));
  ipcMain.handle(IPC.ADVISOR_DISCONNECT, () => disconnectAdvisor());
  ipcMain.handle(IPC.ADVISOR_SET_MODEL, (_event, model: string) => setAdvisorModelSetting(model));
  ipcMain.handle(IPC.ADVISOR_ASK, (_event, input: AdvisorAskInput) => askAdvisor(input));
  ipcMain.handle(IPC.ADVISOR_MARK_WELCOME, () => markAdvisorWelcomeSeen());
  ipcMain.handle(IPC.ADVISOR_TTS, (_event, input: SynthSpeechInput) => synthSpeech(input));
  ipcMain.handle(IPC.SOCIAL_STATUS, () => getSocialStatus());
  ipcMain.handle(IPC.SOCIAL_GET, () => getSocialConsensus());

  ipcMain.handle(IPC.COINS_GET, async () => ({
    catalog: await getFullCatalog(),
    tracked: trackedCoins,
  }));
  ipcMain.handle(IPC.COINS_SET, (_event, list: unknown[]): CoinMeta[] =>
    setTrackedCoins(Array.isArray(list) ? list : []),
  );
  ipcMain.handle(
    IPC.COINS_SEARCH,
    (_event, query: string): Promise<CoinSearchResult[]> =>
      marketHttp ? searchCoins(marketHttp, query) : Promise.resolve([]),
  );

  ipcMain.handle(IPC.LONG_TERM, () => getLongTermSignals());
  ipcMain.handle(IPC.LONG_TERM_SIM, (_event, coinId: string, windowDays: number) =>
    runLongTermSim(coinId, windowDays),
  );
  ipcMain.handle(IPC.PERFORMANCE_VIEW, (): PerformanceSummary => getPerformanceView());
  ipcMain.handle(IPC.ALERTS_GET, (): AlertsView => getAlerts());
  ipcMain.handle(IPC.ALERTS_CONFIG_SET, (_event, patch: Partial<AlertRulesConfig>): AlertsView =>
    setAlertRules(patch),
  );
  ipcMain.handle(IPC.ALERTS_MARK_READ, (): AlertsView => markAlertsRead());
  ipcMain.handle(IPC.ALERTS_CLEAR, (): AlertsView => clearAlerts());
  ipcMain.handle(IPC.ALERTS_TEST_NOTIFICATION, (): DataOperationResult => testNotification());
  ipcMain.handle(IPC.PRICE_TARGET_ADD, (_event, input: PriceTargetInput): AlertsView =>
    addPriceTarget(input),
  );
  ipcMain.handle(IPC.PRICE_TARGET_REMOVE, (_event, id: string): AlertsView => removePriceTarget(id));
  ipcMain.handle(
    IPC.PRICE_TARGET_SET_ENABLED,
    (_event, id: string, enabled: boolean): AlertsView => setPriceTargetEnabled(id, enabled),
  );

  ipcMain.handle(IPC.APP_INFO, (): AppInfoView => getAppInfo());
  ipcMain.handle(IPC.DATA_BACKUP, () => backupData());
  ipcMain.handle(IPC.DATA_RESTORE, () => restoreData());
  ipcMain.handle(IPC.DATA_REVEAL, () => revealDataFolder());
  ipcMain.handle(IPC.OPEN_EXTERNAL, (_event, url: string) => openExternalUrl(url));
  ipcMain.handle(IPC.CSV_IMPORT, () => importPortfolioCsv());
  ipcMain.handle(IPC.TAX_PACKET_EXPORT, () => exportTaxPacket());
  ipcMain.handle(IPC.LAUNCH_AT_LOGIN_SET, (_event, enabled: boolean): AppInfoView =>
    setLaunchAtLogin(!!enabled),
  );
  ipcMain.handle(IPC.SETTINGS_GET, (): UserSettings => currentSettings());
  ipcMain.handle(IPC.SETTINGS_SET, (_event, patch: Partial<UserSettings>): UserSettings =>
    saveUserSettings(patch),
  );

  ipcMain.handle(IPC.PROFILE_LIST, (): WalletProfileView[] => listWalletProfilesHandler());
  ipcMain.handle(IPC.PROFILE_GET_ACTIVE, (): WalletProfileView | null => getActiveWalletProfileHandler());
  ipcMain.handle(IPC.PROFILE_CREATE, (_event, input: WalletProfileCreateInput): WalletProfileView | null =>
    createWalletProfileHandler(input),
  );
  ipcMain.handle(IPC.PROFILE_UPDATE, (_event, input: WalletProfileUpdateInput): WalletProfileView | null =>
    updateWalletProfileHandler(input),
  );
  ipcMain.handle(IPC.PROFILE_REORDER, (_event, orderedIds: string[]): WalletProfileView[] =>
    reorderWalletProfilesHandler(orderedIds),
  );
  ipcMain.handle(IPC.PROFILE_SWITCH, (_event, id: string) => switchWalletProfileHandler(id));
  ipcMain.handle(IPC.PROFILE_DUPLICATE, (_event, input: WalletProfileDuplicateInput) =>
    duplicateWalletProfileHandler(input),
  );
  ipcMain.handle(IPC.PROFILE_DELETE_PREVIEW, (_event, id: string) => previewWalletProfileDeleteHandler(id));
  ipcMain.handle(IPC.PROFILE_DELETE, (_event, id: string): Promise<DataOperationResult> =>
    deleteWalletProfileHandler(id),
  );
  ipcMain.handle(IPC.PROFILE_COMPARE, (_event, ids?: string[]) => compareWalletProfilesHandler(ids));
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

// Opt-in remote debugging for the CDP verify loop (scripts/cdp.mjs). Inert
// unless KOKINCRYPTO_DEBUG_PORT is set; lets us screenshot the renderer without
// macOS Screen Recording permission. Must be set before the app is ready.
const debugPort = process.env['KOKINCRYPTO_DEBUG_PORT'];
if (debugPort) app.commandLine.appendSwitch('remote-debugging-port', debugPort);

void app.whenReady().then(async () => {
  await initCore();
  startBackgroundMonitorBlocker();
  registerIpc();
  createWindow();

  // Record today's portfolio value once at launch so the Performance history
  // keeps accruing even on days the user only opens the app (no mutations).
  void recordSnapshot();

  // Warm the long-term cache (regime alerts read it), then start the alert loop.
  // First tick is delayed so allocation/movers/long-term data can load.
  void getLongTermSignals().catch(() => undefined);
  setTimeout(() => void alertsTick(), 20_000);
  alertTimer = setInterval(() => void alertsTick(), ALERT_TICK_MS);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (alertTimer) clearInterval(alertTimer);
  stopBackgroundMonitorBlocker();
  db?.close();
});
