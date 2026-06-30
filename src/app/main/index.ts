import 'dotenv/config'; // load .env (e.g. GEMINI_API_KEY) in dev; no-op when absent
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'path';
import { randomUUID } from 'node:crypto';
import { loadConfigAsync, defaultConfig, type Config } from '../../core/config';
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
  getAllocationPolicy,
  saveAllocationPolicy,
  type Db,
} from '../../core/storage';
import { createKeytarStore, readSecret, type SecretStore } from '../../core/secrets';
import { askGemini, synthesizeSpeech, DEFAULT_AI_VOICE, DEFAULT_GEMINI_MODEL, type AdvisorTurn } from '../../core/advisor';
import {
  canExecute,
  planAutoRebalance,
  simulateRebalance,
  valuePositions,
  backtestPaperWallet,
  type AutoTradeMode,
  type PaperWalletPosition,
} from '../../core/execution';
import {
  holdingsFromLots,
  computeAllocation,
  computeRebalancePlan,
  disposeLots,
  summarizeDisposals,
} from '../../core/portfolio';
import type {
  AssetRef,
  TaxLot,
  Holding,
  PriceSource,
  AllocationPolicy,
} from '../../core/types';
import {
  fetchMajorCoins,
  fetchDailyCloses,
  searchCoins,
  isLongTermEligible,
  fetchFearGreed,
  fetchCoinbaseSpot,
  fetchCoinbaseDailyCloses,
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
  type SuggestedTargets,
  type TaxView,
  type RecordSaleInput,
  type RecordSaleResult,
  type CoinbaseStatus,
  type CoinbaseConnectInput,
  type CoinbaseSyncResult,
  type CoinbaseDisconnectResult,
  type AutoTradeState,
  type PaperResult,
  type PaperWalletView,
  type PaperPositionInput,
  type PaperBacktestInput,
  type PaperBacktest,
  type WalletAddInput,
  type WalletSyncResult,
  type WatchlistView,
  type WatchEntryInput,
  type WatchEntryView,
  type AdvisorStatus,
  type AdvisorAskInput,
  type SynthSpeechInput,
  type UserSettings,
} from '../ipc-types';
import { createFullHttpClient, createRateLimiterRegistry } from '../../core/http';
import type { HttpClient, RateLimiterRegistry } from '../../core/http';

// ---------------------------------------------------------------------------
// App state (initialized in app.whenReady)
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
/** OS keychain (keytar) — holds the optional read-only Coinbase API key. */
let secretStore: SecretStore | null = null;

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
  };
}

