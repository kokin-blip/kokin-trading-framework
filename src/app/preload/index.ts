import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type PumpDeckAPI,
  type AppPipelineEvent,
  type FeedStatus,
  type WalletHit,
  type StrategySummary,
} from '../ipc-types';

const api: PumpDeckAPI = {
  analyze: (mint) => ipcRenderer.invoke(IPC.ANALYZE, mint) as ReturnType<PumpDeckAPI['analyze']>,

  startFeed: () => ipcRenderer.invoke(IPC.FEED_START) as Promise<void>,

  stopFeed: () => ipcRenderer.invoke(IPC.FEED_STOP) as Promise<void>,

  getFeedStatus: () =>
    ipcRenderer.invoke(IPC.FEED_STATUS_GET) as ReturnType<PumpDeckAPI['getFeedStatus']>,

  getRecentEvents: (limit) =>
    ipcRenderer.invoke(IPC.FEED_RECENT, limit) as ReturnType<PumpDeckAPI['getRecentEvents']>,

  getTokenHistory: (mint) =>
    ipcRenderer.invoke(IPC.TOKEN_HISTORY, mint) as ReturnType<PumpDeckAPI['getTokenHistory']>,

  getSignalsForMint: (mint) =>
    ipcRenderer.invoke(IPC.TOKEN_SIGNALS, mint) as ReturnType<PumpDeckAPI['getSignalsForMint']>,

  getApiStatus: () => ipcRenderer.invoke(IPC.API_STATUS) as ReturnType<PumpDeckAPI['getApiStatus']>,

  onFeedEvent: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, event: AppPipelineEvent) => cb(event);
    ipcRenderer.on(IPC.FEED_EVENT, listener);
    return () => {
      ipcRenderer.removeListener(IPC.FEED_EVENT, listener);
    };
  },

  onFeedStatus: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, status: FeedStatus) => cb(status);
    ipcRenderer.on(IPC.FEED_STATUS, listener);
    return () => {
      ipcRenderer.removeListener(IPC.FEED_STATUS, listener);
    };
  },

  listTrackedWallets: () =>
    ipcRenderer.invoke(IPC.WALLET_LIST) as ReturnType<PumpDeckAPI['listTrackedWallets']>,

  addTrackedWallet: (input) =>
    ipcRenderer.invoke(IPC.WALLET_ADD, input) as ReturnType<PumpDeckAPI['addTrackedWallet']>,

  removeTrackedWallet: (address) => ipcRenderer.invoke(IPC.WALLET_REMOVE, address) as Promise<void>,

  getWalletHits: (limit) =>
    ipcRenderer.invoke(IPC.WALLET_HITS, limit) as ReturnType<PumpDeckAPI['getWalletHits']>,

  onWalletHit: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, hit: WalletHit) => cb(hit);
    ipcRenderer.on(IPC.WALLET_HIT, listener);
    return () => {
      ipcRenderer.removeListener(IPC.WALLET_HIT, listener);
    };
  },

  getCuratedWallets: () =>
    ipcRenderer.invoke(IPC.WALLET_CURATED) as ReturnType<PumpDeckAPI['getCuratedWallets']>,

  getWalletStats: () =>
    ipcRenderer.invoke(IPC.WALLET_STATS) as ReturnType<PumpDeckAPI['getWalletStats']>,

  getDeployerLeaderboard: () =>
    ipcRenderer.invoke(IPC.DEPLOYER_LEADERBOARD) as ReturnType<
      PumpDeckAPI['getDeployerLeaderboard']
    >,

  getPaperStrategies: () =>
    ipcRenderer.invoke(IPC.PAPER_SUMMARY) as ReturnType<PumpDeckAPI['getPaperStrategies']>,

  onPaperUpdate: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, strategies: StrategySummary[]) =>
      cb(strategies);
    ipcRenderer.on(IPC.PAPER_UPDATE, listener);
    return () => {
      ipcRenderer.removeListener(IPC.PAPER_UPDATE, listener);
    };
  },

  getExecutionMode: () =>
    ipcRenderer.invoke(IPC.EXEC_MODE) as ReturnType<PumpDeckAPI['getExecutionMode']>,

  getAutoTrade: () =>
    ipcRenderer.invoke(IPC.AUTO_TRADE_GET) as ReturnType<PumpDeckAPI['getAutoTrade']>,

  setAutoTrade: (enabled) =>
    ipcRenderer.invoke(IPC.AUTO_TRADE_SET, enabled) as ReturnType<PumpDeckAPI['setAutoTrade']>,

  getMarketPrices: () =>
    ipcRenderer.invoke(IPC.MARKET_PRICES) as ReturnType<PumpDeckAPI['getMarketPrices']>,

  getFearGreedIndex: () =>
    ipcRenderer.invoke(IPC.FEAR_GREED) as ReturnType<PumpDeckAPI['getFearGreedIndex']>,

  getCoinCandles: (coinId, timeframe) =>
    ipcRenderer.invoke(IPC.COIN_CANDLES, coinId, timeframe) as ReturnType<
      PumpDeckAPI['getCoinCandles']
    >,

  getMarkets: () => ipcRenderer.invoke(IPC.MARKETS) as ReturnType<PumpDeckAPI['getMarkets']>,

  getTrending: () => ipcRenderer.invoke(IPC.TRENDING) as ReturnType<PumpDeckAPI['getTrending']>,

  getPortfolio: () =>
    ipcRenderer.invoke(IPC.PORTFOLIO_GET) as ReturnType<PumpDeckAPI['getPortfolio']>,

  addHolding: (input) =>
    ipcRenderer.invoke(IPC.PORTFOLIO_ADD, input) as ReturnType<PumpDeckAPI['addHolding']>,

  removeHolding: (coinId) =>
    ipcRenderer.invoke(IPC.PORTFOLIO_REMOVE, coinId) as ReturnType<PumpDeckAPI['removeHolding']>,

  getYields: () => ipcRenderer.invoke(IPC.YIELDS) as ReturnType<PumpDeckAPI['getYields']>,

  getDcaPlan: (coinId, contribUsd, everyNDays) =>
    ipcRenderer.invoke(IPC.DCA_PLAN, coinId, contribUsd, everyNDays) as ReturnType<
      PumpDeckAPI['getDcaPlan']
    >,

  getCircuitBreaker: () =>
    ipcRenderer.invoke(IPC.CIRCUIT_BREAKER) as ReturnType<PumpDeckAPI['getCircuitBreaker']>,

  getCoins: () => ipcRenderer.invoke(IPC.COINS_GET) as ReturnType<PumpDeckAPI['getCoins']>,

  setTrackedCoins: (coins) =>
    ipcRenderer.invoke(IPC.COINS_SET, coins) as ReturnType<PumpDeckAPI['setTrackedCoins']>,

  searchCoins: (query) =>
    ipcRenderer.invoke(IPC.COINS_SEARCH, query) as ReturnType<PumpDeckAPI['searchCoins']>,

  getLongTermSignals: () =>
    ipcRenderer.invoke(IPC.LONG_TERM) as ReturnType<PumpDeckAPI['getLongTermSignals']>,

  runLongTermSim: (coinId, windowDays) =>
    ipcRenderer.invoke(IPC.LONG_TERM_SIM, coinId, windowDays) as ReturnType<
      PumpDeckAPI['runLongTermSim']
    >,

  exportClosedTrades: () =>
    ipcRenderer.invoke(IPC.EXPORT_CLOSED_TRADES) as ReturnType<PumpDeckAPI['exportClosedTrades']>,

  getFeedHealth: () =>
    ipcRenderer.invoke(IPC.FEED_HEALTH) as ReturnType<PumpDeckAPI['getFeedHealth']>,

  getStrategySettings: () =>
    ipcRenderer.invoke(IPC.STRATEGY_GET) as ReturnType<PumpDeckAPI['getStrategySettings']>,

  setStrategySettings: (patch) =>
    ipcRenderer.invoke(IPC.STRATEGY_SET, patch) as ReturnType<PumpDeckAPI['setStrategySettings']>,
};

contextBridge.exposeInMainWorld('pumpdeck', api);
