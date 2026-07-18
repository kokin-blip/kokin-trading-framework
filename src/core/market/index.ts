export {
  fetchMajorCoins,
  fetchDailyCloses,
  fetchCoinGeckoOhlc,
  searchCoins,
  isLongTermEligible,
  MAJOR_COINS,
  COIN_CATALOG,
  COINGECKO_HOST,
  type MajorCoin,
  type CoinMeta,
  type CoinKind,
  type CoinSearchResult,
  type Ohlc,
} from './prices';
export { fetchFearGreed, classify, FNG_HOST, type FearGreed } from './feargreed';
export {
  fetchMarkets,
  fetchCoinbaseMarkets,
  mergeMarkets,
  fetchTrending,
  COINBASE_BROKERAGE_HOST,
  type MarketCoin,
  type TrendingCoin,
} from './markets';
export { fetchYields, YIELDS_HOST, type CoinYield } from './yields';
export { dcaBacktest, type DcaResult } from './dca';
export { fetchUnlock, unlockSlug, UNLOCKS_HOST, type TokenUnlock } from './unlocks';
export {
  fetchCoinbaseSpot,
  fetchCoinbaseDailyCloses,
  fetchCoinbaseDailyHistory,
  fetchCoinbaseCandles,
  coinbaseProduct,
  COINBASE_HOST,
  type CoinbaseGranularity,
  type DailyClose,
} from './coinbase';
export {
  COINGECKO_PRO_ROOT,
  fetchCoinGeckoUsage,
  fetchCoinGeckoMarketHistory,
  fetchCoinGeckoGlobalHistory,
  type CoinGeckoUsage,
  type HistoricalMarketPoint,
  type GlobalMarketPoint,
  type ProviderValidationStatus,
  type ValidatedProviderResult,
} from './coingecko-research';
export { sma, rsi } from './indicators';
export {
  evaluateLongTerm,
  backtestLongTerm,
  realizedVolatilityPct,
  DEFAULT_LONG_TERM_PARAMS,
  type LongTermAction,
  type LongTermAssessment,
  type LongTermParams,
  type LongTermContext,
  type LongTermBacktest,
  type BacktestMark,
  type MarketRegime,
} from './longterm';
export {
  createCoinbasePriceSource,
  createCoinGeckoPriceSource,
  withFallback,
  createCoinbaseAssetCatalog,
  createManualAccountSource,
  type AssetRegistry,
} from './adapters';
export {
  buildCoinbaseJwt,
  createCoinbaseSignedFetch,
  fetchCoinbaseClockOffset,
  parseCoinbaseKeyFileJson,
  parseCoinbasePrivateKey,
  validateCoinbaseCredentials,
  MAX_COINBASE_KEY_FILE_BYTES,
  COINBASE_API_HOST,
  COINBASE_TIME_URL,
  type CoinbaseCreds,
  type CoinbaseCredentialValidation,
  type CoinbaseKeyFileParseResult,
  type CoinbaseKeyAlgorithm,
  type CoinbaseKeyFormat,
  type CoinbaseClockResult,
} from './coinbase-auth';
export { coinGeckoSocialSignal, fetchCoinGeckoSocialSignal } from './coingecko-social';
export {
  createCoinbaseAccountSource,
  replayFills,
  importCoinbaseLedger,
  type CoinbaseAccountOptions,
  type CoinbaseLedger,
  type CoinbaseImportCompletion,
} from './coinbase-account';
export {
  detectChain,
  fetchWalletBalance,
  walletLot,
  type WalletChain,
  type TrackedWallet,
} from './wallet-account';
export {
  SEED_WATCHLIST,
  sanitizeWatchEntry,
  type WatchEntry,
  type WatchEntryInput,
  type WatchCategory,
} from './watchlist';
export {
  COINBASE_MARKET_DATA_WS,
  CoinbaseLevel2Book,
  CoinbasePublicMarketQualityService,
  type CoinbaseMarketQualitySnapshot,
  type CoinbaseFeedApplyResult,
  type CoinbasePublicMarketQualityOptions,
} from './coinbase-market-quality';
export {
  parseRssItems,
  matchPolicyKeywords,
  fetchNewsHeadlines,
  fetchPolicyItems,
  POLICY_KEYWORDS,
} from './news';
export type { NewsItem, PolicyItem } from './news';
