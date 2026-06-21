import { createHttpClient } from '../http';
import type { FetchLike } from '../http';
import type { SentimentScore } from '../types/sentiment';

export type { SentimentScore };

// ---------------------------------------------------------------------------
// LunarCrush v4 response shape (only fields we consume)
// ---------------------------------------------------------------------------

interface LunarCrushCoinData {
  social_volume_24h: number;
  social_contributors: number;
  galaxy_score: number;
}

interface LunarCrushV4Response {
  data: LunarCrushCoinData;
}

// ---------------------------------------------------------------------------
// Usage tracking — shared across all clients in this process
// ---------------------------------------------------------------------------

export interface LunarCrushUsage {
  /** Rate-limit ceiling from the last response header. 0 = never received. */
  limit: number;
  /** Requests remaining in the current window. */
  remaining: number;
  /** Unix ms when the current window resets. 0 = unknown. */
  resetsAt: number;
  /** Total successful sentiment fetches since process start. */
  totalFetches: number;
  /** Unix ms of the last successful fetch. 0 = never fetched. */
  lastFetchAt: number;
}

const usage: LunarCrushUsage = {
  limit: 0,
  remaining: 0,
  resetsAt: 0,
  totalFetches: 0,
  lastFetchAt: 0,
};

export function getLunarCrushUsage(): Readonly<LunarCrushUsage> {
  return { ...usage };
}

function updateUsageFromHeaders(headers: { get(name: string): string | null }): void {
  const limit     = Number(headers.get('x-ratelimit-limit'));
  const remaining = Number(headers.get('x-ratelimit-remaining'));
  const reset     = Number(headers.get('x-ratelimit-reset'));
  if (Number.isFinite(limit) && limit > 0) usage.limit = limit;
  if (Number.isFinite(remaining) && remaining >= 0) usage.remaining = remaining;
  if (Number.isFinite(reset) && reset > 0) {
    // reset header may be epoch-seconds or epoch-ms; normalise to ms
    usage.resetsAt = reset < 1e12 ? reset * 1000 : reset;
  }
}

// ---------------------------------------------------------------------------
// Public client interface & factory
// ---------------------------------------------------------------------------

export interface SentimentClient {
  /** Fetch social sentiment for a coin by ticker (e.g. "BONK"). Returns null when
   *  unavailable (unknown symbol, API key absent, network error). */
  fetchSentiment(symbol: string): Promise<SentimentScore | null>;
}

export interface LunarCrushClientOptions {
  /** Bearer key. Defaults to `process.env['LUNARCRUSH_API_KEY']`. */
  apiKey?: string;
  /** Per-request timeout in ms. Default: 8 000. */
  timeoutMs?: number;
}

const BASE_URL = 'https://lunarcrush.com/api4/public/coins';

export function createLunarCrushClient(options: LunarCrushClientOptions = {}): SentimentClient {
  const apiKey = options.apiKey ?? process.env['LUNARCRUSH_API_KEY'] ?? '';

  // Wrap fetch to inject the Authorization header and capture rate-limit headers.
  const authedFetch: FetchLike = async (url, init) => {
    const response = await fetch(url, {
      ...init,
      headers: {
        ...((init as RequestInit | undefined)?.headers ?? {}),
        Authorization: `Bearer ${apiKey}`,
      },
    });
    updateUsageFromHeaders(response.headers);
    return response;
  };

  const http = createHttpClient({ timeoutMs: options.timeoutMs ?? 8_000, fetch: authedFetch });

  return {
    async fetchSentiment(symbol: string): Promise<SentimentScore | null> {
      if (!apiKey) return null;
      const sym = symbol.toUpperCase();
      if (!sym) return null;

      const result = await http.getJson<LunarCrushV4Response>(`${BASE_URL}/${sym}/v1`);
      if (!result.ok) return null;

      const d = result.data?.data;
      if (!d) return null;

      usage.totalFetches++;
      usage.lastFetchAt = Date.now();

      return {
        subject: sym,
        velocity: d.social_volume_24h / 24,
        authenticityScore: Math.min(1, Math.max(0, d.galaxy_score / 100)),
        sampleSize: d.social_contributors,
        computedAt: Date.now(),
      };
    },
  };
}
