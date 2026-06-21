import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { createPumpPortalFeed, seedFromPumpPortalEvent, type TokenFeedEvent, type WebSocketCtor } from '../src/core/ingestion/websocket';

// ---------------------------------------------------------------------------
// Mock WebSocket
// ---------------------------------------------------------------------------

class MockWebSocket extends EventEmitter {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState: number = MockWebSocket.CONNECTING;
  sentMessages: string[] = [];

  constructor(public url: string) {
    super();
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSING;
    // Simulate async close
    Promise.resolve().then(() => {
      this.readyState = MockWebSocket.CLOSED;
      this.emit('close');
    });
  }

  /** Test helper — simulate a successful connection. */
  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.emit('open');
  }

  /** Test helper — simulate receiving a JSON message. */
  simulateMessage(payload: unknown): void {
    this.emit('message', JSON.stringify(payload));
  }

  /** Test helper — simulate an error. */
  simulateError(err: Error): void {
    this.emit('error', err);
  }

  /** Test helper — simulate remote close without explicit stop(). */
  simulateClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.emit('close');
  }
}

let lastSocket: MockWebSocket;

function makeMockCtor(): WebSocketCtor {
  return class extends MockWebSocket {
    constructor(url: string) {
      super(url);
      lastSocket = this;
    }
  } as unknown as WebSocketCtor;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createPumpPortalFeed — lifecycle', () => {
  it('starts in disconnected state', () => {
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      WebSocketImpl: makeMockCtor(),
    });
    expect(feed.status()).toBe('disconnected');
  });

  it('transitions connecting → connected on open', () => {
    const statuses: string[] = [];
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      onStatusChange: (s) => statuses.push(s),
      WebSocketImpl: makeMockCtor(),
    });

    feed.start();
    expect(feed.status()).toBe('connecting');

    lastSocket.simulateOpen();
    expect(feed.status()).toBe('connected');
    expect(statuses).toEqual(['connecting', 'connected']);
  });

  it('sends subscribeNewToken on open', () => {
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateOpen();
    expect(lastSocket.sentMessages).toContain('{"method":"subscribeNewToken"}');
  });

  it('start() is idempotent when already connecting', () => {
    let constructCount = 0;
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      WebSocketImpl: class extends MockWebSocket {
        constructor(url: string) {
          super(url);
          constructCount++;
          lastSocket = this;
        }
      } as unknown as WebSocketCtor,
    });
    feed.start();
    feed.start(); // second call should no-op
    expect(constructCount).toBe(1);
  });
});

describe('createPumpPortalFeed — event handling', () => {
  it('calls onEvent for a valid new-token message', () => {
    const events: TokenFeedEvent[] = [];
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: (e) => events.push(e),
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateOpen();
    lastSocket.simulateMessage({ mint: 'abc123', name: 'TestToken', symbol: 'TT' });
    expect(events).toHaveLength(1);
    expect(events[0]!.mint).toBe('abc123');
    expect(events[0]!.raw.name).toBe('TestToken');
    expect(events[0]!.receivedAt).toBeTypeOf('number');
  });

  it('ignores messages without a mint field', () => {
    const events: TokenFeedEvent[] = [];
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: (e) => events.push(e),
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateOpen();
    lastSocket.simulateMessage({ txType: 'trade', amount: 5 });
    expect(events).toHaveLength(0);
  });

  it('ignores non-JSON messages gracefully', () => {
    const events: TokenFeedEvent[] = [];
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: (e) => events.push(e),
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateOpen();
    lastSocket['emit']('message', 'not valid json {{{{');
    expect(events).toHaveLength(0);
  });

  it('calls onError on socket error', () => {
    const errors: Error[] = [];
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      onError: (e) => errors.push(e),
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateError(new Error('connection reset'));
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toBe('connection reset');
  });
});

describe('createPumpPortalFeed — stop', () => {
  it('resolves after socket closes', async () => {
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      WebSocketImpl: makeMockCtor(),
    });
    feed.start();
    lastSocket.simulateOpen();

    vi.useRealTimers();
    const stopPromise = feed.stop();
    await stopPromise;
    expect(feed.status()).toBe('disconnected');
  });

  it('resolves immediately if not yet connected', async () => {
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      WebSocketImpl: makeMockCtor(),
    });
    // Never called start()
    vi.useRealTimers();
    await feed.stop();
    expect(feed.status()).toBe('disconnected');
  });
});

describe('createPumpPortalFeed — reconnect', () => {
  it('schedules a reconnect after an unexpected close', () => {
    let connectCount = 0;
    // Pin Math.random to 0 to eliminate jitter from the delay calculation.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      reconnectBaseMs: 100,
      WebSocketImpl: class extends MockWebSocket {
        constructor(url: string) {
          super(url);
          connectCount++;
          lastSocket = this;
        }
      } as unknown as WebSocketCtor,
    });

    feed.start();
    lastSocket.simulateOpen();
    lastSocket.simulateClose(); // unexpected drop — should schedule reconnect

    expect(connectCount).toBe(1);
    vi.advanceTimersByTime(150);
    expect(connectCount).toBe(2);
  });

  it('does NOT reconnect after stop()', async () => {
    let connectCount = 0;
    const feed = createPumpPortalFeed({
      feedUrl: 'wss://test',
      onEvent: () => {},
      reconnectBaseMs: 50,
      WebSocketImpl: class extends MockWebSocket {
        constructor(url: string) {
          super(url);
          connectCount++;
          lastSocket = this;
        }
      } as unknown as WebSocketCtor,
    });

    feed.start();
    lastSocket.simulateOpen();

    vi.useRealTimers();
    await feed.stop();

    vi.useFakeTimers();
    vi.advanceTimersByTime(5000);
    expect(connectCount).toBe(1); // no additional connections
  });
});

describe('seedFromPumpPortalEvent', () => {
  it('projects launch-time facts and derives price from virtual reserves', () => {
    const seed = seedFromPumpPortalEvent(
      {
        mint: 'Mint1',
        name: '  Doge Killer  ',
        symbol: ' DOGEK ',
        traderPublicKey: 'Creator11',
        marketCapSol: 38.5,
        vSolInBondingCurve: 30,
        vTokensInBondingCurve: 1_000_000,
      },
      12345,
    );

    expect(seed.name).toBe('Doge Killer'); // trimmed
    expect(seed.symbol).toBe('DOGEK');
    expect(seed.deployerWallet).toBe('Creator11');
    expect(seed.marketCapSol).toBe(38.5);
    expect(seed.liquiditySol).toBe(30);
    expect(seed.priceSol).toBeCloseTo(30 / 1_000_000);
    expect(seed.createdAt).toBe(12345);
  });

  it('degrades to nulls when fields are missing', () => {
    const seed = seedFromPumpPortalEvent({ mint: 'Mint2' }, 7);
    expect(seed.name).toBeNull();
    expect(seed.symbol).toBeNull();
    expect(seed.deployerWallet).toBeNull();
    expect(seed.marketCapSol).toBeNull();
    expect(seed.liquiditySol).toBeNull();
    expect(seed.priceSol).toBeNull();
    expect(seed.createdAt).toBe(7);
  });
});
