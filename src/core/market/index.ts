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
  COINBASE_API_HOST,
  type CoinbaseCreds,
} from './coinbase-auth';
export { coinGeckoSocialSignal, fetchCoinGeckoSocialSignal } from './coingecko-social';
export {
  createCoinbaseAccountSource,
  replayFills,
  importCoinbaseLedger,
  type CoinbaseAccountOptions,
  type CoinbaseLedger,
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
  parseRssItems,
  matchPolicyKeywords,
  fetchNewsHeadlines,
  fetchPolicyItems,
  POLICY_KEYWORDS,
} from './news';
export type { NewsItem, PolicyItem } from './news';
