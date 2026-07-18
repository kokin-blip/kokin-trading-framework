import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { createHttpClient, createFullHttpClient } from '../src/core/http';

function makeResponse(
  ok: boolean,
  status: number,
  body: unknown = {},
  retryAfter?: string,
) {
  return {
    ok,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('HttpClient', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns ok:true on a 200 response', async () => {
    const client = createHttpClient({
      fetch: vi.fn(async () => makeResponse(true, 200, { value: 1 })),
      maxRetries: 0,
    });
    const result = await client.getJson<{ value: number }>('https://example.com');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toEqual({ value: 1 });
  });

  it('postJson sends a POST with a JSON body and returns the parsed result', async () => {
    let captured: RequestInit | undefined;
    const client = createHttpClient({
      fetch: async (_url, init) => {
        captured = init;
        return makeResponse(true, 200, { result: '0x10' });
      },
      maxRetries: 0,
    });
    const result = await client.postJson!<{ result: string }>('https://rpc.example', {
      method: 'eth_getBalance',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.result).toBe('0x10');
    expect(captured?.method).toBe('POST');
    expect(JSON.parse(captured?.body as string)).toEqual({ method: 'eth_getBalance' });
  });

  it('postJson preserves caller-supplied headers', async () => {
    let captured: RequestInit | undefined;
    const client = createHttpClient({
      fetch: async (_url, init) => {
        captured = init;
        return makeResponse(true, 200, { ok: true });
      },
      maxRetries: 0,
    });
    await client.postJson!('https://api.example', { ok: true }, { headers: { 'x-test': 'yes' } });
    expect((captured?.headers as Record<string, string>)['x-test']).toBe('yes');
    expect((captured?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('postJson degrades to ok:false on a network error', async () => {
    const client = createHttpClient({
      fetch: async () => {
        throw new Error('boom');
      },
      maxRetries: 0,
    });
    const result = await client.postJson!('https://rpc.example', {});
    expect(result.ok).toBe(false);
  });

  it('retries on 500 up to maxRetries times then returns ok:false', async () => {
    const fetchFn = vi.fn(async () => makeResponse(false, 500));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 2, baseDelayMs: 1 });

    const promise = client.getJson('https://example.com');
    // Advance timers to drain backoff sleeps
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('http');
      expect(fetchFn).toHaveBeenCalledTimes(3); // 1 original + 2 retries
    }
  });

  it('succeeds after initial 500 then 200', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(makeResponse(false, 500))
      .mockResolvedValueOnce(makeResponse(true, 200, { ok: true }));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 2, baseDelayMs: 1 });

    const promise = client.getJson('https://example.com');
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 404', async () => {
    const fetchFn = vi.fn(async () => makeResponse(false, 404));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 3, baseDelayMs: 1 });

    const result = await client.getJson('https://example.com');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('http');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('preserves a remote trace ID on HTTP failures', async () => {
    const client = createHttpClient({
      fetch: vi.fn(async () => ({
        ...makeResponse(false, 401),
        headers: { get: (name: string) => (name.toLowerCase() === 'trace-id' ? 'safe-trace' : null) },
      })),
      maxRetries: 0,
    });
    const result = await client.getJson('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.traceId).toBe('safe-trace');
  });

  it('respects Retry-After header on 429', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(makeResponse(false, 429, {}, '2'))
      .mockResolvedValueOnce(makeResponse(true, 200, { ok: true }));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 2, baseDelayMs: 1 });

    const promise = client.getJson('https://example.com');
    // Advance past the 2-second Retry-After wait
    await vi.advanceTimersByTimeAsync(3000);
    const result = await promise;

    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('respects Retry-After header on 5xx', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(makeResponse(false, 503, {}, '5'))
      .mockResolvedValueOnce(makeResponse(true, 200, { ok: true }));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 2, baseDelayMs: 1 });

    const promise = client.getJson('https://example.com');
    // Exponential backoff would be ~1ms; if the 5s Retry-After is honored, the
    // retry has NOT fired yet after 100ms.
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // Advance past the 5-second Retry-After → the retry fires and succeeds.
    await vi.advanceTimersByTimeAsync(5000);
    const result = await promise;
    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('caps an oversized Retry-After to a bounded wait', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(makeResponse(false, 503, {}, '3600')) // server asks for 1 hour
      .mockResolvedValueOnce(makeResponse(true, 200, { ok: true }));
    const client = createHttpClient({ fetch: fetchFn, maxRetries: 2, baseDelayMs: 1 });

    const promise = client.getJson('https://example.com');
    await vi.advanceTimersByTimeAsync(59_000); // still within the 60s cap → not yet
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000); // past the cap, far short of the hour asked
    const result = await promise;
    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('times out and returns ok:false reason:timeout', async () => {
    // Mock fetch that rejects with an AbortError when the signal fires.
    const fetchFn = vi.fn((_url: string, init?: RequestInit): Promise<ReturnType<typeof makeResponse>> => {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    const client = createHttpClient({ fetch: fetchFn, timeoutMs: 100, maxRetries: 0 });

    const promise = client.getJson('https://example.com');
    await vi.advanceTimersByTimeAsync(200);
    const result = await promise;

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('timeout');
  });

  it('returns ok:false reason:network on fetch throw', async () => {
    const client = createHttpClient({
      fetch: vi.fn(async () => { throw new TypeError('failed to fetch'); }),
      maxRetries: 0,
    });
    const result = await client.getJson('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('network');
  });

  it('never throws — all outcomes are HttpResult', async () => {
    const client = createHttpClient({
      fetch: vi.fn(async () => { throw new Error('any error'); }),
      maxRetries: 0,
    });
    await expect(client.getJson('https://example.com')).resolves.toBeDefined();
  });
});

describe('createFullHttpClient with rate limiter', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('calls acquire() once per getJson()', async () => {
    const acquire = vi.fn(async () => {});
    const rl = { acquire, available: () => 1, destroy: () => {} };
    const client = createFullHttpClient({
      rateLimiter: rl,
      fetch: vi.fn(async () => makeResponse(true, 200, {})),
      maxRetries: 0,
    });
    await client.getJson('https://example.com');
    expect(acquire).toHaveBeenCalledTimes(1);
  });
});
