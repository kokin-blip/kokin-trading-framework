import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'path';
import { PublicKey } from '@solana/web3.js';
import { loadConfigAsync } from '../../core/config';
import { getRpcClient, getRpcCallCount } from '../../core/rpc';
import {
  openDatabase,
  getTokenHistory,
  getSignalsForMint,
  listTrackedWallets,
  upsertTrackedWallet,
  removeTrackedWallet,
  insertWalletHit,
  getRecentWalletHits,
  loadSimAccount,
} from '../../core/storage';
import { createPaperSession, type PaperSession } from '../../core/execution';
import { createSimAccount, summarizeSimAccount } from '../../core/simulation';
import { POLITICIAN_WALLETS } from '../../core/wallets';
import {
  createDexScreenerEnricher,
  createPumpPortalFeed,
  walletHitFromTrade,
  createRpcWalletWatcher,
  createRpcWalletWatcherDeps,
} from '../../core/ingestion';
import type { TokenFeed, FeedStatus } from '../../core/ingestion/websocket';
import type { WalletWatcher } from '../../core/ingestion';
import type { TrackedWallet } from '../../core/types/wallet';
import { createTokenSnapshotCache, createRiskReportCache } from '../../core/cache';
import { createSemaphore } from '../../core/concurrency';
import { createFullHttpClient, createRateLimiterRegistry } from '../../core/http';
import type { HttpClient, RateLimiterRegistry } from '../../core/http';
import { getLunarCrushUsage } from '../../core/sentiment';
import { createPipeline, type PipelineEvent } from '../../core/pipeline';
import { analyze } from '../../cli/analyze';
import {
  IPC,
  type AppPipelineEvent,
  type ApiStatus,
  type ApiBudget,
  type AddWalletInput,
  type AddWalletResult,
  type ExecutionMode,
} from '../ipc-types';
import type { Db } from '../../core/storage';

// Dev-only: expose the Chrome DevTools Protocol on a fixed port when
// PUMPDECK_DEBUG_PORT is set, so tooling can drive/screenshot the renderer
// (CDP screenshots don't need macOS Screen Recording permission). No effect
// unless the env var is present, so it's inert in normal/production runs.
if (process.env['PUMPDECK_DEBUG_PORT']) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['PUMPDECK_DEBUG_PORT']);
}

// ---------------------------------------------------------------------------
// App state (initialized in app.whenReady)
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
let feed: TokenFeed | null = null;
/** On-chain tracked-wallet watcher (replaces PumpPortal's paid account-trade feed). */
let walletWatcher: WalletWatcher | null = null;
/** Last known feed status — kept in sync so the UI can seed itself on mount. */
let feedStatus: FeedStatus = 'disconnected';
/**
 * Shared "paper-live" forward paper-trading session — the same SimAccount the
 * `pumpdeck paper` CLI persists, so app and CLI accumulate one portfolio. It is
 * driven from the pipeline's `onScore` and marked to market on a timer; it only
 * accrues while the live feed is running (no feed ⇒ no scores ⇒ no trades).
 */
let paperSession: PaperSession | null = null;
/** Marks open positions to market periodically so equity/P&L stay current. */
let markTimer: ReturnType<typeof setInterval> | null = null;
/** Whether execution is simulated ('paper') or real ('live') — from config. */
let executionMode: ExecutionMode = 'paper';

/** The shared paper account id, matching the `pumpdeck paper` CLI default. */
const PAPER_ACCOUNT_ID = 'paper-live';
/** Starting virtual balance for a brand-new paper session, in SOL. */
const PAPER_STARTING_BALANCE_SOL = 10;
/** How often to mark open positions to market (ms). */
const MARK_INTERVAL_MS = 30_000;

/** Push the current paper-portfolio summary to the renderer. */
function emitPaperUpdate(): void {
  if (!paperSession) return;
  mainWindow?.webContents.send(IPC.PAPER_UPDATE, summarizeSimAccount(paperSession.account()));
}

// ---------------------------------------------------------------------------
// API usage tracking — powers the Network usage bars (see collectApiStatus)
// ---------------------------------------------------------------------------

/** Shared per-domain rate limiter; its token buckets are the "requests left". */
let rateRegistry: RateLimiterRegistry | null = null;
/** Cumulative DexScreener requests this session (the limiter doesn't total). */
let dexCallCount = 0;

