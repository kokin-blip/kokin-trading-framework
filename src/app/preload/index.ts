import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type KokinCryptoAPI } from '../ipc-types';

const api: KokinCryptoAPI = {
  getMarketPrices: () =>
    ipcRenderer.invoke(IPC.MARKET_PRICES) as ReturnType<KokinCryptoAPI['getMarketPrices']>,

  getFearGreedIndex: () =>
    ipcRenderer.invoke(IPC.FEAR_GREED) as ReturnType<KokinCryptoAPI['getFearGreedIndex']>,

  getCoinCandles: (coinId, timeframe) =>
    ipcRenderer.invoke(IPC.COIN_CANDLES, coinId, timeframe) as ReturnType<
      KokinCryptoAPI['getCoinCandles']
    >,

  getMarkets: () => ipcRenderer.invoke(IPC.MARKETS) as ReturnType<KokinCryptoAPI['getMarkets']>,

  getTrending: () => ipcRenderer.invoke(IPC.TRENDING) as ReturnType<KokinCryptoAPI['getTrending']>,

  searchCatalog: (query) =>
    ipcRenderer.invoke(IPC.CATALOG_SEARCH, query) as ReturnType<KokinCryptoAPI['searchCatalog']>,

  getPortfolioView: () =>
    ipcRenderer.invoke(IPC.PORTFOLIO_VIEW) as ReturnType<KokinCryptoAPI['getPortfolioView']>,

  addLot: (input) => ipcRenderer.invoke(IPC.LOT_ADD, input) as ReturnType<KokinCryptoAPI['addLot']>,

  listAssetLots: (assetId) =>
    ipcRenderer.invoke(IPC.ASSET_LOTS, assetId) as ReturnType<KokinCryptoAPI['listAssetLots']>,

  removeLot: (lotId) =>
    ipcRenderer.invoke(IPC.LOT_REMOVE, lotId) as ReturnType<KokinCryptoAPI['removeLot']>,

  removeAsset: (assetId) =>
    ipcRenderer.invoke(IPC.ASSET_REMOVE, assetId) as ReturnType<KokinCryptoAPI['removeAsset']>,

  getDashboardMovers: () =>
    ipcRenderer.invoke(IPC.DASHBOARD_MOVERS) as ReturnType<KokinCryptoAPI['getDashboardMovers']>,

  getAllocationView: () =>
    ipcRenderer.invoke(IPC.ALLOCATION_VIEW) as ReturnType<KokinCryptoAPI['getAllocationView']>,

  saveAllocationTargets: (targets) =>
    ipcRenderer.invoke(IPC.ALLOCATION_SAVE_TARGETS, targets) as ReturnType<
      KokinCryptoAPI['saveAllocationTargets']
    >,

  getSuggestedTargets: (method) =>
    ipcRenderer.invoke(IPC.ALLOCATION_SUGGEST, method) as ReturnType<
      KokinCryptoAPI['getSuggestedTargets']
    >,

  getTaxView: () => ipcRenderer.invoke(IPC.TAX_VIEW) as ReturnType<KokinCryptoAPI['getTaxView']>,

  recordSale: (input) =>
    ipcRenderer.invoke(IPC.RECORD_SALE, input) as ReturnType<KokinCryptoAPI['recordSale']>,

  deleteDisposal: (id) =>
    ipcRenderer.invoke(IPC.DELETE_DISPOSAL, id) as ReturnType<KokinCryptoAPI['deleteDisposal']>,

  getHarvestView: () =>
    ipcRenderer.invoke(IPC.HARVEST_VIEW) as ReturnType<KokinCryptoAPI['getHarvestView']>,

  exportTaxCsv: (year) =>
    ipcRenderer.invoke(IPC.TAX_EXPORT, year) as ReturnType<KokinCryptoAPI['exportTaxCsv']>,

  getCoinbaseStatus: () =>
    ipcRenderer.invoke(IPC.COINBASE_STATUS) as ReturnType<KokinCryptoAPI['getCoinbaseStatus']>,

  connectCoinbase: (input) =>
    ipcRenderer.invoke(IPC.COINBASE_CONNECT, input) as ReturnType<
      KokinCryptoAPI['connectCoinbase']
    >,

  connectCoinbaseFromJson: (json) =>
    ipcRenderer.invoke(IPC.COINBASE_CONNECT_JSON, json) as ReturnType<
      KokinCryptoAPI['connectCoinbaseFromJson']
    >,

  connectCoinbaseFromKeyFile: () =>
    ipcRenderer.invoke(IPC.COINBASE_CONNECT_FILE) as ReturnType<
      KokinCryptoAPI['connectCoinbaseFromKeyFile']
    >,

  syncCoinbase: () =>
    ipcRenderer.invoke(IPC.COINBASE_SYNC) as ReturnType<KokinCryptoAPI['syncCoinbase']>,
  getCoinbaseImportDiscrepancies: () =>
    ipcRenderer.invoke(IPC.COINBASE_IMPORT_DISCREPANCIES) as ReturnType<
      KokinCryptoAPI['getCoinbaseImportDiscrepancies']
    >,
  resolveCoinbaseImport: (input) =>
    ipcRenderer.invoke(IPC.COINBASE_IMPORT_RESOLVE, input) as ReturnType<
      KokinCryptoAPI['resolveCoinbaseImport']
    >,

  disconnectCoinbase: () =>
    ipcRenderer.invoke(IPC.COINBASE_DISCONNECT) as ReturnType<KokinCryptoAPI['disconnectCoinbase']>,

  getCoinGeckoStatus: () =>
    ipcRenderer.invoke(IPC.COINGECKO_STATUS) as ReturnType<KokinCryptoAPI['getCoinGeckoStatus']>,

  connectCoinGecko: (apiKey) =>
    ipcRenderer.invoke(IPC.COINGECKO_CONNECT, apiKey) as ReturnType<
      KokinCryptoAPI['connectCoinGecko']
    >,

  disconnectCoinGecko: () =>
    ipcRenderer.invoke(IPC.COINGECKO_DISCONNECT) as ReturnType<
      KokinCryptoAPI['disconnectCoinGecko']
    >,

  syncCoinGeckoResearch: () =>
    ipcRenderer.invoke(IPC.COINGECKO_RESEARCH_SYNC) as ReturnType<
      KokinCryptoAPI['syncCoinGeckoResearch']
    >,

  runResearchMatrix: (config) =>
    ipcRenderer.invoke(IPC.RESEARCH_MATRIX_RUN, config) as ReturnType<
      KokinCryptoAPI['runResearchMatrix']
    >,

  cancelResearchMatrix: () =>
    ipcRenderer.invoke(IPC.RESEARCH_MATRIX_CANCEL) as ReturnType<
      KokinCryptoAPI['cancelResearchMatrix']
    >,

  getResearchRuns: () =>
    ipcRenderer.invoke(IPC.RESEARCH_RUNS) as ReturnType<KokinCryptoAPI['getResearchRuns']>,

  startResearchJob: (request) =>
    ipcRenderer.invoke(IPC.RESEARCH_JOB_START, request) as ReturnType<
      KokinCryptoAPI['startResearchJob']
    >,

  listResearchJobs: () =>
    ipcRenderer.invoke(IPC.RESEARCH_JOB_LIST) as ReturnType<KokinCryptoAPI['listResearchJobs']>,

  getResearchJob: (id) =>
    ipcRenderer.invoke(IPC.RESEARCH_JOB_GET, id) as ReturnType<KokinCryptoAPI['getResearchJob']>,

  cancelResearchJob: (id) =>
    ipcRenderer.invoke(IPC.RESEARCH_JOB_CANCEL, id) as ReturnType<
      KokinCryptoAPI['cancelResearchJob']
    >,

  startResearchStress: (config) =>
    ipcRenderer.invoke(IPC.RESEARCH_STRESS_START, config) as ReturnType<
      KokinCryptoAPI['startResearchStress']
    >,

  getAutoTrade: () =>
    ipcRenderer.invoke(IPC.AUTOTRADE_GET) as ReturnType<KokinCryptoAPI['getAutoTrade']>,

  setAutoTradeMode: (mode) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_SET_MODE, mode) as ReturnType<
      KokinCryptoAPI['setAutoTradeMode']
    >,

  setKillSwitch: (on) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_KILL, on) as ReturnType<KokinCryptoAPI['setKillSwitch']>,

  acknowledgeSafetyStop: (input) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_STOP_ACKNOWLEDGE, input) as ReturnType<
      KokinCryptoAPI['acknowledgeSafetyStop']
    >,

  runAutoTrade: () =>
    ipcRenderer.invoke(IPC.AUTOTRADE_RUN) as ReturnType<KokinCryptoAPI['runAutoTrade']>,

  setAutoStrategy: (strategy) =>
    ipcRenderer.invoke(IPC.AUTOTRADE_SET_STRATEGY, strategy) as ReturnType<
      KokinCryptoAPI['setAutoStrategy']
    >,

  getStrategyComparison: () =>
    ipcRenderer.invoke(IPC.STRATEGY_COMPARE) as ReturnType<KokinCryptoAPI['getStrategyComparison']>,

  getStrategyBacktest: (rebalanceEveryDays) =>
    ipcRenderer.invoke(IPC.STRATEGY_BACKTEST, rebalanceEveryDays) as ReturnType<
      KokinCryptoAPI['getStrategyBacktest']
    >,

  getSimulationLab: () =>
    ipcRenderer.invoke(IPC.SIMULATION_LAB) as ReturnType<KokinCryptoAPI['getSimulationLab']>,

  getKokibotCrew: () =>
    ipcRenderer.invoke(IPC.KOKIBOT_CREW) as ReturnType<KokinCryptoAPI['getKokibotCrew']>,

  runKokibotWorkerChecks: () =>
    ipcRenderer.invoke(IPC.KOKIBOT_WORKERS_RUN) as ReturnType<
      KokinCryptoAPI['runKokibotWorkerChecks']
    >,

  applyKokibotSafeProposals: () =>
    ipcRenderer.invoke(IPC.KOKIBOT_PROPOSALS_APPLY) as ReturnType<
      KokinCryptoAPI['applyKokibotSafeProposals']
    >,

  setKokibotAutonomy: (enabled) =>
    ipcRenderer.invoke(IPC.KOKIBOT_AUTONOMY_SET, enabled) as ReturnType<
      KokinCryptoAPI['setKokibotAutonomy']
    >,

  setKokibotWorkersEnabled: (enabled) =>
    ipcRenderer.invoke(IPC.KOKIBOT_WORKERS_SET, enabled) as ReturnType<
      KokinCryptoAPI['setKokibotWorkersEnabled']
    >,

  setKokibotControllerAutoApply: (enabled) =>
    ipcRenderer.invoke(IPC.KOKIBOT_CONTROLLER_AUTO_APPLY_SET, enabled) as ReturnType<
      KokinCryptoAPI['setKokibotControllerAutoApply']
    >,

  getResearchInbox: () =>
    ipcRenderer.invoke(IPC.RESEARCH_INBOX) as ReturnType<KokinCryptoAPI['getResearchInbox']>,

  addResearchHypothesis: (input) =>
    ipcRenderer.invoke(IPC.RESEARCH_ADD_HYPOTHESIS, input) as ReturnType<
      KokinCryptoAPI['addResearchHypothesis']
    >,

  validateResearchHypothesis: (hypothesisId) =>
    ipcRenderer.invoke(IPC.RESEARCH_VALIDATE_HYPOTHESIS, hypothesisId) as ReturnType<
      KokinCryptoAPI['validateResearchHypothesis']
    >,

  getRealityCheck: () =>
    ipcRenderer.invoke(IPC.REALITY_CHECK) as ReturnType<KokinCryptoAPI['getRealityCheck']>,

  getContributionPlan: (budgetUsd, cadence) =>
    ipcRenderer.invoke(IPC.CONTRIBUTION_PLAN, budgetUsd, cadence) as ReturnType<
      KokinCryptoAPI['getContributionPlan']
    >,

  getEvidenceTracker: () =>
    ipcRenderer.invoke(IPC.EVIDENCE_TRACKER) as ReturnType<KokinCryptoAPI['getEvidenceTracker']>,

  exportEvidenceReport: () =>
    ipcRenderer.invoke(IPC.EVIDENCE_EXPORT) as ReturnType<KokinCryptoAPI['exportEvidenceReport']>,

  getSaleTaxPreview: (assetId, quantity, proceedsUsd) =>
    ipcRenderer.invoke(IPC.TAX_PREVIEW, assetId, quantity, proceedsUsd) as ReturnType<
      KokinCryptoAPI['getSaleTaxPreview']
    >,

  getBotView: () => ipcRenderer.invoke(IPC.BOT_VIEW) as ReturnType<KokinCryptoAPI['getBotView']>,

  getNewsView: () => ipcRenderer.invoke(IPC.NEWS_VIEW) as ReturnType<KokinCryptoAPI['getNewsView']>,

  setManagedBudget: (budget) =>
    ipcRenderer.invoke(IPC.BOT_SET_BUDGET, budget) as ReturnType<
      KokinCryptoAPI['setManagedBudget']
    >,

  getMetaLabelStudy: () =>
    ipcRenderer.invoke(IPC.META_LABEL_STUDY) as ReturnType<KokinCryptoAPI['getMetaLabelStudy']>,

  getStrategyConfig: () =>
    ipcRenderer.invoke(IPC.STRATEGY_CONFIG_GET) as ReturnType<KokinCryptoAPI['getStrategyConfig']>,

  setStrategyConfig: (patch) =>
    ipcRenderer.invoke(IPC.STRATEGY_CONFIG_SET, patch) as ReturnType<
      KokinCryptoAPI['setStrategyConfig']
    >,

  getPlaybackData: (coinId, dcaEveryDays) =>
    ipcRenderer.invoke(IPC.PLAYBACK_DATA, coinId, dcaEveryDays) as ReturnType<
      KokinCryptoAPI['getPlaybackData']
    >,

  getPaperWallet: () =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_GET) as ReturnType<KokinCryptoAPI['getPaperWallet']>,

  setPaperPosition: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_SET, input) as ReturnType<
      KokinCryptoAPI['setPaperPosition']
    >,

  clearPaperWallet: () =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_CLEAR) as ReturnType<KokinCryptoAPI['clearPaperWallet']>,

  seedPaperWalletEvenBudget: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_SEED_BUDGET, input) as ReturnType<
      KokinCryptoAPI['seedPaperWalletEvenBudget']
    >,

  autoAllocatePaperWallet: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_AUTO_ALLOCATE, input) as ReturnType<
      KokinCryptoAPI['autoAllocatePaperWallet']
    >,

  getPaperMonitor: () =>
    ipcRenderer.invoke(IPC.PAPER_MONITOR_GET) as ReturnType<KokinCryptoAPI['getPaperMonitor']>,

  setPaperMonitor: (enabled) =>
    ipcRenderer.invoke(IPC.PAPER_MONITOR_SET, enabled) as ReturnType<
      KokinCryptoAPI['setPaperMonitor']
    >,

  startPaperRun: () =>
    ipcRenderer.invoke(IPC.PAPER_RUN_START) as ReturnType<KokinCryptoAPI['startPaperRun']>,

  endPaperRun: () =>
    ipcRenderer.invoke(IPC.PAPER_RUN_END) as ReturnType<KokinCryptoAPI['endPaperRun']>,

  getPaperActivity: () =>
    ipcRenderer.invoke(IPC.PAPER_ACTIVITY_GET) as ReturnType<KokinCryptoAPI['getPaperActivity']>,

  clearPaperActivity: () =>
    ipcRenderer.invoke(IPC.PAPER_ACTIVITY_CLEAR) as ReturnType<
      KokinCryptoAPI['clearPaperActivity']
    >,

  runPaperBacktest: (input) =>
    ipcRenderer.invoke(IPC.PAPER_WALLET_BACKTEST, input) as ReturnType<
      KokinCryptoAPI['runPaperBacktest']
    >,

  listWallets: () =>
    ipcRenderer.invoke(IPC.WALLET_LIST) as ReturnType<KokinCryptoAPI['listWallets']>,

  addWallet: (input) =>
    ipcRenderer.invoke(IPC.WALLET_ADD, input) as ReturnType<KokinCryptoAPI['addWallet']>,

  removeWallet: (id) =>
    ipcRenderer.invoke(IPC.WALLET_REMOVE, id) as ReturnType<KokinCryptoAPI['removeWallet']>,

  syncWallets: () =>
    ipcRenderer.invoke(IPC.WALLET_SYNC) as ReturnType<KokinCryptoAPI['syncWallets']>,

  getWatchlist: () =>
    ipcRenderer.invoke(IPC.WATCHLIST_GET) as ReturnType<KokinCryptoAPI['getWatchlist']>,

  addWatchEntry: (input) =>
    ipcRenderer.invoke(IPC.WATCHLIST_ADD, input) as ReturnType<KokinCryptoAPI['addWatchEntry']>,

  removeWatchEntry: (id) =>
    ipcRenderer.invoke(IPC.WATCHLIST_REMOVE, id) as ReturnType<KokinCryptoAPI['removeWatchEntry']>,

  getAdvisorStatus: () =>
    ipcRenderer.invoke(IPC.ADVISOR_STATUS) as ReturnType<KokinCryptoAPI['getAdvisorStatus']>,

  connectAdvisor: (key) =>
    ipcRenderer.invoke(IPC.ADVISOR_CONNECT, key) as ReturnType<KokinCryptoAPI['connectAdvisor']>,

  disconnectAdvisor: () =>
    ipcRenderer.invoke(IPC.ADVISOR_DISCONNECT) as ReturnType<KokinCryptoAPI['disconnectAdvisor']>,

  setAdvisorModel: (model) =>
    ipcRenderer.invoke(IPC.ADVISOR_SET_MODEL, model) as ReturnType<
      KokinCryptoAPI['setAdvisorModel']
    >,

  askAdvisor: (input) =>
    ipcRenderer.invoke(IPC.ADVISOR_ASK, input) as ReturnType<KokinCryptoAPI['askAdvisor']>,

  markAdvisorWelcomeSeen: () =>
    ipcRenderer.invoke(IPC.ADVISOR_MARK_WELCOME) as ReturnType<
      KokinCryptoAPI['markAdvisorWelcomeSeen']
    >,

  synthesizeSpeech: (input) =>
    ipcRenderer.invoke(IPC.ADVISOR_TTS, input) as ReturnType<KokinCryptoAPI['synthesizeSpeech']>,

  getSocialConsensus: () =>
    ipcRenderer.invoke(IPC.SOCIAL_GET) as ReturnType<KokinCryptoAPI['getSocialConsensus']>,

  getSocialStatus: () =>
    ipcRenderer.invoke(IPC.SOCIAL_STATUS) as ReturnType<KokinCryptoAPI['getSocialStatus']>,

  getYields: () => ipcRenderer.invoke(IPC.YIELDS) as ReturnType<KokinCryptoAPI['getYields']>,

  getDcaPlan: (coinId, contribUsd, everyNDays) =>
    ipcRenderer.invoke(IPC.DCA_PLAN, coinId, contribUsd, everyNDays) as ReturnType<
      KokinCryptoAPI['getDcaPlan']
    >,

  getCoins: () => ipcRenderer.invoke(IPC.COINS_GET) as ReturnType<KokinCryptoAPI['getCoins']>,

  setTrackedCoins: (coins) =>
    ipcRenderer.invoke(IPC.COINS_SET, coins) as ReturnType<KokinCryptoAPI['setTrackedCoins']>,

  searchCoins: (query) =>
    ipcRenderer.invoke(IPC.COINS_SEARCH, query) as ReturnType<KokinCryptoAPI['searchCoins']>,

  getLongTermSignals: () =>
    ipcRenderer.invoke(IPC.LONG_TERM) as ReturnType<KokinCryptoAPI['getLongTermSignals']>,

  runLongTermSim: (coinId, windowDays) =>
    ipcRenderer.invoke(IPC.LONG_TERM_SIM, coinId, windowDays) as ReturnType<
      KokinCryptoAPI['runLongTermSim']
    >,

  getPerformanceView: () =>
    ipcRenderer.invoke(IPC.PERFORMANCE_VIEW) as ReturnType<KokinCryptoAPI['getPerformanceView']>,

  getAlerts: () => ipcRenderer.invoke(IPC.ALERTS_GET) as ReturnType<KokinCryptoAPI['getAlerts']>,

  setAlertRules: (patch) =>
    ipcRenderer.invoke(IPC.ALERTS_CONFIG_SET, patch) as ReturnType<KokinCryptoAPI['setAlertRules']>,

  markAlertsRead: () =>
    ipcRenderer.invoke(IPC.ALERTS_MARK_READ) as ReturnType<KokinCryptoAPI['markAlertsRead']>,

  clearAlerts: () =>
    ipcRenderer.invoke(IPC.ALERTS_CLEAR) as ReturnType<KokinCryptoAPI['clearAlerts']>,

  testNotification: () =>
    ipcRenderer.invoke(IPC.ALERTS_TEST_NOTIFICATION) as ReturnType<
      KokinCryptoAPI['testNotification']
    >,

  addPriceTarget: (input) =>
    ipcRenderer.invoke(IPC.PRICE_TARGET_ADD, input) as ReturnType<KokinCryptoAPI['addPriceTarget']>,

  removePriceTarget: (id) =>
    ipcRenderer.invoke(IPC.PRICE_TARGET_REMOVE, id) as ReturnType<
      KokinCryptoAPI['removePriceTarget']
    >,

  setPriceTargetEnabled: (id, enabled) =>
    ipcRenderer.invoke(IPC.PRICE_TARGET_SET_ENABLED, id, enabled) as ReturnType<
      KokinCryptoAPI['setPriceTargetEnabled']
    >,

  getAppInfo: () => ipcRenderer.invoke(IPC.APP_INFO) as ReturnType<KokinCryptoAPI['getAppInfo']>,

  backupData: () => ipcRenderer.invoke(IPC.DATA_BACKUP) as ReturnType<KokinCryptoAPI['backupData']>,

  restoreData: () =>
    ipcRenderer.invoke(IPC.DATA_RESTORE) as ReturnType<KokinCryptoAPI['restoreData']>,

  revealDataFolder: () =>
    ipcRenderer.invoke(IPC.DATA_REVEAL) as ReturnType<KokinCryptoAPI['revealDataFolder']>,

  openExternalUrl: (url) =>
    ipcRenderer.invoke(IPC.OPEN_EXTERNAL, url) as ReturnType<KokinCryptoAPI['openExternalUrl']>,

  importPortfolioCsv: () =>
    ipcRenderer.invoke(IPC.CSV_IMPORT) as ReturnType<KokinCryptoAPI['importPortfolioCsv']>,

  exportTaxPacket: () =>
    ipcRenderer.invoke(IPC.TAX_PACKET_EXPORT) as ReturnType<KokinCryptoAPI['exportTaxPacket']>,

  setLaunchAtLogin: (enabled) =>
    ipcRenderer.invoke(IPC.LAUNCH_AT_LOGIN_SET, enabled) as ReturnType<
      KokinCryptoAPI['setLaunchAtLogin']
    >,

  getRecommendations: () =>
    ipcRenderer.invoke(IPC.RECOMMENDATIONS_GET) as ReturnType<KokinCryptoAPI['getRecommendations']>,

  applyRecommendationToPaper: (input) =>
    ipcRenderer.invoke(IPC.RECOMMENDATION_APPLY, input) as ReturnType<
      KokinCryptoAPI['applyRecommendationToPaper']
    >,

  setRecommendAutoApply: (on) =>
    ipcRenderer.invoke(IPC.RECOMMEND_AUTO_APPLY_SET, on) as ReturnType<
      KokinCryptoAPI['setRecommendAutoApply']
    >,

  getSettings: () =>
    ipcRenderer.invoke(IPC.SETTINGS_GET) as ReturnType<KokinCryptoAPI['getSettings']>,

  setSettings: (patch) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET, patch) as ReturnType<KokinCryptoAPI['setSettings']>,

  listWalletProfiles: () =>
    ipcRenderer.invoke(IPC.PROFILE_LIST) as ReturnType<KokinCryptoAPI['listWalletProfiles']>,

  getActiveWalletProfile: () =>
    ipcRenderer.invoke(IPC.PROFILE_GET_ACTIVE) as ReturnType<
      KokinCryptoAPI['getActiveWalletProfile']
    >,

  createWalletProfile: (input) =>
    ipcRenderer.invoke(IPC.PROFILE_CREATE, input) as ReturnType<
      KokinCryptoAPI['createWalletProfile']
    >,

  updateWalletProfile: (input) =>
    ipcRenderer.invoke(IPC.PROFILE_UPDATE, input) as ReturnType<
      KokinCryptoAPI['updateWalletProfile']
    >,

  reorderWalletProfiles: (orderedIds) =>
    ipcRenderer.invoke(IPC.PROFILE_REORDER, orderedIds) as ReturnType<
      KokinCryptoAPI['reorderWalletProfiles']
    >,

  switchWalletProfile: (id) =>
    ipcRenderer.invoke(IPC.PROFILE_SWITCH, id) as ReturnType<KokinCryptoAPI['switchWalletProfile']>,

  duplicateWalletProfile: (input) =>
    ipcRenderer.invoke(IPC.PROFILE_DUPLICATE, input) as ReturnType<
      KokinCryptoAPI['duplicateWalletProfile']
    >,

  previewWalletProfileDelete: (id) =>
    ipcRenderer.invoke(IPC.PROFILE_DELETE_PREVIEW, id) as ReturnType<
      KokinCryptoAPI['previewWalletProfileDelete']
    >,

  deleteWalletProfile: (id) =>
    ipcRenderer.invoke(IPC.PROFILE_DELETE, id) as ReturnType<KokinCryptoAPI['deleteWalletProfile']>,

  compareWalletProfiles: (ids) =>
    ipcRenderer.invoke(IPC.PROFILE_COMPARE, ids) as ReturnType<
      KokinCryptoAPI['compareWalletProfiles']
    >,

  getMultiWalletDashboard: () =>
    ipcRenderer.invoke(IPC.PROFILE_DASHBOARD) as ReturnType<
      KokinCryptoAPI['getMultiWalletDashboard']
    >,

  refreshAllCoinbaseWallets: () =>
    ipcRenderer.invoke(IPC.PROFILE_REFRESH_ALL) as ReturnType<
      KokinCryptoAPI['refreshAllCoinbaseWallets']
    >,

  getAllWalletAutomationStatus: () =>
    ipcRenderer.invoke(IPC.PROFILE_AUTOMATION_STATUS) as ReturnType<
      KokinCryptoAPI['getAllWalletAutomationStatus']
    >,
};

contextBridge.exposeInMainWorld('kokincrypto', api);
