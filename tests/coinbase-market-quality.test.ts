import { describe, expect, it } from 'vitest';
import { CoinbaseLevel2Book } from '../src/core/market';

const AT = Date.parse('2026-01-01T00:00:00.000Z');

function level2(
  sequence: number,
  type: 'snapshot' | 'update',
  updates: Array<{
    side: 'bid' | 'offer';
    price_level: string;
    new_quantity: string;
  }>,
) {
  return {
    channel: 'l2_data',
    timestamp: new Date(AT + sequence * 100).toISOString(),
    sequence_num: sequence,
    events: [{ type, product_id: 'BTC-USD', updates }],
  };
}

function heartbeat(counter: number) {
  return {
    channel: 'heartbeats',
    timestamp: new Date(AT).toISOString(),
    sequence_num: counter,
    events: [{ heartbeat_counter: String(counter) }],
  };
}

describe('Coinbase public market quality', () => {
  it('reconstructs snapshots, absolute updates, spread, and depth', () => {
    const book = new CoinbaseLevel2Book();
    book.apply(heartbeat(10), AT);
    book.apply(
      level2(20, 'snapshot', [
        { side: 'bid', price_level: '99.6', new_quantity: '2' },
        { side: 'bid', price_level: '98', new_quantity: '3' },
        { side: 'offer', price_level: '100.4', new_quantity: '4' },
        { side: 'offer', price_level: '102', new_quantity: '5' },
      ]),
      AT,
    );
    const first = book.snapshot('BTC-USD', AT + 100);
    expect(first.synchronized).toBe(true);
    expect(first.bestBid).toBe(99.6);
    expect(first.bestAsk).toBe(100.4);
    expect(first.spreadBps).toBeCloseTo(80);
    expect(first.depthUsd).toBe(99.6 * 2 + 100.4 * 4);

    book.apply(
      level2(21, 'update', [
        { side: 'bid', price_level: '99.6', new_quantity: '0' },
        { side: 'bid', price_level: '100', new_quantity: '1.5' },
        { side: 'offer', price_level: '100.4', new_quantity: '0' },
        { side: 'offer', price_level: '101', new_quantity: '7' },
      ]),
      AT + 100,
    );
    const next = book.snapshot('BTC-USD', AT + 200);
    expect(next.bestBid).toBe(100);
    expect(next.bestAsk).toBe(101);
    expect(next.depthUsd).toBeCloseTo(100 * 1.5 + 101 * 7);
  });

  it('ignores duplicate/out-of-order updates', () => {
    const book = new CoinbaseLevel2Book();
    book.apply(heartbeat(1), AT);
    book.apply(
      level2(2, 'snapshot', [
        { side: 'bid', price_level: '99', new_quantity: '1' },
        { side: 'offer', price_level: '101', new_quantity: '1' },
      ]),
      AT,
    );
    const result = book.apply(
      level2(2, 'update', [
        { side: 'bid', price_level: '100', new_quantity: '1' },
      ]),
      AT,
    );
    expect(result.accepted).toBe(false);
    expect(book.snapshot('BTC-USD', AT + 100).bestBid).toBe(99);
  });

  it('invalidates the book on a sequence gap until a new snapshot', () => {
    const book = new CoinbaseLevel2Book();
    book.apply(heartbeat(1), AT);
    book.apply(
      level2(5, 'snapshot', [
        { side: 'bid', price_level: '99', new_quantity: '1' },
        { side: 'offer', price_level: '101', new_quantity: '1' },
      ]),
      AT,
    );
    const gap = book.apply(
      level2(7, 'update', [
        { side: 'bid', price_level: '100', new_quantity: '1' },
      ]),
      AT,
    );
    expect(gap.sequenceGap).toBe(true);
    const degraded = book.snapshot('BTC-USD', AT + 100);
    expect(degraded.synchronized).toBe(false);
    expect(degraded.bestBid).toBeNull();
    expect(degraded.degradedReasons.join(' ')).toContain('sequence gap');

    book.apply(
      level2(8, 'snapshot', [
        { side: 'bid', price_level: '100', new_quantity: '1' },
        { side: 'offer', price_level: '102', new_quantity: '1' },
      ]),
      AT,
    );
    expect(book.snapshot('BTC-USD', AT + 100).synchronized).toBe(true);
  });

  it('marks stale or skipped heartbeats unhealthy', () => {
    const book = new CoinbaseLevel2Book();
    book.apply(heartbeat(1), AT);
    book.apply(heartbeat(3), AT + 1_000);
    expect(book.snapshot('BTC-USD', AT + 1_100).heartbeatHealthy).toBe(false);

    book.reset(['BTC-USD']);
    book.apply(heartbeat(4), AT);
    expect(book.snapshot('BTC-USD', AT + 6_000).heartbeatHealthy).toBe(false);
  });
});
