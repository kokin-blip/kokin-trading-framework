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

  getSettings: () => ipcRenderer.invoke(IPC.SETTINGS_GET) as ReturnType<PumpDeckAPI['getSettings']>,

  setSettings: (patch) =>
    ipcRenderer.invoke(IPC.SETTINGS_SET, patch) as ReturnType<PumpDeckAPI['setSettings']>,
};

contextBridge.exposeInMainWorld('pumpdeck', api);
