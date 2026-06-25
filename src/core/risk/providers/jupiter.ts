/**
 * Honeypot sell-simulation via Jupiter (BUILD_PLAN 1.4 — the defensive moat).
 *
 * The reliable way to catch a honeypot — a token you can BUY but can't SELL — is
 * to simulate the round-trip *before* committing funds: quote USDC → token (buy),
 * then quote the tokens you'd receive back token → USDC (sell). If the sell has
 * no route while the buy does, selling is blocked; if the round-trip loses most
 * of its value, there's a punitive transfer tax. Both are caught here.
 *
 * Source: Jupiter's public keyless quote API (`lite-api.jup.ag/swap/v1/quote`) —
 * read-only, no key, no funds moved (§1A). Degrade-safe: a transient failure
 * returns `null` / an `unavailable` probe so a flaky network never fabricates a
 * honeypot accusation. A genuine HTTP 400 `TOKEN_NOT_TRADABLE` is the real signal.
 */

import type { HttpClient } from '../../http';

/** Host the public Jupiter quote API is served from. */
export const JUPITER_HOST = 'lite-api.jup.ag';
/** Mainnet USDC — the stable leg we price the round-trip against. */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** Outcome of one Jupiter quote: a usable route, a definitive no-route, or a transient error. */
type QuoteResult = { kind: 'ok'; outAmount: number } | { kind: 'no-route' } | { kind: 'error' };

interface JupQuoteResponse {
  outAmount?: string;
  routePlan?: unknown[];
}

async function jupQuote(
  http: HttpClient,
  inputMint: string,
  outputMint: string,
  amount: number,
): Promise<QuoteResult> {
  const url =
    `https://${JUPITER_HOST}/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}` +
    `&amount=${amount}&slippageBps=500&restrictIntermediateTokens=true`;
  const res = await http.getJson<JupQuoteResponse>(url);
  // A 400 is Jupiter's "not tradable" — a real signal; anything else is transient.
  if (!res.ok) return res.status === 400 ? { kind: 'no-route' } : { kind: 'error' };
  const out = Number(res.data.outAmount);
  if (
    !Number.isFinite(out) ||
    out <= 0 ||
    !Array.isArray(res.data.routePlan) ||
    res.data.routePlan.length === 0
  ) {
    return { kind: 'no-route' };
  }
  return { kind: 'ok', outAmount: out };
}

/** Why a {@link HoneypotProbe} ended the way it did. */
export type HoneypotReason = 'ok' | 'not-listed' | 'sell-blocked' | 'unavailable';

/** Result of simulating a buy→sell round-trip for one mint. */
export interface HoneypotProbe {
  /** A USDC → token route exists. */
  buyRoutable: boolean;
  /** A token → USDC route exists; null when the buy didn't route (sell untested). */
  sellRoutable: boolean | null;
  /** USDC out of the sell ÷ USDC into the buy (1 = no loss); null unless both routed. */
  roundTripRatio: number | null;
  reason: HoneypotReason;
}

/**
 * Simulate a `probeUsdc`-sized buy→sell round-trip for `mint`. Returns `null`
 * only on a transient buy-side failure (treated as "unknown" upstream). A token
 * that isn't on Jupiter yet (pre-migration bonding-curve / unlisted) returns
 * `not-listed` — NOT a honeypot, just unknowable this way.
 */
export async function fetchHoneypotProbe(
  http: HttpClient,
  mint: string,
  probeUsdc = 10,
): Promise<HoneypotProbe | null> {
  const inUsdc = Math.round(probeUsdc * 1e6); // USDC has 6 decimals
  const buy = await jupQuote(http, USDC_MINT, mint, inUsdc);
  if (buy.kind === 'error') return null; // transient — don't accuse, surface as unknown
  if (buy.kind === 'no-route') {
    return { buyRoutable: false, sellRoutable: null, roundTripRatio: null, reason: 'not-listed' };
  }

  const sell = await jupQuote(http, mint, USDC_MINT, buy.outAmount);
  if (sell.kind === 'error') {
    return { buyRoutable: true, sellRoutable: null, roundTripRatio: null, reason: 'unavailable' };
  }
  if (sell.kind === 'no-route') {
    // Buys route but a sell does not — the classic honeypot asymmetry.
    return { buyRoutable: true, sellRoutable: false, roundTripRatio: null, reason: 'sell-blocked' };
  }
  return {
    buyRoutable: true,
    sellRoutable: true,
    roundTripRatio: sell.outAmount / inUsdc,
    reason: 'ok',
  };
}
