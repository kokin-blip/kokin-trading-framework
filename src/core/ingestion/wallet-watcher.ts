import { Connection, PublicKey, type ParsedTransactionWithMeta } from '@solana/web3.js';

/**
 * On-chain tracked-wallet watcher (free path, CLAUDE.md §1A).
 *
 * PumpPortal's `subscribeAccountTrade` now requires a funded paid API key, so we
 * source tracked-wallet trades directly from the chain instead: poll
 * `getSignaturesForAddress` for each watched wallet, fetch the parsed
 * transactions, and recognise pump.fun buys/sells from the wallet's SOL and
 * token balance deltas. This needs only the RPC we already have (Helius free
 * tier) and aligns with the Phase 5 "prefer direct on-chain" direction.
 *
 * The watcher emits the very same {@link WalletTradeEvent} shape the old feed
 * did, so every downstream consumer (`walletHitFromTrade`, storage, IPC, the
 * Dashboard) is unchanged — only the source swapped.
 *
 * Everything here is degrade-safe: a missing/odd transaction yields `null`, not
 * a throw, and a poll error is reported via `onError` without killing the loop.
 */

// ---------------------------------------------------------------------------
// pump.fun program ids (public, well-known constants — not fabricated, §8)
// ---------------------------------------------------------------------------

/** pump.fun bonding-curve program. */
export const PUMP_FUN_PROGRAM_ID = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
/** PumpSwap AMM program (post-graduation pools). */
export const PUMP_SWAP_PROGRAM_ID = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';

const PUMP_PROGRAM_IDS = new Set([PUMP_FUN_PROGRAM_ID, PUMP_SWAP_PROGRAM_ID]);

const LAMPORTS_PER_SOL = 1_000_000_000;

// ---------------------------------------------------------------------------
// Event shapes (source-agnostic — the RPC watcher fills what the chain gives us)
// ---------------------------------------------------------------------------

/**
 * A tracked-wallet trade, normalized from whatever source produced it. Field
 * names match what {@link walletHitFromTrade} reads; fields the chain can't
 * supply (`marketCapSol`, `name`, `symbol`) are simply absent and degrade to
 * `null` downstream.
 */
export interface WalletTradeRaw {
  txType: 'buy' | 'sell';
  mint: string;
  traderPublicKey: string;
  /** SOL spent (buy) or received (sell), absolute. */
  solAmount: number;
  /** Token amount moved, in whole (decimal-adjusted) tokens. */
  tokenAmount: number;
  /** Token market cap in SOL — not available from a raw tx. */
  marketCapSol?: number;
  name?: string;
  symbol?: string;
  signature?: string;
}

/** A trade by a tracked wallet, ready for {@link walletHitFromTrade}. */
export interface WalletTradeEvent {
  /** The tracked wallet that made the trade. */
  address: string;
  /** Normalized trade payload. */
  raw: WalletTradeRaw;
  /** Unix milliseconds when this process observed the trade. */
  receivedAt: number;
}

// ---------------------------------------------------------------------------
// Normalized transaction — a plain-data projection of web3.js's parsed tx, so
// the trade detector is pure and trivially testable without PublicKey mocks.
// ---------------------------------------------------------------------------

export interface TokenBalanceLite {
  /** Index into `accountKeys` of the token account. */
  accountIndex: number;
  /** Mint of the token. */
  mint: string;
  /** Owner wallet of the token account, or null if the RPC omitted it. */
  owner: string | null;
  /** Decimal-adjusted balance, or null if unavailable. */
  uiAmount: number | null;
}

export interface NormalizedTx {
  signature: string;
  /** Unix seconds the tx was confirmed, or null. */
  blockTime: number | null;
  /** Account public keys (base58), positionally aligned with the balance arrays. */
  accountKeys: string[];
  /** Pre/post SOL balances in lamports, indexed by `accountKeys`. */
  preBalances: number[];
  postBalances: number[];
  preTokenBalances: TokenBalanceLite[];
  postTokenBalances: TokenBalanceLite[];
  /** Every program id invoked (top-level + inner), base58. */
  programIds: string[];
  /** Transaction error, or null on success. */
  err: unknown;
}

/**
 * Project a web3.js {@link ParsedTransactionWithMeta} into a {@link NormalizedTx}.
 * Returns `null` when metadata is missing (we can't reason about a tx with no
 * balance info). Collects program ids from both top-level and inner instructions
 * so wrapped pump.fun calls (e.g. via Jupiter) are still recognised.
 */
