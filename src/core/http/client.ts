/** Minimal fetch interface — injectable for tests. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<FetchLikeResponse>;

/** Minimal response interface returned by FetchLike. */
export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

/** Successful HTTP result. */
export type HttpSuccess<T> = { ok: true; data: T; status: number };

/** Failed HTTP result — never throws, always returns this shape. */
export type HttpFailure = {
  ok: false;
  status: number;
  reason: 'timeout' | 'network' | 'http' | 'parse';
  retried: number;
  /** Secret-safe request correlation ID supplied by the remote service. */
  traceId?: string;
};

export type HttpResult<T> = HttpSuccess<T> | HttpFailure;

export interface HttpClientOptions {
  /** Milliseconds before a request attempt is aborted. Default: 10_000. */
  timeoutMs?: number;
  /** Maximum number of retry attempts on transient errors. Default: 3. */
  maxRetries?: number;
  /** Base delay for exponential backoff in ms. Default: 200. */
  baseDelayMs?: number;
  /** Injectable fetch implementation. Defaults to the global fetch. */
  fetch?: FetchLike;
}

export interface HttpClient {
  getJson<T>(url: string, init?: RequestInit): Promise<HttpResult<T>>;
  /**
   * POST a JSON body (e.g. JSON-RPC); same retry/degrade-safe behavior as getJson.
   * Optional — not every client needs it; the standard clients always provide it.
   */
  postJson?<T>(url: string, body: unknown, init?: RequestInit): Promise<HttpResult<T>>;
  /**
   * GET a raw text body (e.g. RSS/XML feeds); same retry/degrade-safe behavior.
   * Optional — the standard clients always provide it.
   */
  getText?(url: string, init?: RequestInit): Promise<HttpResult<string>>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitter(base: number): number {
  return Math.random() * base;
}

/** Never honor a large/hostile `Retry-After` for longer than this. */
const MAX_RETRY_AFTER_MS = 60_000;

function retryAfterMs(response: FetchLikeResponse): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

/**
 * How long to wait before the next retry: honor a (capped) `Retry-After` when the
 * server sends one — for 429 AND 5xx — otherwise fall back to jittered exponential
 * backoff. Capping bounds an absurd/hostile header so a request can't hang for hours.
 */
function retryWaitMs(response: FetchLikeResponse, attempt: number, baseDelayMs: number): number {
  const after = retryAfterMs(response);
  if (after !== null) return Math.min(after, MAX_RETRY_AFTER_MS);
  return baseDelayMs * Math.pow(2, attempt) + jitter(baseDelayMs);
}

function shouldRetry(status: number): boolean {
  return status >= 500 || status === 0;
}

function responseTraceId(response: FetchLikeResponse): string | undefined {
  return response.headers.get('trace-id') ?? response.headers.get('x-request-id') ?? undefined;
}

function withTraceId(response: FetchLikeResponse): { traceId: string } | Record<string, never> {
  const traceId = responseTraceId(response);
  return traceId ? { traceId } : {};
}

export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const {
    timeoutMs = 10_000,
    maxRetries = 3,
    baseDelayMs = 200,
    fetch: fetchImpl = fetch,
  } = options;

  async function request<T>(url: string, init?: RequestInit, asText = false): Promise<HttpResult<T>> {
    let retried = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let response: FetchLikeResponse;
      try {
        response = await fetchImpl(url, { ...init, signal: controller.signal as AbortSignal | null });
      } catch (err) {
          clearTimeout(timer);
          const isAbort =
            err instanceof Error &&
            (err.name === 'AbortError' || err.message.includes('aborted'));
          if (isAbort) {
            return { ok: false, status: 0, reason: 'timeout', retried };
          }
          if (attempt < maxRetries) {
            retried++;
            await sleep(baseDelayMs * Math.pow(2, attempt - 1) + jitter(baseDelayMs));
            continue;
          }
          return { ok: false, status: 0, reason: 'network', retried };
        }
        clearTimeout(timer);

        if (response.status === 429) {
          if (attempt < maxRetries) {
            retried++;
            await sleep(retryWaitMs(response, attempt, baseDelayMs));
            continue;
          }
          return { ok: false, status: 429, reason: 'http', retried, ...withTraceId(response) };
        }

        if (!response.ok && shouldRetry(response.status)) {
          if (attempt < maxRetries) {
            retried++;
            await sleep(retryWaitMs(response, attempt, baseDelayMs));
            continue;
          }
          return {
            ok: false,
            status: response.status,
            reason: 'http',
            retried,
            ...withTraceId(response),
          };
        }

        if (!response.ok) {
          return {
            ok: false,
            status: response.status,
            reason: 'http',
            retried,
            ...withTraceId(response),
          };
        }

        let data: T;
        try {
          data = (asText ? await response.text() : await response.json()) as T;
        } catch {
          return {
            ok: false,
            status: response.status,
            reason: 'parse',
            retried,
            ...withTraceId(response),
          };
        }

        return { ok: true, data, status: response.status };
      }

      // Unreachable, but satisfies TypeScript.
      return { ok: false, status: 0, reason: 'network', retried };
  }

  return {
    getJson: <T>(url: string, init?: RequestInit) => request<T>(url, init),
    postJson: <T>(url: string, body: unknown, init?: RequestInit) =>
      request<T>(url, {
        ...init,
        method: 'POST',
        headers: { ...(init?.headers ?? {}), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    getText: (url: string, init?: RequestInit) => request<string>(url, init, true),
  };
}
