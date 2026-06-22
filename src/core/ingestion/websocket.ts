import WebSocket from 'ws';
import type { TokenSeed } from './token-fetcher';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Connection lifecycle state of a {@link TokenFeed}. */
export type FeedStatus = 'disconnected' | 'connecting' | 'connected' | 'stopping';

/**
 * Raw new-token event from PumpPortal's `subscribeNewToken` feed.
 * All fields are typed defensively as optional — the upstream API can omit
 * or rename fields without warning (CLAUDE.md §8).
 */
export interface PumpPortalNewTokenEvent {
  txType?: string;
  mint?: string;
  name?: string;
  symbol?: string;
  uri?: string;
  traderPublicKey?: string;
  initialBuy?: number;
  solAmount?: number;
  tokenAmount?: number;
  bondingCurveKey?: string;
  vTokensInBondingCurve?: number;
  vSolInBondingCurve?: number;
  marketCapSol?: number;
  signature?: string;
}

/** A new-token event received from the live feed, ready for the pipeline. */
export interface TokenFeedEvent {
  /** SPL mint address extracted from the raw event. */
  mint: string;
  /** Full raw payload for downstream normalization. */
  raw: PumpPortalNewTokenEvent;
  /** Unix milliseconds when this process received the event. */
  receivedAt: number;
}

/**
 * The public interface every feed adapter must implement.
 *
 * Scope note: this feed only carries PumpPortal's free `subscribeNewToken`
 * stream. Tracked-wallet trades are NOT sourced here — PumpPortal's
 * `subscribeAccountTrade` now requires a funded paid key (CLAUDE.md §1A), so
 * that lives in the on-chain {@link createRpcWalletWatcher} instead.
 */
export interface TokenFeed {
  /** Open the connection and begin emitting events. Idempotent if already connected. */
  start(): void;
  /** Close gracefully; resolves when the socket is fully closed. */
  stop(): Promise<void>;
  /** Current lifecycle state. */
  status(): FeedStatus;
}

// ---------------------------------------------------------------------------
// PumpPortal adapter options
// ---------------------------------------------------------------------------

/** Injectable WebSocket constructor — lets tests substitute a mock. */
export type WebSocketCtor = new (url: string) => WebSocket;

export interface PumpPortalFeedOptions {
  /** WebSocket URL, defaults to `wss://pumpportal.fun/api/data`. */
  feedUrl: string;
  /** Called for every validated new-token event. */
  onEvent: (event: TokenFeedEvent) => void;
  /** Called when the feed encounters a non-fatal error. */
  onError?: (err: Error) => void;
  /** Called whenever the feed changes lifecycle state. */
  onStatusChange?: (status: FeedStatus) => void;
  /** Override the WebSocket constructor (tests only). */
  WebSocketImpl?: WebSocketCtor;
  /** Base reconnect delay in ms (default 1000). */
  reconnectBaseMs?: number;
  /** Maximum reconnect delay cap in ms (default 30000). */
  reconnectCapMs?: number;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

const SUBSCRIBE_MSG = JSON.stringify({ method: 'subscribeNewToken' });

export function createPumpPortalFeed(options: PumpPortalFeedOptions): TokenFeed {
  const {
    feedUrl,
    onEvent,
    onError,
    onStatusChange,
    WebSocketImpl = WebSocket as unknown as WebSocketCtor,
    reconnectBaseMs = 1000,
    reconnectCapMs = 30_000,
  } = options;

  let ws: WebSocket | null = null;
  let _status: FeedStatus = 'disconnected';
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopping = false;

  function setStatus(next: FeedStatus): void {
    if (_status === next) return;
    _status = next;
    onStatusChange?.(next);
  }

  function connect(): void {
    if (stopping) return;
    setStatus('connecting');

    const socket = new WebSocketImpl(feedUrl);
    ws = socket;

    socket.on('open', () => {
      if (stopping) { socket.close(); return; }
      reconnectAttempt = 0;
      setStatus('connected');
      socket.send(SUBSCRIBE_MSG);
    });

    socket.on('message', (data: WebSocket.Data) => {
      if (stopping) return;
      let payload: unknown;
      try {
        payload = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (typeof payload !== 'object' || payload === null) return;

      // New-token events (subscribeNewToken).
      if (!isNewTokenEvent(payload)) return;
      const mint = payload.mint;
      if (!mint) return;
      onEvent({ mint, raw: payload, receivedAt: Date.now() });
    });

    socket.on('error', (err: Error) => {
      onError?.(err);
    });

    socket.on('close', () => {
      ws = null;
      if (stopping) {
        setStatus('disconnected');
        return;
      }
      setStatus('disconnected');
      scheduleReconnect();
    });
  }

  function scheduleReconnect(): void {
    if (stopping) return;
    const jitter = Math.random() * 500;
    const delay = Math.min(reconnectBaseMs * 2 ** reconnectAttempt, reconnectCapMs) + jitter;
    reconnectAttempt++;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function start(): void {
    if (_status !== 'disconnected') return;
    stopping = false;
    connect();
  }

  function stop(): Promise<void> {
    stopping = true;
    setStatus('stopping');

    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    return new Promise<void>((resolve) => {
      if (ws === null) {
        setStatus('disconnected');
        resolve();
        return;
      }
      const socket = ws;
      socket.once('close', () => {
        setStatus('disconnected');
        resolve();
      });
      // Already closing → just wait; otherwise initiate.
      if (socket.readyState !== WebSocket.CLOSING && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }
    });
  }

  return {
    start,
    stop,
    status: () => _status,
  };
}

// ---------------------------------------------------------------------------
// Seed mapping
// ---------------------------------------------------------------------------

/**
 * Project a raw PumpPortal new-token payload into a generic {@link TokenSeed}.
 *
 * PumpPortal's `subscribeNewToken` event carries the launch-time facts a brand
 * new mint has before any DEX indexes it: name/symbol, the creator wallet
 * (`traderPublicKey`), market cap, and the bonding-curve reserves. Without this,
 * `fetchTokenSnapshot` would fall back to DexScreener — which has no pair for a
 * just-launched token — and render "Unknown token" with null market data.
 *
 * - `priceSol` is derived from the virtual reserves (`vSol / vTokens`).
 * - `liquiditySol` uses the virtual SOL reserve, matching the constant-product
 *   `x` the fill model expects (`marketStateFromSnapshot`).
 * - `createdAt` defaults to when we received the event (launch ≈ now).
 */
export function seedFromPumpPortalEvent(
  raw: PumpPortalNewTokenEvent,
  receivedAt: number,
): TokenSeed {
  const vSol = typeof raw.vSolInBondingCurve === 'number' ? raw.vSolInBondingCurve : null;
  const vTokens = typeof raw.vTokensInBondingCurve === 'number' ? raw.vTokensInBondingCurve : null;
  const priceSol = vSol !== null && vTokens !== null && vTokens > 0 ? vSol / vTokens : null;

  return {
    name: raw.name?.trim() || null,
    symbol: raw.symbol?.trim() || null,
    priceSol,
    marketCapSol: typeof raw.marketCapSol === 'number' ? raw.marketCapSol : null,
    liquiditySol: vSol,
    deployerWallet: raw.traderPublicKey ?? null,
    createdAt: receivedAt,
  };
}

// ---------------------------------------------------------------------------
// Guard
// ---------------------------------------------------------------------------

function isNewTokenEvent(v: unknown): v is PumpPortalNewTokenEvent {
  return typeof v === 'object' && v !== null && 'mint' in v;
}
