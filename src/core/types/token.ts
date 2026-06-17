/**
 * One scored, observable token at a single point in time.
 *
 * This is the atomic ingestion unit: every feed (websocket, RPC, RugCheck,
 * DexScreener, Birdeye) is normalized into a `TokenSnapshot` before anything
 * else reads it. Missing data is represented as `null`, never as a thrown error
 * or an absent field (CLAUDE.md §5, BUILD_PLAN 1.2).
 */
export interface TokenSnapshot {
  /** SPL mint address — the user-facing "contract address" (CA). */
  mint: string;
  /** Token name from metadata. */
  name: string;
  /** Token symbol / ticker from metadata. */
  symbol: string;
  /** Token creation time, unix milliseconds. */
  createdAt: number;
  /** When we captured this snapshot, unix milliseconds. */
  observedAt: number;
  /** Price in SOL, or `null` if not yet known. */
  priceSol: number | null;
  /** Market cap in SOL, or `null` if not yet known. */
  marketCapSol: number | null;
  /** Pool liquidity in SOL, or `null` if not yet known. */
  liquiditySol: number | null;
  /** Total supply as a raw integer string — avoids float precision loss. */
  totalSupply: string;
  /** Deployer / creator wallet, or `null` if unresolved. */
  deployerWallet: string | null;
  /** Active mint authority (base58), or `null` if revoked — a critical risk input (BUILD_PLAN 1.3). */
  mintAuthority: string | null;
  /** Active freeze authority (base58), or `null` if revoked — honeypot vector (BUILD_PLAN 1.3). */
  freezeAuthority: string | null;
  /** Which SPL token program owns the mint. */
  tokenProgram: TokenProgram;
  /** Risky Token-2022 extensions present (e.g. ['transfer_hook']); empty if none (BUILD_PLAN 1.3). */
  riskyExtensions: string[];
  /** Which feed produced this snapshot. */
  source: TokenSource;
}

/** The feeds that can produce a {@link TokenSnapshot}. */
export type TokenSource = 'websocket' | 'rpc' | 'rugcheck' | 'dexscreener' | 'birdeye';

/** Which SPL token program owns a mint. */
export type TokenProgram = 'token' | 'token-2022';
