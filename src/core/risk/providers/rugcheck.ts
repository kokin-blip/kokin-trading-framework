import type { RugCheckReport, RugCheckRisk } from '../rugcheck';

const DEFAULT_BASE_URL = 'https://api.rugcheck.xyz/v1';

/** Minimal `fetch` shape we depend on — injectable so tests stay offline. */
export type FetchLike = (url: string) => Promise<FetchLikeResponse>;
export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Options for {@link createRugCheckClient}. */
export interface RugCheckOptions {
  /** Override the fetch implementation (defaults to global `fetch`). */
  fetch?: FetchLike;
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

/**
 * Client for RugCheck's public report API. Returns `null` on any network/parse
 * failure so our own on-chain checks still produce a score — the graceful
 * fallback the AC requires (BUILD_PLAN 1.4).
 */
export function createRugCheckClient(options: RugCheckOptions = {}): RugCheckClient {
  const doFetch: FetchLike = options.fetch ?? ((url) => fetch(url));
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;

  return {
    async fetchReport(mint: string): Promise<RugCheckReport | null> {
      try {
        const res = await doFetch(`${baseUrl}/tokens/${mint}/report/summary`);
        if (!res.ok) return null;
        const body = (await res.json()) as RawReport;
        const score =
          typeof body.score_normalised === 'number'
            ? body.score_normalised
            : typeof body.score === 'number'
              ? body.score
              : null;
        return { mint, score, risks: toRisks(body.risks) };
      } catch {
        return null;
      }
    },
  };
}
