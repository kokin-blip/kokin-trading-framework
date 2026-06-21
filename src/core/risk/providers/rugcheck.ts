import type { RugCheckReport, RugCheckRisk } from '../rugcheck';
import { createHttpClient, type HttpClient } from '../../http/client';

const DEFAULT_BASE_URL = 'https://api.rugcheck.xyz/v1';

/**
 * Narrow fetch interface kept for backward compatibility with existing tests.
 * Production callers should pass an `httpClient` instead.
 */
export type FetchLike = (url: string) => Promise<FetchLikeResponse>;
export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Options for {@link createRugCheckClient}. */
export interface RugCheckOptions {
  /**
   * Override the fetch implementation (backward-compat; for tests only).
   * In production pass an `httpClient` instead.
   */
  fetch?: FetchLike;
  /**
   * Full HttpClient with retry, timeout, and rate limiting.
   * Takes precedence over `fetch` when provided.
   */
  httpClient?: HttpClient;
  /** Override the base URL (defaults to the public RugCheck API). */
  baseUrl?: string;
}

/** Defensive view of the raw report — every field optional (CLAUDE.md §8). */
interface RawReport {
  score?: number;
  score_normalised?: number;
  risks?: unknown;
}

function toRisks(raw: unknown): RugCheckRisk[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
    .map((r) => ({
      name: typeof r.name === 'string' ? r.name : 'Unknown',
      description: typeof r.description === 'string' ? r.description : '',
      level: typeof r.level === 'string' ? r.level : 'info',
    }));
}

export interface RugCheckClient {
  /** Fetch + normalize a RugCheck report, or `null` if unreachable/unparseable. */
  fetchReport(mint: string): Promise<RugCheckReport | null>;
}

/** Resolve which HttpClient to use based on options. */
function resolveClient(options: RugCheckOptions): HttpClient {
  if (options.httpClient) return options.httpClient;
  if (options.fetch) {
    const rawFetch = options.fetch;
    return createHttpClient({
      fetch: async (url) => {
        const res = await rawFetch(url);
        return { ...res, headers: { get: () => null }, text: async () => '' };
      },
      maxRetries: 0,
    });
  }
  return createHttpClient();
}

/**
 * Client for RugCheck's public report API. Returns `null` on any network/parse
 * failure so our own on-chain checks still produce a score — the graceful
 * fallback the AC requires (BUILD_PLAN 1.4).
 */
export function createRugCheckClient(options: RugCheckOptions = {}): RugCheckClient {
  const client = resolveClient(options);
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;

  return {
    async fetchReport(mint: string): Promise<RugCheckReport | null> {
      const result = await client.getJson<RawReport>(`${baseUrl}/tokens/${mint}/report/summary`);
      if (!result.ok) return null;
      const body = result.data;
      const score =
        typeof body.score_normalised === 'number'
          ? body.score_normalised
          : typeof body.score === 'number'
            ? body.score
            : null;
      return { mint, score, risks: toRisks(body.risks) };
    },
  };
}
