import WebSocket, { type RawData } from 'ws';

export const COINBASE_MARKET_DATA_WS = 'wss://advanced-trade-ws.coinbase.com';

const MAX_PRODUCTS = 50;
const MAX_LEVELS_PER_SIDE = 5_000;
const MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const HEARTBEAT_STALE_MS = 5_000;
const BOOK_STALE_MS = 15_000;

type BookSide = 'bid' | 'offer';

interface ProductBook {
  bids: Map<number, number>;
  offers: Map<number, number>;
  synchronized: boolean;
  sequence: number | null;
  observedAt: number | null;
  degradedReason: string | null;
}

export interface CoinbaseMarketQualitySnapshot {
  productId: string;
  asOf: number;
  feedAgeMs: number | null;
  stale: boolean;
  synchronized: boolean;
  sequenceHealthy: boolean;
  heartbeatHealthy: boolean;
  bestBid: number | null;
  bestAsk: number | null;
  spreadBps: number | null;
  depthUsd: number | null;
  liquidityScore: number;
  degradedReasons: string[];
}

export interface CoinbaseFeedApplyResult {
  accepted: boolean;
  sequenceGap: boolean;
  affectedProducts: string[];
}

function finitePositive(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function normalizeSide(value: unknown): BookSide | null {
  if (value === 'bid') return 'bid';
  if (value === 'offer' || value === 'ask') return 'offer';
  return null;
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value !== 'string') return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function emptyBook(): ProductBook {
  return {
    bids: new Map(),
    offers: new Map(),
    synchronized: false,
    sequence: null,
    observedAt: null,
    degradedReason: 'awaiting level2 snapshot',
  };
}

function pruneLevels(levels: Map<number, number>, descending: boolean): void {
  if (levels.size <= MAX_LEVELS_PER_SIDE) return;
  const keep = [...levels.keys()]
    .sort((a, b) => (descending ? b - a : a - b))
    .slice(0, MAX_LEVELS_PER_SIDE);
  const retained = new Set(keep);
  for (const price of levels.keys()) {
    if (!retained.has(price)) levels.delete(price);
  }
}

/**
 * Stateful, credential-free Advanced Trade level2 reducer. A sequence gap
 * invalidates the affected product until Coinbase provides a fresh snapshot.
 */
export class CoinbaseLevel2Book {
  private readonly books = new Map<string, ProductBook>();
  private lastHeartbeatAt: number | null = null;
  private lastHeartbeatCounter: number | null = null;
  private heartbeatSequenceHealthy = true;

  reset(products: string[] = []): void {
    this.books.clear();
    for (const productId of products) this.books.set(productId, emptyBook());
    this.lastHeartbeatAt = null;
    this.lastHeartbeatCounter = null;
    this.heartbeatSequenceHealthy = true;
  }

  private book(productId: string): ProductBook {
    const existing = this.books.get(productId);
    if (existing) return existing;
    const created = emptyBook();
    this.books.set(productId, created);
    return created;
  }

  apply(raw: unknown, receivedAt = Date.now()): CoinbaseFeedApplyResult {
    if (!raw || typeof raw !== 'object') {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    const message = raw as Record<string, unknown>;
    if (message.channel === 'heartbeats') {
      return this.applyHeartbeat(message, receivedAt);
    }
    if (message.channel !== 'l2_data' && message.channel !== 'level2') {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    const sequence = nonNegativeInteger(message.sequence_num);
    if (sequence === null || !Array.isArray(message.events)) {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    const observedAt = parseTimestamp(message.timestamp, receivedAt);
    let accepted = false;
    let sequenceGap = false;
    const affected = new Set<string>();
    for (const rawEvent of message.events) {
      if (!rawEvent || typeof rawEvent !== 'object') continue;
      const event = rawEvent as Record<string, unknown>;
      if (typeof event.product_id !== 'string' || !Array.isArray(event.updates)) continue;
      const productId = event.product_id.trim().toUpperCase();
      if (!productId) continue;
      const book = this.book(productId);
      const eventType = event.type;
      if (eventType === 'snapshot') {
        book.bids.clear();
        book.offers.clear();
        book.synchronized = true;
        book.sequence = sequence;
        book.degradedReason = null;
      } else if (eventType === 'update') {
        if (!book.synchronized || book.sequence === null) {
          book.degradedReason = 'update received before level2 snapshot';
          continue;
        }
        if (sequence <= book.sequence) continue;
        if (sequence !== book.sequence + 1) {
          book.bids.clear();
          book.offers.clear();
          book.synchronized = false;
          book.sequence = sequence;
          book.observedAt = observedAt;
          book.degradedReason = `level2 sequence gap after ${book.sequence - 1}`;
          sequenceGap = true;
          affected.add(productId);
          continue;
        }
        book.sequence = sequence;
      } else {
        continue;
      }
      for (const rawUpdate of event.updates) {
        if (!rawUpdate || typeof rawUpdate !== 'object') continue;
        const update = rawUpdate as Record<string, unknown>;
        const side = normalizeSide(update.side);
        const price = finitePositive(update.price_level);
        const quantity =
          update.new_quantity === '0' || update.new_quantity === 0
            ? 0
            : finitePositive(update.new_quantity);
        if (!side || price === null || quantity === null) continue;
        const levels = side === 'bid' ? book.bids : book.offers;
        if (quantity === 0) levels.delete(price);
        else levels.set(price, quantity);
      }
      pruneLevels(book.bids, true);
      pruneLevels(book.offers, false);
      book.observedAt = observedAt;
      accepted = true;
      affected.add(productId);
    }
    return { accepted, sequenceGap, affectedProducts: [...affected] };
  }

  private applyHeartbeat(
    message: Record<string, unknown>,
    receivedAt: number,
  ): CoinbaseFeedApplyResult {
    if (!Array.isArray(message.events)) {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    const first = message.events[0];
    if (!first || typeof first !== 'object') {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    const rawCounter = (first as Record<string, unknown>).heartbeat_counter;
    const counter =
      typeof rawCounter === 'string' && /^\d+$/.test(rawCounter)
        ? Number(rawCounter)
        : nonNegativeInteger(rawCounter);
    if (counter === null || !Number.isSafeInteger(counter)) {
      return { accepted: false, sequenceGap: false, affectedProducts: [] };
    }
    if (
      this.lastHeartbeatCounter !== null &&
      counter > this.lastHeartbeatCounter + 1
    ) {
      this.heartbeatSequenceHealthy = false;
    } else if (this.lastHeartbeatCounter === null || counter > this.lastHeartbeatCounter) {
      this.heartbeatSequenceHealthy = true;
    }
    if (this.lastHeartbeatCounter === null || counter >= this.lastHeartbeatCounter) {
      this.lastHeartbeatCounter = counter;
      this.lastHeartbeatAt = parseTimestamp(message.timestamp, receivedAt);
    }
    return { accepted: true, sequenceGap: false, affectedProducts: [] };
  }

  snapshot(productId: string, now = Date.now()): CoinbaseMarketQualitySnapshot {
    const normalized = productId.trim().toUpperCase();
    const book = this.books.get(normalized);
    const heartbeatAge =
      this.lastHeartbeatAt === null ? null : Math.max(0, now - this.lastHeartbeatAt);
    const heartbeatHealthy =
      heartbeatAge !== null &&
      heartbeatAge <= HEARTBEAT_STALE_MS &&
      this.heartbeatSequenceHealthy;
    const feedAgeMs =
      book?.observedAt === null || book?.observedAt === undefined
        ? null
        : Math.max(0, now - book.observedAt);
    const bids = book ? [...book.bids.entries()].sort((a, b) => b[0] - a[0]) : [];
    const offers = book ? [...book.offers.entries()].sort((a, b) => a[0] - b[0]) : [];
    const bestBid = bids[0]?.[0] ?? null;
    const bestAsk = offers[0]?.[0] ?? null;
    const mid =
      bestBid !== null && bestAsk !== null && bestAsk >= bestBid
        ? (bestBid + bestAsk) / 2
        : null;
    const spreadBps =
      mid !== null && mid > 0 && bestBid !== null && bestAsk !== null
        ? ((bestAsk - bestBid) / mid) * 10_000
        : null;
    const depthUsd =
      mid === null
        ? null
        : bids
            .filter(([price]) => price >= mid * 0.995)
            .reduce((sum, [price, quantity]) => sum + price * quantity, 0) +
          offers
            .filter(([price]) => price <= mid * 1.005)
            .reduce((sum, [price, quantity]) => sum + price * quantity, 0);
    const synchronized = book?.synchronized === true;
    const stale = feedAgeMs === null || feedAgeMs > BOOK_STALE_MS;
    const degradedReasons: string[] = [];
    if (!synchronized) degradedReasons.push(book?.degradedReason ?? 'awaiting level2 snapshot');
    if (!heartbeatHealthy) degradedReasons.push('heartbeat is stale or has a sequence gap');
    if (stale) degradedReasons.push('level2 observation is stale');
    if (spreadBps === null) degradedReasons.push('two-sided order book unavailable');
    const liquidityScore =
      spreadBps === null || depthUsd === null
        ? 0
        : Math.max(0, Math.min(1, 1 - spreadBps / 125)) *
          Math.max(0, Math.min(1, depthUsd / 25_000));
    return {
      productId: normalized,
      asOf: now,
      feedAgeMs,
      stale,
      synchronized,
      sequenceHealthy: synchronized && !book?.degradedReason,
      heartbeatHealthy,
      bestBid,
      bestAsk,
      spreadBps,
      depthUsd,
      liquidityScore,
      degradedReasons,
    };
  }
}

export interface CoinbasePublicMarketQualityOptions {
  endpoint?: string;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  createSocket?: (url: string, options: WebSocket.ClientOptions) => WebSocket;
}

/**
 * Bounded public-only feed. It deliberately has no credential or JWT input and
 * never connects to Coinbase's authenticated user endpoint.
 */
export class CoinbasePublicMarketQualityService {
  private readonly book = new CoinbaseLevel2Book();
  private readonly endpoint: string;
  private readonly reconnectBaseMs: number;
  private readonly reconnectMaxMs: number;
  private readonly createSocket: (
    url: string,
    options: WebSocket.ClientOptions,
  ) => WebSocket;
  private products: string[] = [];
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private stopped = true;

  constructor(options: CoinbasePublicMarketQualityOptions = {}) {
    this.endpoint = options.endpoint ?? COINBASE_MARKET_DATA_WS;
    this.reconnectBaseMs = options.reconnectBaseMs ?? 1_000;
    this.reconnectMaxMs = options.reconnectMaxMs ?? 30_000;
    this.createSocket =
      options.createSocket ??
      ((url, socketOptions) => new WebSocket(url, socketOptions));
  }

  setProducts(productIds: string[]): void {
    const next = [
      ...new Set(
        productIds
          .map((id) => id.trim().toUpperCase())
          .filter((id) => /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(id)),
      ),
    ]
      .sort()
      .slice(0, MAX_PRODUCTS);
    if (next.join('\u001f') === this.products.join('\u001f')) return;
    this.products = next;
    this.book.reset(next);
    if (next.length === 0) this.stop();
    else {
      this.stopped = false;
      this.reconnectNow();
    }
  }

  start(): void {
    if (this.products.length === 0) return;
    this.stopped = false;
    if (!this.socket) this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.reconnectTimer = null;
    this.healthTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }

  snapshot(productId: string, now = Date.now()): CoinbaseMarketQualitySnapshot {
    return this.book.snapshot(productId, now);
  }

  private connect(): void {
    if (this.stopped || this.products.length === 0 || this.socket) return;
    const socket = this.createSocket(this.endpoint, {
      maxPayload: MAX_MESSAGE_BYTES,
      handshakeTimeout: 10_000,
    });
    this.socket = socket;
    socket.on('open', () => {
      this.reconnectAttempt = 0;
      socket.send(
        JSON.stringify({
          type: 'subscribe',
          product_ids: this.products,
          channel: 'level2',
        }),
      );
      socket.send(JSON.stringify({ type: 'subscribe', channel: 'heartbeats' }));
      if (this.healthTimer) clearInterval(this.healthTimer);
      this.healthTimer = setInterval(() => {
        const unhealthy = this.products.some((product) => {
          const snapshot = this.book.snapshot(product);
          return !snapshot.heartbeatHealthy;
        });
        if (unhealthy && socket.readyState === WebSocket.OPEN) socket.terminate();
      }, HEARTBEAT_STALE_MS);
    });
    socket.on('message', (data: RawData) => {
      const text = Array.isArray(data) ? Buffer.concat(data).toString() : data.toString();
      if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) {
        socket.terminate();
        return;
      }
      try {
        const applied = this.book.apply(JSON.parse(text), Date.now());
        if (applied.sequenceGap) socket.terminate();
      } catch {
        // Unknown or malformed public messages are ignored; the heartbeat
        // watchdog will reconnect if the stream stops being trustworthy.
      }
    });
    socket.on('error', () => {
      // Close drives the bounded reconnect path; no payload is logged.
    });
    socket.on('close', () => {
      if (this.socket === socket) this.socket = null;
      if (this.healthTimer) clearInterval(this.healthTimer);
      this.healthTimer = null;
      if (!this.stopped) this.scheduleReconnect();
    });
  }

  private reconnectNow(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.terminate();
    this.connect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.stopped) return;
    const exponent = Math.min(10, this.reconnectAttempt++);
    const delay = Math.min(
      this.reconnectMaxMs,
      this.reconnectBaseMs * 2 ** exponent,
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
