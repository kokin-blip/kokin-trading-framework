import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type PumpDeckAPI } from '../ipc-types';

const api: PumpDeckAPI = {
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

  searchCatalog: (query) =>
    ipcRenderer.invoke(IPC.CATALOG_SEARCH, query) as ReturnType<PumpDeckAPI['searchCatalog']>,

  getPortfolioView: () =>
    ipcRenderer.invoke(IPC.PORTFOLIO_VIEW) as ReturnType<PumpDeckAPI['getPortfolioView']>,

  addLot: (input) => ipcRenderer.invoke(IPC.LOT_ADD, input) as ReturnType<PumpDeckAPI['addLot']>,

  listAssetLots: (assetId) =>
    ipcRenderer.invoke(IPC.ASSET_LOTS, assetId) as ReturnType<PumpDeckAPI['listAssetLots']>,

  removeLot: (lotId) =>
    ipcRenderer.invoke(IPC.LOT_REMOVE, lotId) as ReturnType<PumpDeckAPI['removeLot']>,

  removeAsset: (assetId) =>
    ipcRenderer.invoke(IPC.ASSET_REMOVE, assetId) as ReturnType<PumpDeckAPI['removeAsset']>,

  getDashboardMovers: () =>
    ipcRenderer.invoke(IPC.DASHBOARD_MOVERS) as ReturnType<PumpDeckAPI['getDashboardMovers']>,

  getAllocationView: () =>
    ipcRenderer.invoke(IPC.ALLOCATION_VIEW) as ReturnType<PumpDeckAPI['getAllocationView']>,

  saveAllocationTargets: (targets) =>
    ipcRenderer.invoke(IPC.ALLOCATION_SAVE_TARGETS, targets) as ReturnType<
      PumpDeckAPI['saveAllocationTargets']
    >,

  getSuggestedTargets: () =>
    ipcRenderer.invoke(IPC.ALLOCATION_SUGGEST) as ReturnType<PumpDeckAPI['getSuggestedTargets']>,

  getTaxView: () => ipcRenderer.invoke(IPC.TAX_VIEW) as ReturnType<PumpDeckAPI['getTaxView']>,

  recordSale: (input) =>
    ipcRenderer.invoke(IPC.RECORD_SALE, input) as ReturnType<PumpDeckAPI['recordSale']>,

  getHarvestView: () =>
    ipcRenderer.invoke(IPC.HARVEST_VIEW) as ReturnType<PumpDeckAPI['getHarvestView']>,

  exportTaxCsv: (year) =>
    ipcRenderer.invoke(IPC.TAX_EXPORT, year) as ReturnType<PumpDeckAPI['exportTaxCsv']>,

  getCoinbaseStatus: () =>
    ipcRenderer.invoke(IPC.COINBASE_STATUS) as ReturnType<PumpDeckAPI['getCoinbaseStatus']>,

  connectCoinbase: (input) =>
    ipcRenderer.invoke(IPC.COINBASE_CONNECT, input) as ReturnType<PumpDeckAPI['connectCoinbase']>,

  syncCoinbase: () =>
    ipcRenderer.invoke(IPC.COINBASE_SYNC) as ReturnType<PumpDeckAPI['syncCoinbase']>,

  disconnectCoinbase: () =>
    ipcRenderer.invoke(IPC.COINBASE_DISCONNECT) as ReturnType<PumpDeckAPI['disconnectCoinbase']>,

  getAutoTrade: () =>
    ipcRenderer.invoke(IPC.AUTOTRADE_GET) as ReturnType<PumpDeckAPI['getAutoTrade']>,

  setAutoTradeMode: (mode) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_SET_MODE, mode) as ReturnType<
      PumpDeckAPI['setAutoTradeMode']
    >,

  setKillSwitch: (on) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_KILL, on) as ReturnType<PumpDeckAPI['setKillSwitch']>,

  runAutoTrade: () =>
    ipcRenderer.invoke(IPC.AUTOTRADE_RUN) as ReturnType<PumpDeckAPI['runAutoTrade']>,

  setAutoStrategy: (strategy) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_SET_STRATEGY, strategy) as ReturnType<
      PumpDeckAPI['setAutoStrategy']
    >,

  getStrategyComparison: () =>
    ipcRenderer.invoke(IPC.STRATEGY_COMPARE) as ReturnType<PumpDeckAPI['getStrategyComparison']>,

  getStrategyBacktest: (rebalanceEveryDays) =>
    ipcRenderer.invoke(IPC.STRATEGY_BACKTEST, rebalanceEveryDays) as ReturnType<
      PumpDeckAPI['getStrategyBacktest']
    >,

  getStrategyConfig: () =>
    ipcRenderer.invoke(IPC.STRATEGY_CONFIG_GET) as ReturnType<PumpDeckAPI['getStrategyConfig']>,

  setStrategyConfig: (patch) =>
    ipcRenderer.invoke(IPC.STRATEGY_CONFIG_SET, patch) as ReturnType<
      PumpDeckAPI['setStrategyConfig']
    >,

  getPlaybackData: (coinId, dcaEveryDays) =>
    ipcRenderer.invoke(IPC.PLAYBACK_DATA, coinId, dcaEveryDays) as ReturnType<
      PumpDeckAPI['getPlaybackData']
    >,

  getPaperWallet: () =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_GET) as ReturnType<PumpDeckAPI['getPaperWallet']>,

  setPaperPosition: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_SET, input) as ReturnType<
      PumpDeckAPI['setPaperPosition']
    >,

  clearPaperWallet: () =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_CLEAR) as ReturnType<PumpDeckAPI['clearPaperWallet']>,

  seedPaperWalletFromPortfolio: () =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_SEED_PORTFOLIO) as ReturnType<
      PumpDeckAPI['seedPaperWalletFromPortfolio']
    >,

  getPaperMonitor: () =>
    ipcRenderer.invoke(IPC.PAPER_MONITOR_GET) as ReturnType<PumpDeckAPI['getPaperMonitor']>,

  setPaperMonitor: (enabled) =>
    ipcRenderer.invoke(IPC.PAPER_MONITOR_SET, enabled) as ReturnType<
      PumpDeckAPI['setPaperMonitor']
    >,

  startPaperRun: () =>
    ipcRenderer.invoke(IPC.PAPER_RUN_START) as ReturnType<PumpDeckAPI['startPaperRun']>,

  endPaperRun: () =>
    ipcRenderer.invoke(IPC.PAPER_RUN_END) as ReturnType<PumpDeckAPI['endPaperRun']>,

  getPaperActivity: () =>
    ipcRenderer.invoke(IPC.PAPER_ACTIVITY_GET) as ReturnType<PumpDeckAPI['getPaperActivity']>,

  clearPaperActivity: () =>
    ipcRenderer.invoke(IPC.PAPER_ACTIVITY_CLEAR) as ReturnType<PumpDeckAPI['clearPaperActivity']>,

  runPaperBacktest: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_BACKTEST, input) as ReturnType<
      PumpDeckAPI['runPaperBacktest']
    >,

  listWallets: () => ipcRenderer.invoke(IPC.WALLET_LIST) as ReturnType<PumpDeckAPI['listWallets']>,

  addWallet: (input) =>
    ipcRenderer.invoke(IPC.WALLET_ADD, input) as ReturnType<PumpDeckAPI['addWallet']>,

  removeWallet: (id) =>
    ipcRenderer.invoke(IPC.WALLET_REMOVE, id) as ReturnType<PumpDeckAPI['removeWallet']>,

  syncWallets: () => ipcRenderer.invoke(IPC.WALLET_SYNC) as ReturnType<PumpDeckAPI['syncWallets']>,

  getWatchlist: () => ipcRenderer.invoke(IPC.WATCHLIST_GET) as ReturnType<PumpDeckAPI['getWatchlist']>,

  addWatchEntry: (input) =>
    ipcRenderer.invoke(IPC.WATCHLIST_ADD, input) as ReturnType<PumpDeckAPI['addWatchEntry']>,

  removeWatchEntry: (id) =>
    ipcRenderer.invoke(IPC.WATCHLIST_REMOVE, id) as ReturnType<PumpDeckAPI['removeWatchEntry']>,

  getAdvisorStatus: () =>
    ipcRenderer.invoke(IPC.ADVISOR_STATUS) as ReturnType<PumpDeckAPI['getAdvisorStatus']>,

  connectAdvisor: (key) =>
    ipcRenderer.invoke(IPC.ADVISOR_CONNECT, key) as ReturnType<PumpDeckAPI['connectAdvisor']>,

  disconnectAdvisor: () =>
    ipcRenderer.invoke(IPC.ADVISOR_DISCONNECT) as ReturnType<PumpDeckAPI['disconnectAdvisor']>,

  setAdvisorModel: (model) =>
    ipcRenderer.invoke(IPC.ADVISOR_SET_MODEL, model) as ReturnType<PumpDeckAPI['setAdvisorModel']>,

  askAdvisor: (input) =>
    ipcRenderer.invoke(IPC.ADVISOR_ASK, input) as ReturnType<PumpDeckAPI['askAdvisor']>,

  markAdvisorWelcomeSeen: () =>
    ipcRenderer.invoke(IPC.ADVISOR_MARK_WELCOME) as ReturnType<
      PumpDeckAPI['markAdvisorWelcomeSeen']
    >,

  synthesizeSpeech: (input) =>
    ipcRenderer.invoke(IPC.ADVISOR_TTS, input) as ReturnType<PumpDeckAPI['synthesizeSpeech']>,

  getYields: () => ipcRenderer.invoke(IPC.YIELDS) as ReturnType<PumpDeckAPI['getYields']>,

  getDcaPlan: (coinId, contribUsd, everyNDays) =>
    ipcRenderer.invoke(IPC.DCA_PLAN, coinId, contribUsd, everyNDays) as ReturnType<
      PumpDeckAPI['getDcaPlan']
    >,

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

  getPerformanceView: () =>
    ipcRenderer.invoke(IPC.PERFORMANCE_VIEW) as ReturnType<PumpDeckAPI['getPerformanceView']>,

  getAlerts: () => ipcRenderer.invoke(IPC.ALERTS_GET) as ReturnType<PumpDeckAPI['getAlerts']>,

  setAlertRules: (patch) =>
    ipcRenderer.invoke(IPC.ALERTS_CONFIG_SET, patch) as ReturnType<PumpDeckAPI['setAlertRules']>,

  markAlertsRead: () =>
    ipcRenderer.invoke(IPC.ALERTS_MARK_READ) as ReturnType<PumpDeckAPI['markAlertsRead']>,

  clearAlerts: () => ipcRenderer.invoke(IPC.ALERTS_CLEAR) as ReturnType<PumpDeckAPI['clearAlerts']>,

  getSettings: () => ipcRenderer.invoke(IPC.SETTINGS_GET) as ReturnType<PumpDeckAPI['getSettings']>,

  setSettings: (patch) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET, patch) as ReturnType<PumpDeckAPI['setSettings']>,
};

contextBridge.exposeInMainWorld('kokintrader', api);
