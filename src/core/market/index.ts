export { fetchMajorCoins, fetchDailyCloses, MAJOR_COINS, COINGECKO_HOST, type MajorCoin } from './prices';
export { sma, rsi } from './indicators';
export {
  evaluateLongTerm,
  backtestLongTerm,
  DEFAULT_LONG_TERM_PARAMS,
  type LongTermAction,
  type LongTermAssessment,
  type LongTermParams,
  type LongTermBacktest,
  type BacktestMark,
} from './longterm';