const DEXSCREENER_HOST = 'api.dexscreener.com';
/** Mirrors the registry's default budget for DexScreener (300 req / 5 min). */
const DEX_CAPACITY = 300;

/** Snapshot every tracked API's remaining budget for the Network usage tracker. */
function collectApiStatus(): ApiStatus {
  const budgets: ApiBudget[] = [];

  // DexScreener — metered by our own rate limiter; tokens left = requests left
  // before the window refills. This bucket actually depletes as the feed runs.
  const dexRemaining = rateRegistry?.forDomain(DEXSCREENER_HOST).available() ?? DEX_CAPACITY;
  budgets.push({
    id: 'dexscreener',
    label: 'DexScreener',
    note: 'Price, liquidity & market data',
    remaining: dexRemaining,
    capacity: DEX_CAPACITY,
    window: '5 min',
    sessionCount: dexCallCount,
    active: dexCallCount > 0,
  });

  // Solana RPC — the provider's plan governs the real ceiling, which we don't
  // know here; surface the session call count as a running counter instead.
  const rpcCalls = getRpcCallCount();
  budgets.push({
    id: 'rpc',
    label: 'Solana RPC',
    note: 'On-chain mint, authorities & holders',
    remaining: rpcCalls,
    capacity: null,
    window: 'session',
    sessionCount: rpcCalls,
    active: rpcCalls > 0,
  });

  // LunarCrush — metered by the provider's own rate-limit headers, captured on
  // each sentiment fetch. Idle until sentiment is enabled in the pipeline.
  const lc = getLunarCrushUsage();
  budgets.push({
    id: 'lunarcrush',
    label: 'LunarCrush',
    note: 'Social sentiment (optional)',
    remaining: lc.remaining,
    capacity: lc.limit > 0 ? lc.limit : null,
    window: 'rolling',
    sessionCount: lc.totalFetches,
    active: lc.totalFetches > 0,
  });

  return { budgets, sampledAt: Date.now() };
}

/** Ring buffer of the last 200 scored events, newest last. */
const recentEvents: AppPipelineEvent[] = [];
const MAX_RECENT = 200;

function pushRecent(event: AppPipelineEvent): void {
  recentEvents.push(event);
  if (recentEvents.length > MAX_RECENT) recentEvents.shift();
}

/**
 * Tracked "famous person" wallets, kept in memory (address → wallet) so the
 * wallet watcher's onTrade handler can resolve a label without a DB round-trip
 * per event. The DB remains the source of truth; this map mirrors it.
 */
const trackedWallets = new Map<string, TrackedWallet>();