export function normalizeParsedTransaction(
  tx: ParsedTransactionWithMeta,
  signature: string,
): NormalizedTx | null {
  const meta = tx.meta;
  if (!meta) return null;

  const accountKeys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());

  const programIds = new Set<string>();
  for (const ix of tx.transaction.message.instructions) {
    programIds.add(ix.programId.toBase58());
  }
  for (const inner of meta.innerInstructions ?? []) {
    for (const ix of inner.instructions) {
      programIds.add(ix.programId.toBase58());
    }
  }

  const mapBalance = (b: {
    accountIndex: number;
    mint: string;
    owner?: string;
    uiTokenAmount: { uiAmount: number | null };
  }): TokenBalanceLite => ({
    accountIndex: b.accountIndex,
    mint: b.mint,
    owner: b.owner ?? null,
    uiAmount: b.uiTokenAmount.uiAmount,
  });

  return {
    signature,
    blockTime: tx.blockTime ?? null,
    accountKeys,
    preBalances: meta.preBalances,
    postBalances: meta.postBalances,
    preTokenBalances: (meta.preTokenBalances ?? []).map(mapBalance),
    postTokenBalances: (meta.postTokenBalances ?? []).map(mapBalance),
    programIds: [...programIds],
    err: meta.err,
  };
}

// ---------------------------------------------------------------------------
// Trade detection (pure)
// ---------------------------------------------------------------------------

/**
 * Recognise a pump.fun buy/sell by `wallet` in a normalized transaction.
 *
 * Returns `null` (not a recognised pump.fun trade by this wallet) when: the tx
 * failed, no pump.fun program was involved, or the wallet's token holdings did
 * not change. Otherwise infers direction and amounts from balance deltas —
 * instruction-agnostic, so it survives pump.fun instruction-layout changes:
 *  - token balance up   → buy;  down → sell (largest-magnitude mint wins);
 *  - `solAmount` = magnitude of the wallet's lamport delta (includes fee — a
 *    negligible, honest approximation for an informational hit);
 *  - `tokenAmount` = magnitude of the whole-token delta.
 */
export function parseWalletTrade(tx: NormalizedTx, wallet: string): WalletTradeRaw | null {
  if (tx.err !== null && tx.err !== undefined) return null;
  if (!tx.programIds.some((p) => PUMP_PROGRAM_IDS.has(p))) return null;

  // Net token delta per mint for this wallet, in whole tokens.
  const deltaByMint = new Map<string, number>();
  for (const b of tx.preTokenBalances) {
    if (b.owner === wallet) {
      deltaByMint.set(b.mint, (deltaByMint.get(b.mint) ?? 0) - (b.uiAmount ?? 0));
    }
  }
  for (const b of tx.postTokenBalances) {
    if (b.owner === wallet) {
      deltaByMint.set(b.mint, (deltaByMint.get(b.mint) ?? 0) + (b.uiAmount ?? 0));
    }
  }

  // Pick the mint the wallet moved most.
  let mint: string | null = null;
  let tokenDelta = 0;
  for (const [m, d] of deltaByMint) {
    if (Math.abs(d) > Math.abs(tokenDelta)) {
      mint = m;
      tokenDelta = d;
    }
  }
  if (mint === null || tokenDelta === 0) return null;

  // Wallet's SOL delta (lamports → SOL).
  const idx = tx.accountKeys.indexOf(wallet);
  const solDelta =
    idx >= 0 && idx < tx.preBalances.length && idx < tx.postBalances.length
      ? (tx.postBalances[idx]! - tx.preBalances[idx]!) / LAMPORTS_PER_SOL
      : 0;

  return {
    txType: tokenDelta > 0 ? 'buy' : 'sell',
    mint,
    traderPublicKey: wallet,
    solAmount: Math.abs(solDelta),
    tokenAmount: Math.abs(tokenDelta),
    signature: tx.signature,
  };
}

// ---------------------------------------------------------------------------
// Watcher
// ---------------------------------------------------------------------------

/** One signature row, trimmed to what the watcher needs. */
export interface SignatureInfo {
  signature: string;
  err: unknown;
  blockTime: number | null;
}

/** The two RPC reads the watcher makes — injectable so tests use fakes. */
export interface WalletWatcherDeps {
  /**
   * Signatures touching `address`, newest first, capped at `limit`, stopping
   * before `until` (exclusive) when given.
   */
  getSignaturesForAddress(
    address: string,
    opts: { limit: number; until?: string },
  ): Promise<SignatureInfo[]>;
  /** Fetch + normalize a transaction; null if unavailable. */
  getNormalizedTransaction(signature: string): Promise<NormalizedTx | null>;
}

