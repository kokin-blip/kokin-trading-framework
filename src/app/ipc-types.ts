import type { TokenSnapshot, RiskReport } from '../core/types';
import type { Signal } from '../core/types/signal';
import type { DeployerProfile } from '../core/types/deployer';
import type { TrackedWallet, WalletHit, WalletCategory } from '../core/types/wallet';
import type { FeedStatus } from '../core/ingestion/websocket';
import type { TokenHistoryPoint } from '../core/storage';

export type { FeedStatus, TokenHistoryPoint, Signal, TrackedWallet, WalletHit, WalletCategory };

// ---------------------------------------------------------------------------
// IPC channel constants — shared between main, preload, and renderer
// ---------------------------------------------------------------------------

export const IPC = {
  ANALYZE: 'pumpdeck:analyze',
  FEED_START: 'pumpdeck:feed:start',
  FEED_STOP: 'pumpdeck:feed:stop',
  FEED_RECENT: 'pumpdeck:feed:recent',
  FEED_EVENT: 'pumpdeck:feed:event',
  FEED_STATUS: 'pumpdeck:feed:status',
  FEED_STATUS_GET: 'pumpdeck:feed:status:get',
  TOKEN_HISTORY: 'pumpdeck:token:history',
  TOKEN_SIGNALS: 'pumpdeck:token:signals',
  API_STATUS: 'pumpdeck:api:status',
  WALLET_LIST: 'pumpdeck:wallet:list',
  WALLET_ADD: 'pumpdeck:wallet:add',
  WALLET_REMOVE: 'pumpdeck:wallet:remove',
  WALLET_HITS: 'pumpdeck:wallet:hits',
  WALLET_HIT: 'pumpdeck:wallet:hit',
} as const;

// ---------------------------------------------------------------------------
// Payload types
// ---------------------------------------------------------------------------

export interface AnalyzeResult {
  snapshot: TokenSnapshot;
  report: RiskReport;
  signals: Signal[];
  warnings: string[];
}

/**
 * One external API's usage budget, rendered as a progress bar in the Network
 * usage tracker. "Remaining tokens" = how many more requests we can make before
 * the provider's rate window resets.
 */
export interface ApiBudget {
  /** Stable id, e.g. `'dexscreener'`. */
  id: string;
  /** Display name. */
  label: string;
  /** One-line description of what we call this API for. */
  note: string;
  /** Requests/tokens remaining in the current window right now. */
  remaining: number;
  /** Window capacity (the bar's maximum). `null` ⇒ unmetered: render as a plain counter. */
  capacity: number | null;
  /** Human label for the refill window, e.g. `"5 min"`, `"1 min"`, or `"session"`. */
  window: string;
  /** Cumulative calls/fetches this session. */
  sessionCount: number;
  /** Whether the app has exercised this API at least once this session. */
  active: boolean;
}

export interface ApiStatus {
  /** Per-API budgets, ordered for display. */
  budgets: ApiBudget[];
  /** Unix ms when this snapshot was sampled. */
  sampledAt: number;
}

export interface AppPipelineEvent {
  snapshot: TokenSnapshot;
  report: RiskReport;
  deployer: DeployerProfile;
  signals: Signal[];
  processingMs: number;
}

/** Fields the user supplies when adding a tracked wallet (rest is derived). */
export interface AddWalletInput {
  address: string;
  label: string;
  category: WalletCategory;
  twitter?: string | null;
  notes?: string | null;
}

/** Result of an add-wallet attempt — surfaces validation failures to the UI. */
export interface AddWalletResult {
  ok: boolean;
  /** The stored wallet on success. */
  wallet?: TrackedWallet;
  /** Why the add failed (e.g. malformed address), when `ok` is false. */
  error?: string;
}

/** Typed API exposed on `window.pumpdeck` via the preload contextBridge. */
export interface PumpDeckAPI {
  analyze(mint: string): Promise<AnalyzeResult>;
  startFeed(): Promise<void>;
  stopFeed(): Promise<void>;
  /** Current feed lifecycle state — used to seed the UI on mount. */
  getFeedStatus(): Promise<FeedStatus>;
  getRecentEvents(limit?: number): Promise<AppPipelineEvent[]>;
  getTokenHistory(mint: string): Promise<TokenHistoryPoint[]>;
  getSignalsForMint(mint: string): Promise<Signal[]>;
  getApiStatus(): Promise<ApiStatus>;
  onFeedEvent(cb: (event: AppPipelineEvent) => void): () => void;
  onFeedStatus(cb: (status: FeedStatus) => void): () => void;
  // Tracked "famous person" wallets
  listTrackedWallets(): Promise<TrackedWallet[]>;
  addTrackedWallet(input: AddWalletInput): Promise<AddWalletResult>;
  removeTrackedWallet(address: string): Promise<void>;
  getWalletHits(limit?: number): Promise<WalletHit[]>;
  onWalletHit(cb: (hit: WalletHit) => void): () => void;
}

// Augment the global Window type so the renderer gets full type safety.
declare global {
  interface Window {
    pumpdeck: PumpDeckAPI;
  }
}