function loadUserSettings(config: Config): UserSettings {
  const defaults = defaultUserSettings(config);
  if (!db) return defaults;
  const raw = getSetting(USER_SETTINGS_KEY, db);
  if (!raw) return defaults;
  try {
    return { ...defaults, ...(JSON.parse(raw) as Partial<UserSettings>) };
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
  return out;
}

function saveUserSettings(patch: Partial<UserSettings>): UserSettings {
  userSettings = { ...currentSettings(), ...sanitizeSettingsPatch(patch) };
  if (db) setSetting(USER_SETTINGS_KEY, JSON.stringify(userSettings), db);
  return userSettings;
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
  const source = buildPriceSource(assets);
  if (!source) return {};
  const ids = [...new Set(assets.map((a) => a.id))];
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
  if (db && typeof lotId === 'string') deleteTaxLot(lotId, db);
  return getPortfolioView();
}

/** Remove an entire position (all of an asset's lots); returns the recomputed view. */
async function removeAsset(assetId: string): Promise<PortfolioView> {
  if (db && typeof assetId === 'string') {
    for (const l of listTaxLots(db, false)) {
      if (l.asset.id === assetId) deleteTaxLot(l.id, db);
    }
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
 * An algorithm-suggested target mix over the CURRENT holdings: market-cap
 * weighted ("mirror the market") when every held asset's cap is known, else a
 * graceful equal-weight fallback. A suggestion only — the user can tweak before
 * saving, and nothing is executed (v1 invariant).
 */
async function getSuggestedTargets(): Promise<SuggestedTargets> {
  const assets = (await pricedHoldings()).map((h) => h.asset);
  if (assets.length === 0) return { targets: [], method: 'equal_weight' };

  const markets = await getMarkets();
  const capByGecko = new Map<string, number>();
  const capBySymbol = new Map<string, number>();
  for (const m of markets) {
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
  const w = 1 / assets.length;
  return { method: 'equal_weight', targets: assets.map((a) => ({ assetId: a.id, weight: w })) };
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
    }
  }
  return { taxView: getTaxView(), portfolio: await getPortfolioView(), shortfall };
}

// ---------------------------------------------------------------------------
// Auto-trade activation (paper-first; LIVE hard-disabled). Default OFF.
// ---------------------------------------------------------------------------

const AUTO_TRADE_MODE_KEY = 'auto_trade_mode';
const KILL_SWITCH_KEY = 'kill_switch';

/** Read the persisted mode; `live` is never restored (reserved/disabled). */
function readAutoTradeMode(): AutoTradeMode {
  if (!db) return 'off';
  return getSetting(AUTO_TRADE_MODE_KEY, db) === 'paper' ? 'paper' : 'off';
}
function readKillSwitch(): boolean {
  return db ? getSetting(KILL_SWITCH_KEY, db) === '1' : false;
}
function getAutoTrade(): AutoTradeState {
  return { mode: readAutoTradeMode(), killed: readKillSwitch() };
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

/** One paper auto-rebalance simulation against current holdings; null when inert. */
async function runAutoTrade(): Promise<PaperResult | null> {
  const { mode, killed } = getAutoTrade();
  if (!canExecute(mode, killed)) return null;
  const holdings = await pricedHoldings();
  const band = currentSettings().rebalanceBandPct;
  const stored = db ? getAllocationPolicy(db) : { targets: [], rebalanceBandPct: band };
  const intents = planAutoRebalance(holdings, { targets: stored.targets, rebalanceBandPct: band }, Date.now());
  return simulateRebalance(holdings, intents, Date.now(), () => randomUUID());
}

// ---------------------------------------------------------------------------
// Paper wallet — a persistent pretend bag of coins, valued live, that the user
// can backtest against real history (rebalanced vs buy-and-hold). Fully a sim;
// stored in app_settings, never touches the real lot ledger.
// ---------------------------------------------------------------------------

const PAPER_WALLET_KEY = 'paper_wallet';

interface StoredPaperPosition {
  asset: AssetRef;
  quantity: number;
}

function listPaperPositions(): StoredPaperPosition[] {
  if (!db) return [];
  const raw = getSetting(PAPER_WALLET_KEY, db);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((p) => {
      const asset = sanitizeAssetRef((p as { asset?: unknown })?.asset);
      const quantity = Number((p as { quantity?: unknown })?.quantity);
      return asset && Number.isFinite(quantity) && quantity > 0 ? [{ asset, quantity }] : [];
    });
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

async function getPaperWallet(): Promise<PaperWalletView> {
  const stored = listPaperPositions();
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

/** Add/update a pretend position; quantity ≤ 0 removes it. Returns the view. */
async function setPaperPosition(input: PaperPositionInput): Promise<PaperWalletView> {
  const asset = input ? sanitizeAssetRef(input.asset) : null;
  const quantity = Number(input?.quantity);
  if (asset && Number.isFinite(quantity)) {
    const rest = listPaperPositions().filter((p) => p.asset.id !== asset.id);
    if (quantity > 0) rest.push({ asset, quantity });
    savePaperPositions(rest);
  }
  return getPaperWallet();
}

async function clearPaperWallet(): Promise<PaperWalletView> {
  savePaperPositions([]);
  return getPaperWallet();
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

/** Read the stored read-only Coinbase API key from the keychain, if connected. */
async function coinbaseCreds(): Promise<{ keyName: string; privateKey: string } | null> {
  if (!secretStore) return null;
  const key = await readSecret(secretStore, 'coinbase-api-key');
  const secret = await readSecret(secretStore, 'coinbase-api-secret');
  if (!key.found || !secret.found) return null;
  return { keyName: key.value, privateKey: secret.value };
}

async function getCoinbaseStatus(): Promise<CoinbaseStatus> {
  return { connected: (await coinbaseCreds()) !== null };
}

async function connectCoinbase(input: CoinbaseConnectInput): Promise<CoinbaseStatus> {
  if (
    secretStore &&
    input &&
    typeof input.key === 'string' &&
    input.key.trim() &&
    typeof input.secret === 'string' &&
    input.secret.trim()
  ) {
    await secretStore.set('coinbase-api-key', input.key.trim());
    await secretStore.set('coinbase-api-secret', input.secret.trim());
  }
  return getCoinbaseStatus();
}

async function disconnectCoinbase(): Promise<CoinbaseDisconnectResult> {
  if (secretStore) {
    await secretStore.delete('coinbase-api-key');
    await secretStore.delete('coinbase-api-secret');
  }
  if (db) {
    deleteLotsBySource('coinbase', db);
    deleteDisposalsBySource('coinbase', db);
  }
  return { status: await getCoinbaseStatus(), portfolio: await getPortfolioView() };
}

/**
 * Import current Coinbase holdings as `coinbase`-sourced lots, replacing any
 * prior ones in a single transaction. Fail-safe: a probe validates auth first,
 * and any error leaves the existing ledger untouched.
 */
async function syncCoinbase(): Promise<CoinbaseSyncResult> {
  const creds = await coinbaseCreds();
  const dbRef = db;
  if (!creds) return { imported: 0, error: 'Not connected', portfolio: await getPortfolioView() };
  if (!dbRef) return { imported: 0, error: 'No database', portfolio: await getPortfolioView() };
  try {
    const http = createFullHttpClient({
      fetch: createCoinbaseSignedFetch(creds),
      ...(rateRegistry ? { rateLimiter: rateRegistry.forDomain(COINBASE_API_HOST) } : {}),
    });
    // Probe distinguishes a real auth/network failure from a genuinely empty account.
    const probe = await http.getJson(`https://${COINBASE_API_HOST}/api/v3/brokerage/accounts?limit=1`);
    if (!probe.ok) {
      const hint = probe.status === 401 ? 'invalid or non-read key?' : `HTTP ${probe.status}`;
      return { imported: 0, error: `Coinbase request failed (${hint})`, portfolio: await getPortfolioView() };
    }
    const { lots, disposals } = await importCoinbaseLedger({
      http,
      method: currentSettings().costBasisMethod,
    });
    const persist = dbRef.transaction(() => {
      deleteLotsBySource('coinbase', dbRef);
      deleteDisposalsBySource('coinbase', dbRef);
      saveTaxLots(lots, dbRef);
      insertDisposals(disposals, dbRef);
    });
    persist();
    return { imported: lots.length, error: null, portfolio: await getPortfolioView() };
  } catch (e) {
    return {
      imported: 0,
      error: e instanceof Error ? e.message : String(e),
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
  if (secretStore) {
    const r = await readSecret(secretStore, 'gemini-api-key');
    if (r.found) return r.value;
  }
  // Dev/personal fallback: a key in the environment (.env GEMINI_API_KEY).
  const env = process.env['GEMINI_API_KEY'];
  return env && env.trim() ? env.trim() : null;
}
async function getAdvisorStatus(): Promise<AdvisorStatus> {
  return {
    aiConnected: (await advisorKey()) !== null,
    model: advisorModel(),
    seenWelcome: db ? getSetting(ADVISOR_WELCOME_KEY, db) === '1' : false,
  };
}
async function connectAdvisor(key: string): Promise<AdvisorStatus> {
  if (secretStore && typeof key === 'string' && key.trim()) {
    await secretStore.set('gemini-api-key', key.trim());
  }
  return getAdvisorStatus();
}
async function disconnectAdvisor(): Promise<AdvisorStatus> {
  if (secretStore) await secretStore.delete('gemini-api-key');
  return getAdvisorStatus();
}
async function setAdvisorModelSetting(model: string): Promise<AdvisorStatus> {
  if (db && typeof model === 'string' && model.trim()) setSetting(ADVISOR_MODEL_KEY, model.trim(), db);
  return getAdvisorStatus();
}
function markAdvisorWelcomeSeen(): void {
  if (db) setSetting(ADVISOR_WELCOME_KEY, '1', db);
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
  const extra = [
    name ? `The user's name is ${name}; address them by it occasionally and warmly.` : '',
    market,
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
async function getClosesCached(coin: CoinMeta): Promise<number[]> {
  const c = closesCache.get(coin.id);
  if (c && Date.now() - c.at < LONG_TERM_TTL_MS) return c.closes;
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
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------------------------------------------------------------------------
// Core initialization — DB + the free/keyless market HTTP clients
// ---------------------------------------------------------------------------

async function initCore(): Promise<void> {
  const { config } = await loadConfigAsync();
  appConfig = config;
  db = openDatabase(config.databasePath);
  secretStore = createKeytarStore();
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
  ipcMain.handle(IPC.ALLOCATION_SUGGEST, () => getSuggestedTargets());
  ipcMain.handle(IPC.TAX_VIEW, () => getTaxView());
  ipcMain.handle(IPC.RECORD_SALE, (_event, input: RecordSaleInput) => recordSale(input));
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
  ipcMain.handle(IPC.PAPER_WALLET_GET, () => getPaperWallet());
  ipcMain.handle(IPC.PAPER_WALLET_SET, (_event, input: PaperPositionInput) => setPaperPosition(input));
  ipcMain.handle(IPC.PAPER_WALLET_CLEAR, () => clearPaperWallet());
  ipcMain.handle(IPC.PAPER_WALLET_BACKTEST, (_event, input: PaperBacktestInput) => runPaperBacktest(input));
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

  ipcMain.handle(IPC.SETTINGS_GET, (): UserSettings => currentSettings());
  ipcMain.handle(IPC.SETTINGS_SET, (_event, patch: Partial<UserSettings>): UserSettings =>
    saveUserSettings(patch),
  );
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

// Opt-in remote debugging for the CDP verify loop (scripts/cdp.mjs). Inert
// unless KOKINTRADER_DEBUG_PORT is set; lets us screenshot the renderer without
// macOS Screen Recording permission. Must be set before the app is ready.
const debugPort = process.env['KOKINTRADER_DEBUG_PORT'];
if (debugPort) app.commandLine.appendSwitch('remote-debugging-port', debugPort);

void app.whenReady().then(async () => {
  await initCore();
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  db?.close();
});