export interface WalletWatcherOptions {
  deps: WalletWatcherDeps;
  /** Called for every recognised tracked-wallet trade. */
  onTrade: (event: WalletTradeEvent) => void;
  /** Called on a non-fatal poll error. */
  onError?: (err: Error) => void;
  /** Wallets to watch from the first poll. */
  watchedWallets?: string[];
  /** Poll cadence in ms (default 12000). */
  pollIntervalMs?: number;
  /** Signatures fetched per wallet per poll (default 10). */
  signatureLimit?: number;
  /** Clock seam for `receivedAt` (default Date.now). */
  now?: () => number;
}

/** Drives the tracked-wallet watch loop. Mirrors the old feed's wallet API. */
export interface WalletWatcher {
  /** Begin polling. Idempotent. */
  start(): void;
  /** Stop polling. */
  stop(): void;
  /** Add wallets to the watch set (idempotent). */
  watchWallets(addresses: string[]): void;
  /** Remove wallets from the watch set. */
  unwatchWallets(addresses: string[]): void;
  /** Current watched addresses. */
  watched(): string[];
  /**
   * Run a single poll across all watched wallets. Called by the interval; also
   * exposed so tests can step the loop deterministically.
   */
  pollOnce(): Promise<void>;
}

export function createRpcWalletWatcher(options: WalletWatcherOptions): WalletWatcher {
  const {
    deps,
    onTrade,
    onError,
    watchedWallets,
    pollIntervalMs = 12_000,
    signatureLimit = 10,
    now = Date.now,
  } = options;

  const watchedSet = new Set<string>((watchedWallets ?? []).filter(Boolean));
  /** Newest signature already processed per wallet — the forward-only cursor. */
  const cursor = new Map<string, string>();
  /** Wallets seeded (cursor primed) so we don't replay history as fresh hits. */
  const seeded = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;

  async function pollWallet(address: string): Promise<void> {
    const until = cursor.get(address);
    const sigs = await deps.getSignaturesForAddress(
      address,
      until !== undefined ? { limit: signatureLimit, until } : { limit: signatureLimit },
    );
    if (sigs.length === 0) return;

    // Newest-first from the RPC; advance the cursor to the newest immediately.
    cursor.set(address, sigs[0]!.signature);

    // First time we see a wallet, prime the cursor and emit nothing — adding a
    // wallet must not flood the feed with its entire trade history.
    if (!seeded.has(address)) {
      seeded.add(address);
      return;
    }

    // Process oldest→newest so hits arrive in chronological order.
    for (const sig of [...sigs].reverse()) {
      if (sig.err !== null && sig.err !== undefined) continue;
      const tx = await deps.getNormalizedTransaction(sig.signature);
      if (tx === null) continue;
      const raw = parseWalletTrade(tx, address);
      if (raw === null) continue;
      onTrade({ address, raw, receivedAt: now() });
    }
  }

  async function pollOnce(): Promise<void> {
    // Sequential across wallets to stay gentle on the free RPC tier.
    for (const address of watchedSet) {
      try {
        await pollWallet(address);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  function start(): void {
    if (timer !== null) return;
    // Kick an immediate poll (seeds cursors), then run on the interval.
    void pollOnce();
    timer = setInterval(() => void pollOnce(), pollIntervalMs);
    // Don't keep the process alive on the watch timer alone.
    timer.unref?.();
  }

  function stop(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function watchWallets(addresses: string[]): void {
    for (const a of addresses) if (a) watchedSet.add(a);
  }

  function unwatchWallets(addresses: string[]): void {
    for (const a of addresses) {
      watchedSet.delete(a);
      cursor.delete(a);
      seeded.delete(a);
    }
  }

  return {
    start,
    stop,
    watchWallets,
    unwatchWallets,
    watched: () => [...watchedSet],
    pollOnce,
  };
}

/** Build {@link WalletWatcherDeps} backed by a real web3.js {@link Connection}. */
export function createRpcWalletWatcherDeps(connection: Connection): WalletWatcherDeps {
  return {
    async getSignaturesForAddress(address, { limit, until }) {
      const res = await connection.getSignaturesForAddress(
        new PublicKey(address),
        until !== undefined ? { limit, until } : { limit },
      );
      return res.map((s) => ({
        signature: s.signature,
        err: s.err,
        blockTime: s.blockTime ?? null,
      }));
    },
    async getNormalizedTransaction(signature) {
      const tx = await connection.getParsedTransaction(signature, {
        maxSupportedTransactionVersion: 0,
      });
      return tx ? normalizeParsedTransaction(tx, signature) : null;
    },
  };
}
