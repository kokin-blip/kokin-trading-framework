import type { MarketData, TokenEnricher, TokenMetadata, TokenMomentum } from '../enricher';
import { createHttpClient, type HttpClient } from '../../http/client';

/** Wrapped SOL mint — used to recognize SOL-quoted pairs. */
const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const DEFAULT_BASE_URL = 'https://api.dexscreener.com/latest/dex/tokens';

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

/** Options for {@link createDexScreenerEnricher}. */
export interface DexScreenerOptions {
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
  /** Override the base URL (defaults to the public DexScreener tokens endpoint). */
  baseUrl?: string;
}

/**
 * Fields we read from a DexScreener pair. The live response carries far more;
 * this is intentionally a minimal, defensive subset — everything optional —
 * because endpoint shapes must be verified live before being trusted
 * (CLAUDE.md §8).
 */
interface DexScreenerPair {
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; symbol?: string };
  priceNative?: string;
  liquidity?: { usd?: number; base?: number; quote?: number };
  /** Percent price change by window, e.g. `{ m5: 12.3, h1: -4 }`. */
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  /** Buy/sell transaction counts by window. */
  txns?: { m5?: { buys?: number; sells?: number }; h1?: { buys?: number; sells?: number } };
  /** Traded volume (USD) by window. */
  volume?: { m5?: number; h1?: number; h24?: number };
}
interface DexScreenerResponse {
  pairs?: DexScreenerPair[] | null;
}

function toNumber(value: string | number | undefined): number | null {
  if (value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Resolve which HttpClient to use based on options. */
function resolveClient(options: DexScreenerOptions): HttpClient {
  if (options.httpClient) return options.httpClient;
  if (options.fetch) {
    const rawFetch = options.fetch;
    // Adapt the narrow test fetch to the full FetchLike shape; no retry/rate-limit.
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
 * Enrich tokens from DexScreener's free public API (no key required). Fills
 * display metadata (name/symbol) and SOL-denominated market data from the most
 * liquid SOL-quoted pair for the mint. Market cap is left null to avoid mixing
 * DexScreener's USD figure into our SOL-denominated model.
 *
 * Network/parse failures resolve to nulls rather than throwing, so a provider
 * outage never breaks snapshot assembly.
 */
export function createDexScreenerEnricher(options: DexScreenerOptions = {}): TokenEnricher {
  const client = resolveClient(options);
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;

  // Dedupe concurrent loads of the same mint — fetchMetadata + fetchMarketData
  // run in parallel from a single snapshot fetch and want the same response.
  const inflight = new Map<string, Promise<DexScreenerPair[]>>();

  async function doLoad(mint: string): Promise<DexScreenerPair[]> {
    const result = await client.getJson<DexScreenerResponse>(`${baseUrl}/${mint}`);
    if (!result.ok) return [];
    const body = result.data;
    return Array.isArray(body.pairs) ? body.pairs : [];
  }

  function load(mint: string): Promise<DexScreenerPair[]> {
    const existing = inflight.get(mint);
    if (existing) return existing;
    const pending = doLoad(mint).finally(() => inflight.delete(mint));
    inflight.set(mint, pending);
    return pending;
  }

  /** Most-liquid pair where this mint is the base token, preferring SOL-quoted. */
  function pickPair(pairs: DexScreenerPair[], mint: string): DexScreenerPair | null {
    const forMint = pairs.filter((p) => p.baseToken?.address === mint);
    if (forMint.length === 0) return null;
    const solQuoted = forMint.filter((p) => p.quoteToken?.address === WSOL_MINT);
    const pool = solQuoted.length > 0 ? solQuoted : forMint;
    return pool.reduce((best, p) =>
      (p.liquidity?.usd ?? 0) > (best.liquidity?.usd ?? 0) ? p : best,
    );
  }

  return {
    async fetchMetadata(mint: string): Promise<TokenMetadata> {
      const pair = pickPair(await load(mint), mint);
      return {
        name: pair?.baseToken?.name ?? null,
        symbol: pair?.baseToken?.symbol ?? null,
      };
    },

    async fetchMarketData(mint: string): Promise<MarketData> {
      const pair = pickPair(await load(mint), mint);
      const isSolQuoted = pair?.quoteToken?.address === WSOL_MINT;
      return {
        priceSol: isSolQuoted ? toNumber(pair?.priceNative) : null,
        marketCapSol: null,
        liquiditySol: isSolQuoted ? toNumber(pair?.liquidity?.quote) : null,
      };
    },

    async fetchMomentum(mint: string): Promise<TokenMomentum> {
      const pair = pickPair(await load(mint), mint);
      return {
        priceChangePctM5: toNumber(pair?.priceChange?.m5),
        priceChangePctH1: toNumber(pair?.priceChange?.h1),
        buysM5: toNumber(pair?.txns?.m5?.buys),
        sellsM5: toNumber(pair?.txns?.m5?.sells),
        volumeM5Usd: toNumber(pair?.volume?.m5),
      };
    },
  };
}
