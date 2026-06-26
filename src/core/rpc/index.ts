import { Connection, PublicKey, type AccountInfo, type Commitment } from '@solana/web3.js';
import {
  AccountState,
  TOKEN_2022_PROGRAM_ID,
  getDefaultAccountState,
  getPermanentDelegate,
  getTransferHook,
  unpackAccount,
  unpackMint,
  type Mint,
} from '@solana/spl-token';
import type { TokenProgram } from '../types';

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
  /** Which SPL token program owns the mint. */
  tokenProgram: TokenProgram;
  /** Risky Token-2022 extensions present (transfer_hook / permanent_delegate / default_frozen). */
  riskyExtensions: string[];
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
  /** Mint metadata + authorities + Token-2022 extension flags, normalized. */
  getMintInfo(mint: string): Promise<MintInfo>;
  /** Largest token accounts (top holders), capped at `limit` (default 20). */
  getTokenHolders(mint: string, limit?: number): Promise<TokenHolder[]>;
  /**
   * Fetch up to 100 accounts in a single RPC call. Inputs larger than 100 are
   * chunked into sequential batches to stay within the RPC limit. Null entries
   * indicate missing accounts.
   */
  getMultipleAccounts(addresses: string[]): Promise<(AccountInfo<Buffer> | null)[]>;
  /**
   * Resolve the owner wallet behind each token account, in input order — for
   * holder-diversity / insider-cluster analysis. One batched fetch (≤100/call);
   * an entry is `null` when the account is missing or not a decodable token
   * account. Cheap: a single round-trip for the whole top-holder set.
   */
  getTokenAccountOwners(addresses: string[]): Promise<(string | null)[]>;
  /**
   * Count an address's recent signatures, capped at `cap` — a cheap freshness
   * probe. A result below `cap` means the wallet has only a handful of total
   * transactions (a freshly-minted sock-puppet); `cap` means "at least this many".
   * One RPC call.
   */
  getSignatureCount(address: string, cap?: number): Promise<number>;
}

/** Risky Token-2022 extensions on a mint that can trap or rug holders. */
function detectRiskyExtensions(mint: Mint): string[] {
  const found: string[] = [];
  if (getTransferHook(mint) !== null) found.push('transfer_hook');
  if (getPermanentDelegate(mint) !== null) found.push('permanent_delegate');
  if (getDefaultAccountState(mint)?.state === AccountState.Frozen) found.push('default_frozen');
  return found;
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
      _rpcCallCount++;
      return connection.getAccountInfo(new PublicKey(address));
    },

    async getMintInfo(mint: string): Promise<MintInfo> {
      _rpcCallCount++;
      const mintPk = new PublicKey(mint);
      const account = await connection.getAccountInfo(mintPk);
      if (account === null) {
        throw new Error(`Mint account not found: ${mint}`);
      }
      const isToken2022 = account.owner.equals(TOKEN_2022_PROGRAM_ID);
      // Parse from the already-fetched account (avoids a second round-trip) using
      // the actual owning program, so Token-2022 mints decode correctly.
      const info = unpackMint(mintPk, account, account.owner);
      return {
        mint,
        decimals: info.decimals,
        supply: info.supply.toString(),
        mintAuthority: info.mintAuthority?.toBase58() ?? null,
        freezeAuthority: info.freezeAuthority?.toBase58() ?? null,
        isInitialized: info.isInitialized,
        tokenProgram: isToken2022 ? 'token-2022' : 'token',
        riskyExtensions: isToken2022 ? detectRiskyExtensions(info) : [],
      };
    },

    async getTokenHolders(mint: string, limit = 20): Promise<TokenHolder[]> {
      _rpcCallCount++;
      const { value } = await connection.getTokenLargestAccounts(new PublicKey(mint));
      return value.slice(0, limit).map((entry) => ({
        address: entry.address.toBase58(),
        amount: entry.amount,
        uiAmount: entry.uiAmount,
      }));
    },

    async getMultipleAccounts(addresses: string[]): Promise<(AccountInfo<Buffer> | null)[]> {
      _rpcCallCount++;
      if (addresses.length === 0) return [];
      const BATCH_SIZE = 100;
      const results: (AccountInfo<Buffer> | null)[] = [];
      for (let i = 0; i < addresses.length; i += BATCH_SIZE) {
        const chunk = addresses.slice(i, i + BATCH_SIZE).map((a) => new PublicKey(a));
        const batch = await connection.getMultipleAccountsInfo(chunk);
        results.push(...batch);
      }
      return results;
    },

    async getTokenAccountOwners(addresses: string[]): Promise<(string | null)[]> {
      _rpcCallCount++;
      if (addresses.length === 0) return [];
      const pubkeys = addresses.map((a) => new PublicKey(a));
      const infos = await connection.getMultipleAccountsInfo(pubkeys);
      return infos.map((info, i) => {
        if (!info) return null;
        try {
          // Decode under the account's actual owning program (token / token-2022).
          return unpackAccount(pubkeys[i]!, info, info.owner).owner.toBase58();
        } catch {
          return null; // not a token account / unexpected layout — skip it
        }
      });
    },

    async getSignatureCount(address: string, cap = 11): Promise<number> {
      _rpcCallCount++;
      const sigs = await connection.getSignaturesForAddress(new PublicKey(address), { limit: cap });
      return sigs.length;
    },
  };
}

/**
 * Build an {@link RpcClient} from a configured RPC URL. A paid low-latency
 * provider is expected; a free public RPC is insufficient (CLAUDE.md §3).
 *
 * Prefer {@link getRpcClient} in production — it reuses the same Connection
 * instance for the same URL+commitment pair to avoid repeated TCP handshakes.
 * This function always creates a fresh Connection; use it only in tests.
 */
export function createRpcClient(rpcUrl: string, commitment: Commitment = 'confirmed'): RpcClient {
  return createRpcClientFromConnection(new Connection(rpcUrl, commitment));
}

// ---------------------------------------------------------------------------
// Call counter — for the UI usage tracker
// ---------------------------------------------------------------------------

let _rpcCallCount = 0;

/** Total RPC method calls made in this process since startup. */
export function getRpcCallCount(): number {
  return _rpcCallCount;
}

// Module-level singleton registry — one Connection per (url, commitment) pair.
const _registry = new Map<string, RpcClient>();

/**
 * Return a cached {@link RpcClient} for the given URL and commitment level,
 * creating one on first call. Production code must use this instead of
 * {@link createRpcClient} to avoid creating a new TCP connection per event.
 */
export function getRpcClient(rpcUrl: string, commitment: Commitment = 'confirmed'): RpcClient {
  const key = `${rpcUrl}|${commitment}`;
  const existing = _registry.get(key);
  if (existing) return existing;
  const client = createRpcClientFromConnection(
    new Connection(rpcUrl, {
      commitment,
      httpHeaders: { Connection: 'keep-alive' },
    }),
  );
  _registry.set(key, client);
  return client;
}

/** Clear the singleton registry. Call in `afterEach` in tests that use getRpcClient. */
export function clearRpcRegistry(): void {
  _registry.clear();
}
