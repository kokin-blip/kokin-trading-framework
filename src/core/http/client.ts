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
  getJson<T>(url: string): Promise<HttpResult<T>>;
  /**
   * POST a JSON body (e.g. JSON-RPC); same retry/degrade-safe behavior as getJson.
   * Optional — not every client needs it; the standard clients always provide it.
   */
  postJson?<T>(url: string, body: unknown): Promise<HttpResult<T>>;
  /**
   * GET a raw text body (e.g. RSS/XML feeds); same retry/degrade-safe behavior.
   * Optional — the standard clients always provide it.
   */
  getText?(url: string): Promise<HttpResult<string>>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitter(base: number): number {
  return Math.random() * base;
}

function retryAfterMs(response: FetchLikeResponse): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}

function shouldRetry(status: number): boolean {
  return status >= 500 || status === 0;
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
            const wait = retryAfterMs(response) ?? baseDelayMs * Math.pow(2, attempt) + jitter(baseDelayMs);
            await sleep(wait);
            continue;
          }
          return { ok: false, status: 429, reason: 'http', retried };
        }

        if (!response.ok && shouldRetry(response.status)) {
          if (attempt < maxRetries) {
            retried++;
            await sleep(baseDelayMs * Math.pow(2, attempt) + jitter(baseDelayMs));
            continue;
          }
          return { ok: false, status: response.status, reason: 'http', retried };
        }

        if (!response.ok) {
          return { ok: false, status: response.status, reason: 'http', retried };
        }

        let data: T;
        try {
          data = (asText ? await response.text() : await response.json()) as T;
        } catch {
          return { ok: false, status: response.status, reason: 'parse', retried };
        }

        return { ok: true, data, status: response.status };
      }

      // Unreachable, but satisfies TypeScript.
      return { ok: false, status: 0, reason: 'network', retried };
  }

  return {
    getJson: <T>(url: string) => request<T>(url),
    postJson: <T>(url: string, body: unknown) =>
      request<T>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    getText: (url: string) => request<string>(url, undefined, true),
  };
}