/** Validate a base58 Solana address by attempting to construct a PublicKey. */
function isValidSolanaAddress(address: string): boolean {
  try {
    return Boolean(new PublicKey(address));
  } catch {
    return false;
  }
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

  // Warm the tracked-wallet map from the DB so the feed can subscribe to them
  // on its first connection and resolve labels for incoming trades.
  for (const w of listTrackedWallets(db)) trackedWallets.set(w.address, w);

  // Resume (or open) the shared paper-trading portfolio. Live trading (5.8) is
  // not enabled, so we're always in paper mode today; the indicator flips with
  // config the moment it is.
  executionMode = config.paperTradingDefault ? 'paper' : 'live';
  const paperAccount =
    loadSimAccount(PAPER_ACCOUNT_ID, db) ??
    createSimAccount({ id: PAPER_ACCOUNT_ID, mode: 'forward', startingBalanceSol: PAPER_STARTING_BALANCE_SOL });
  paperSession = createPaperSession({
    account: paperAccount,
    buySizeSol: config.tradeLimits.maxSolPerTrade,
    db,
  });

  const rpc = getRpcClient(config.rpcUrl);

  // Route DexScreener through a shared rate limiter (so its token bucket — the
  // "requests left" the UI shows — actually depletes) and a thin counter.
  rateRegistry = createRateLimiterRegistry();
  const dexHttp = createFullHttpClient({
    rateLimiter: rateRegistry.forDomain(DEXSCREENER_HOST),
  });
  const countingDexHttp: HttpClient = {
    getJson<T>(url: string) {
      dexCallCount++;
      return dexHttp.getJson<T>(url);
    },
  };
  const enricher = createDexScreenerEnricher({ httpClient: countingDexHttp });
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
      // Run the same scored token through the paper strategy; push an update
      // only when it actually traded (most scores produce no trade).
      void paperSession
        ?.handleScore(event.snapshot, event.signals)
        .then((trades) => {
          if (trades.length > 0) emitPaperUpdate();
        })
        .catch((err: unknown) => {
          console.error(`[paper] ${event.snapshot.mint}: ${err instanceof Error ? err.message : String(err)}`);
        });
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

  // Tracked-wallet trades come from the chain, not PumpPortal (whose
  // account-trade feed is now paid). The watcher polls each watched wallet's
  // recent signatures via the RPC we already have. With zero wallets tracked it
  // makes no RPC calls, so it's safe to run from launch — the Dashboard hit feed
  // then works without the user touching the Live Feed tab.
  walletWatcher = createRpcWalletWatcher({
    deps: createRpcWalletWatcherDeps(rpc.connection),
    watchedWallets: [...trackedWallets.keys()],
    onTrade: (event) => {
      const wallet = trackedWallets.get(event.address);
      if (!wallet || !db) return;
      const hit = walletHitFromTrade(event, wallet);
      insertWalletHit(hit, db);
      mainWindow?.webContents.send(IPC.WALLET_HIT, hit);
    },
    onError: (err) => {
      console.error(`[wallet-watcher] ${err.message}`);
    },
  });
  walletWatcher.start();

  // Mark open paper positions to market on a timer so equity/unrealized P&L
  // stay live. Skipped when flat — nothing to mark, and it avoids growing the
  // persisted equity curve while idle.
  markTimer = setInterval(() => {
    if (!paperSession || paperSession.account().positions.length === 0) return;
    paperSession.mark();
    emitPaperUpdate();
  }, MARK_INTERVAL_MS);

  // The token feed does NOT auto-start: on free data tiers, idle streaming burns
  // quota for nothing. It stays disconnected until the user presses Start (Live
  // Feed tab).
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

  ipcMain.handle(IPC.API_STATUS, () => collectApiStatus());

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

  // ── Tracked "famous person" wallets ──
  ipcMain.handle(IPC.WALLET_LIST, () => {
    if (!db) return [];
    return listTrackedWallets(db);
  });

  ipcMain.handle(IPC.WALLET_ADD, (_event, input: AddWalletInput): AddWalletResult => {
    if (!db) return { ok: false, error: 'Database not ready' };
    const address = input.address.trim();
    const label = input.label.trim();
    if (!isValidSolanaAddress(address)) {
      return { ok: false, error: 'Not a valid Solana wallet address' };
    }
    if (!label) {
      return { ok: false, error: 'A label is required' };
    }
    const wallet: TrackedWallet = {
      address,
      label,
      category: input.category,
      twitter: input.twitter?.trim().replace(/^@/, '') || null,
      notes: input.notes?.trim() || null,
      // Preserve the original addedAt if this wallet already exists.
      addedAt: trackedWallets.get(address)?.addedAt ?? Date.now(),
    };
    upsertTrackedWallet(wallet, db);
    trackedWallets.set(address, wallet);
    walletWatcher?.watchWallets([address]);
    return { ok: true, wallet };
  });

  ipcMain.handle(IPC.WALLET_REMOVE, (_event, address: string) => {
    if (!db) return;
    removeTrackedWallet(address, db);
    trackedWallets.delete(address);
    walletWatcher?.unwatchWallets([address]);
  });

  ipcMain.handle(IPC.WALLET_HITS, (_event, limit: number = 100) => {
    if (!db) return [];
    return getRecentWalletHits(db, limit);
  });

  ipcMain.handle(IPC.WALLET_CURATED, () => POLITICIAN_WALLETS);

  // ── Paper-trading portfolio + execution mode ──
  ipcMain.handle(IPC.PAPER_SUMMARY, () =>
    paperSession ? summarizeSimAccount(paperSession.account()) : null,
  );

  ipcMain.handle(IPC.EXEC_MODE, (): ExecutionMode => executionMode);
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
    if (markTimer) clearInterval(markTimer);
    walletWatcher?.stop();
    feed?.stop().finally(() => app.quit());
  }
});
