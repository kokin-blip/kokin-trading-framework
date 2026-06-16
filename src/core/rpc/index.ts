import { Connection, PublicKey, type AccountInfo, type Commitment } from '@solana/web3.js';
import { getMint } from '@solana/spl-token';

/**
 * Thin, typed wrapper over the Solana JSON-RPC for exactly the reads the engine
 * needs (BUILD_PLAN 1.1). Kept deliberately small and side-effect-light; the RPC
 * URL is supplied by config and never hardcoded (CLAUDE.md §3, §9). All outputs
 * are normalized to plain strings/null so higher layers never juggle `PublicKey`
 * or `bigint` — the same single-source-of-truth shapes flow everywhere.
 */

/** Normalized SPL mint facts the risk checks read (BUILD_PLAN 1.2–1.3). */
export interface MintInfo {
  /** The mint address queried. */
  mint: string;
  /** Decimal places. */
  decimals: number;
  /** Raw integer supply as a string — avoids float/bigint precision loss across layers. */
  supply: string;
  /** Active mint authority (base58), or `null` if revoked. */
  mintAuthority: string | null;
  /** Active freeze authority (base58), or `null` if revoked. */
  freezeAuthority: string | null;
  /** Whether the mint account is initialized. */
  isInitialized: boolean;
}

/** One token holder, from the largest-accounts view. */
export interface TokenHolder {
  /** Token account address (base58). */
  address: string;
  /** Raw integer balance as a string. */
  amount: string;
  /** UI (decimal-adjusted) amount, or `null` if unavailable. */
  uiAmount: number | null;
}

/** The reads the risk / ingestion / deployer layers make against the chain. */
export interface RpcClient {
  /** The underlying connection, for callers that need lower-level access. */
  readonly connection: Connection;
  /** Raw account fetch; `null` if the account does not exist. */
  getAccountInfo(address: string): Promise<AccountInfo<Buffer> | null>;
  /** Mint metadata + authorities, normalized to strings/null. */
  getMintInfo(mint: string): Promise<MintInfo>;
  /** Largest token accounts (top holders), capped at `limit` (default 20). */
  getTokenHolders(mint: string, limit?: number): Promise<TokenHolder[]>;
}

/**
 * Build an {@link RpcClient} around an existing {@link Connection}. This is the
 * dependency-injection seam: tests pass a fake connection, production passes a
 * real one via {@link createRpcClient}.
 */
export function createRpcClientFromConnection(connection: Connection): RpcClient {
  return {
    connection,

    async getAccountInfo(address: string): Promise<AccountInfo<Buffer> | null> {
      return connection.getAccountInfo(new PublicKey(address));
    },

    async getMintInfo(mint: string): Promise<MintInfo> {
      const info = await getMint(connection, new PublicKey(mint));
      return {
        mint,
        decimals: info.decimals,
        supply: info.supply.toString(),
        mintAuthority: info.mintAuthority?.toBase58() ?? null,
        freezeAuthority: info.freezeAuthority?.toBase58() ?? null,
        isInitialized: info.isInitialized,
      };
    },

    async getTokenHolders(mint: string, limit = 20): Promise<TokenHolder[]> {
      const { value } = await connection.getTokenLargestAccounts(new PublicKey(mint));
      return value.slice(0, limit).map((entry) => ({
        address: entry.address.toBase58(),
        amount: entry.amount,
        uiAmount: entry.uiAmount,
      }));
    },
  };
}

/**
 * Build an {@link RpcClient} from a configured RPC URL. A paid low-latency
 * provider is expected; a free public RPC is insufficient (CLAUDE.md §3).
 */
export function createRpcClient(rpcUrl: string, commitment: Commitment = 'confirmed'): RpcClient {
  return createRpcClientFromConnection(new Connection(rpcUrl, commitment));
}
