import type { TokenSnapshot, RiskReport } from '../core/types';
import type { Signal } from '../core/types/signal';
import type { DeployerProfile } from '../core/types/deployer';
import type { FeedStatus } from '../core/ingestion/websocket';
import type { TokenHistoryPoint } from '../core/storage';
import type { LunarCrushUsage } from '../core/sentiment';

export type { FeedStatus, TokenHistoryPoint, Signal, LunarCrushUsage };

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

export interface ApiStatus {
  /** Total RPC method calls since the main process started. */
  rpcCallCount: number;
  /** LunarCrush rate-limit and usage data. */
  lunarCrush: LunarCrushUsage;
}

export interface AppPipelineEvent {
  snapshot: TokenSnapshot;
  report: RiskReport;
  deployer: DeployerProfile;
  signals: Signal[];
  processingMs: number;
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
}

// Augment the global Window type so the renderer gets full type safety.
declare global {
  interface Window {
    pumpdeck: PumpDeckAPI;
  }
}
