import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'path';
import { loadConfigAsync } from '../../core/config';
import { getRpcClient } from '../../core/rpc';
import { openDatabase, getTokenHistory, getSignalsForMint } from '../../core/storage';
import { createDexScreenerEnricher, createPumpPortalFeed } from '../../core/ingestion';
import type { TokenFeed, FeedStatus } from '../../core/ingestion/websocket';
import { createTokenSnapshotCache, createRiskReportCache } from '../../core/cache';
import { createSemaphore } from '../../core/concurrency';
import { createPipeline, type PipelineEvent } from '../../core/pipeline';
import { analyze } from '../../cli/analyze';
import { IPC, type AppPipelineEvent } from '../ipc-types';
import type { Db } from '../../core/storage';

// ---------------------------------------------------------------------------
// App state (initialized in app.whenReady)
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
let feed: TokenFeed | null = null;
/** Last known feed status — kept in sync so the UI can seed itself on mount. */
let feedStatus: FeedStatus = 'disconnected';

/** Ring buffer of the last 200 scored events, newest last. */
const recentEvents: AppPipelineEvent[] = [];
const MAX_RECENT = 200;

function pushRecent(event: AppPipelineEvent): void {
  recentEvents.push(event);
  if (recentEvents.length > MAX_RECENT) recentEvents.shift();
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

  // Open external links in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------------------------------------------------------------------------
// Core initialization
// ---------------------------------------------------------------------------

async function initCore(): Promise<void> {
  const { config } = await loadConfigAsync();
  db = openDatabase(config.databasePath);

  const rpc = getRpcClient(config.rpcUrl);
  const enricher = createDexScreenerEnricher();
  const snapshotCache = createTokenSnapshotCache();
  const riskCache = createRiskReportCache();
  const semaphore = createSemaphore(5);

  const pipeline = createPipeline({
    rpc,
    db,
    enricher,
    snapshotCache,
    riskCache,
    semaphore,
    thresholds: config.thresholds,
    onScore: (event: PipelineEvent) => {
      const payload: AppPipelineEvent = event;
      pushRecent(payload);
      mainWindow?.webContents.send(IPC.FEED_EVENT, payload);
    },
    onError: (err, mint) => {
      console.error(`[pipeline] ${mint}: ${err.message}`);
    },
  });

  feed = createPumpPortalFeed({
    feedUrl: config.feedUrl,
    onEvent: (event) => {
      void pipeline.handleFeedEvent(event);
    },
    onError: (err) => {
      console.error(`[feed] ${err.message}`);
    },
    onStatusChange: (status) => {
      feedStatus = status;
      mainWindow?.webContents.send(IPC.FEED_STATUS, status);
    },
  });

  // Auto-start the feed so it's already connecting by the time the user opens
  // the Live Feed tab — and so the ring buffer is warm with recent launches.
  feed.start();
}

// ---------------------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle(IPC.ANALYZE, async (_event, mint: string) => {
    return analyze(mint);
  });

  ipcMain.handle(IPC.FEED_START, () => {
    feed?.start();
  });

  ipcMain.handle(IPC.FEED_STOP, async () => {
    await feed?.stop();
  });

  ipcMain.handle(IPC.FEED_STATUS_GET, () => {
    return feed?.status() ?? feedStatus;
  });

  ipcMain.handle(IPC.FEED_RECENT, (_event, limit: number = 100) => {
    return recentEvents.slice(-limit);
  });

  ipcMain.handle(IPC.TOKEN_HISTORY, (_event, mint: string) => {
    if (!db) return [];
    return getTokenHistory(mint, db);
  });

  ipcMain.handle(IPC.TOKEN_SIGNALS, (_event, mint: string) => {
    if (!db) return [];
    return getSignalsForMint(mint, db);
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  registerIpc();
  createWindow();
  await initCore().catch((err: unknown) => {
    console.error('[main] core init failed:', err);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    feed?.stop().finally(() => app.quit());
  }
});
