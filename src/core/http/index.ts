export type { FetchLike, FetchLikeResponse, HttpClient, HttpResult, HttpSuccess, HttpFailure, HttpClientOptions } from './client';
export { createHttpClient } from './client';
export type { RateLimiter, RateLimiterOptions, RateLimiterRegistry } from './rate-limiter';
export { createRateLimiter, createRateLimiterRegistry } from './rate-limiter';

import { createHttpClient, type HttpClientOptions, type HttpClient } from './client';
import type { RateLimiter } from './rate-limiter';

export interface FullHttpClientOptions extends HttpClientOptions {
  /** Optional rate limiter; acquire() is called before every request. */
  rateLimiter?: RateLimiter;
}

/**
 * Create an HttpClient optionally composed with a rate limiter.
 * Before each request, `rateLimiter.acquire()` is awaited if provided.
 */
export function createFullHttpClient(options: FullHttpClientOptions = {}): HttpClient {
  const { rateLimiter, ...clientOptions } = options;
  const base = createHttpClient(clientOptions);

  if (!rateLimiter) return base;

  return {
    async getJson<T>(url: string, init?: RequestInit) {
      await rateLimiter.acquire();
      return base.getJson<T>(url, init);
    },
    async postJson<T>(url: string, body: unknown, init?: RequestInit) {
      await rateLimiter.acquire();
      return base.postJson!<T>(url, body, init);
    },
    async getText(url: string, init?: RequestInit) {
      await rateLimiter.acquire();
      return base.getText!(url, init);
    },
  };
}
