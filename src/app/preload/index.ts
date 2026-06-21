import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type PumpDeckAPI, type AppPipelineEvent, type FeedStatus } from '../ipc-types';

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

  getApiStatus: () =>
    ipcRenderer.invoke(IPC.API_STATUS) as ReturnType<PumpDeckAPI['getApiStatus']>,

  onFeedEvent: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, event: AppPipelineEvent) => cb(event);
    ipcRenderer.on(IPC.FEED_EVENT, listener);
    return () => { ipcRenderer.removeListener(IPC.FEED_EVENT, listener); };
  },

  onFeedStatus: (cb) => {
    const listener = (_: Electron.IpcRendererEvent, status: FeedStatus) => cb(status);
    ipcRenderer.on(IPC.FEED_STATUS, listener);
    return () => { ipcRenderer.removeListener(IPC.FEED_STATUS, listener); };
  },
};

contextBridge.exposeInMainWorld('pumpdeck', api);
