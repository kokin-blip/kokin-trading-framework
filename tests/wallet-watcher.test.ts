import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  parseWalletTrade,
  createRpcWalletWatcher,
  type NormalizedTx,
  type WalletTradeEvent,
  type WalletWatcherDeps,
  type SignatureInfo,
  PUMP_FUN_PROGRAM_ID,
  PUMP_SWAP_PROGRAM_ID,
} from '../src/core/ingestion/wallet-watcher';
import { walletHitFromTrade } from '../src/core/ingestion/wallet-hit';
import type { TrackedWallet } from '../src/core/types/wallet';

const WALLET = 'Wa11et1111111111111111111111111111111111111';
const OTHER = 'Other22222222222222222222222222222222222222';
const MINT = 'Mint1111111111111111111111111111111111111111';
const LAMPORTS = 1_000_000_000;

// ---------------------------------------------------------------------------
// parseWalletTrade
// ---------------------------------------------------------------------------

/** Build a normalized tx where `wallet` is account index 0. */
function tx(over: Partial<NormalizedTx> = {}): NormalizedTx {
  return {
    signature: 'sig-1',
    blockTime: 1000,
    accountKeys: [WALLET, MINT],
    preBalances: [10 * LAMPORTS, 0],
    postBalances: [10 * LAMPORTS, 0],
    preTokenBalances: [],
    postTokenBalances: [],
    programIds: [PUMP_FUN_PROGRAM_ID],
    err: null,
    ...over,
  };
}

describe('parseWalletTrade', () => {
  it('detects a buy: wallet token balance up, SOL down', () => {
    const result = parseWalletTrade(
      tx({
        preBalances: [10 * LAMPORTS, 0],
        postBalances: [8 * LAMPORTS, 0], // spent ~2 SOL
        preTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 0 }],
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 1_000_000 }],
      }),
      WALLET,
    );
    expect(result).not.toBeNull();
    expect(result!.txType).toBe('buy');
    expect(result!.mint).toBe(MINT);
    expect(result!.traderPublicKey).toBe(WALLET);
    expect(result!.tokenAmount).toBe(1_000_000);
    expect(result!.solAmount).toBeCloseTo(2, 6);
    expect(result!.signature).toBe('sig-1');
  });

  it('detects a sell: wallet token balance down, SOL up', () => {
    const result = parseWalletTrade(
      tx({
        preBalances: [10 * LAMPORTS, 0],
        postBalances: [13 * LAMPORTS, 0], // received ~3 SOL
        preTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 1_000_000 }],
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 200_000 }],
      }),
      WALLET,
    );
    expect(result!.txType).toBe('sell');
    expect(result!.tokenAmount).toBe(800_000);
    expect(result!.solAmount).toBeCloseTo(3, 6);
  });

  it('recognises a PumpSwap (graduated) trade too', () => {
    const result = parseWalletTrade(
      tx({
        programIds: [PUMP_SWAP_PROGRAM_ID],
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 500 }],
      }),
      WALLET,
    );
    expect(result!.txType).toBe('buy');
  });

  it('returns null when no pump.fun program was involved', () => {
    const result = parseWalletTrade(
      tx({
        programIds: ['SomeOtherProgram11111111111111111111111111111'],
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 500 }],
      }),
      WALLET,
    );
    expect(result).toBeNull();
  });

  it('returns null for a failed transaction', () => {
    const result = parseWalletTrade(
      tx({
        err: { InstructionError: [0, 'Custom'] },
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 500 }],
      }),
      WALLET,
    );
    expect(result).toBeNull();
  });

  it('returns null when the wallet did not move any token', () => {
    expect(parseWalletTrade(tx(), WALLET)).toBeNull();
  });

  it('ignores token movements owned by a different wallet', () => {
    const result = parseWalletTrade(
      tx({
        postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: OTHER, uiAmount: 999 }],
      }),
      WALLET,
    );
    expect(result).toBeNull();
  });

  it('picks the largest-magnitude mint when several moved', () => {
    const MINT_B = 'Mint2222222222222222222222222222222222222222';
    const result = parseWalletTrade(
      tx({
        postTokenBalances: [
          { accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 100 },
          { accountIndex: 2, mint: MINT_B, owner: WALLET, uiAmount: 5000 },
        ],
      }),
      WALLET,
    );
    expect(result!.mint).toBe(MINT_B);
    expect(result!.tokenAmount).toBe(5000);
  });
});

// ---------------------------------------------------------------------------
// createRpcWalletWatcher
// ---------------------------------------------------------------------------

/** A fake deps that serves canned signatures + transactions. */
function fakeDeps(
  sigsByAddress: Record<string, SignatureInfo[]>,
  txBySig: Record<string, NormalizedTx | null>,
): WalletWatcherDeps & { sigCalls: { address: string; until: string | undefined }[] } {
  const sigCalls: { address: string; until: string | undefined }[] = [];
  return {
    sigCalls,
    async getSignaturesForAddress(address, { until }) {
      sigCalls.push({ address, until });
      const all = sigsByAddress[address] ?? [];
      if (until === undefined) return all;
      const idx = all.findIndex((s) => s.signature === until);
      return idx === -1 ? all : all.slice(0, idx); // newer-than-until
    },
    async getNormalizedTransaction(signature) {
      return txBySig[signature] ?? null;
    },
  };
}

function buyTx(signature: string): NormalizedTx {
  return tx({
    signature,
    preBalances: [10 * LAMPORTS, 0],
    postBalances: [9 * LAMPORTS, 0],
    postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiAmount: 1000 }],
  });
}

describe('createRpcWalletWatcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('seeds the cursor on first poll and emits nothing (no history replay)', async () => {
    const deps = fakeDeps(
      { [WALLET]: [{ signature: 'sig-2', err: null, blockTime: 2 }] },
      { 'sig-2': buyTx('sig-2') },
    );
    const trades: WalletTradeEvent[] = [];
    const watcher = createRpcWalletWatcher({ deps, watchedWallets: [WALLET], onTrade: (e) => trades.push(e) });

    await watcher.pollOnce();
    expect(trades).toHaveLength(0); // first poll only seeds the cursor
  });

  it('emits a hit for a new trade after the seed poll', async () => {
    // One watcher, two polls, with the signature list growing between them.
    const growing: SignatureInfo[] = [{ signature: 'sig-1', err: null, blockTime: 1 }];
    const deps = fakeDeps(
      { [WALLET]: growing },
      { 'sig-1': buyTx('sig-1'), 'sig-2': buyTx('sig-2') },
    );
    const trades: WalletTradeEvent[] = [];
    const watcher = createRpcWalletWatcher({
      deps,
      watchedWallets: [WALLET],
      onTrade: (e) => trades.push(e),
      now: () => 4242,
    });

    await watcher.pollOnce(); // seed at sig-1
    growing.unshift({ signature: 'sig-2', err: null, blockTime: 2 }); // a new trade lands
    await watcher.pollOnce();

    expect(trades).toHaveLength(1);
    expect(trades[0]!.raw.signature).toBe('sig-2');
    expect(trades[0]!.address).toBe(WALLET);
    expect(trades[0]!.receivedAt).toBe(4242);
  });

  it('skips failed signatures without fetching their tx', async () => {
    const growing: SignatureInfo[] = [{ signature: 'sig-1', err: null, blockTime: 1 }];
    const deps = fakeDeps({ [WALLET]: growing }, { 'sig-1': buyTx('sig-1'), 'sig-bad': buyTx('sig-bad') });
    const spy = vi.spyOn(deps, 'getNormalizedTransaction');
    const trades: WalletTradeEvent[] = [];
    const watcher = createRpcWalletWatcher({ deps, watchedWallets: [WALLET], onTrade: (e) => trades.push(e) });

    await watcher.pollOnce(); // seed
    growing.unshift({ signature: 'sig-bad', err: { e: 1 }, blockTime: 2 });
    await watcher.pollOnce();

    expect(trades).toHaveLength(0);
    expect(spy).not.toHaveBeenCalledWith('sig-bad');
  });

  it('makes no RPC calls when nothing is watched', async () => {
    const deps = fakeDeps({}, {});
    const watcher = createRpcWalletWatcher({ deps, onTrade: () => {} });
    await watcher.pollOnce();
    expect(deps.sigCalls).toHaveLength(0);
  });

  it('reports poll errors via onError and keeps going', async () => {
    const deps: WalletWatcherDeps = {
      getSignaturesForAddress: vi.fn().mockRejectedValue(new Error('rpc down')),
      getNormalizedTransaction: vi.fn().mockResolvedValue(null),
    };
    const errors: Error[] = [];
    const watcher = createRpcWalletWatcher({
      deps,
      watchedWallets: [WALLET],
      onTrade: () => {},
      onError: (e) => errors.push(e),
    });
    await watcher.pollOnce();
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toBe('rpc down');
  });

  it('watch/unwatch updates the watched set and clears cursor state', () => {
    const deps = fakeDeps({}, {});
    const watcher = createRpcWalletWatcher({ deps, onTrade: () => {} });
    watcher.watchWallets([WALLET, '']); // empty ignored
    expect(watcher.watched()).toEqual([WALLET]);
    watcher.watchWallets([WALLET]); // idempotent
    expect(watcher.watched()).toEqual([WALLET]);
    watcher.unwatchWallets([WALLET]);
    expect(watcher.watched()).toEqual([]);
  });

  it('a re-added wallet re-seeds (does not replay history)', async () => {
    const sigs: SignatureInfo[] = [{ signature: 'sig-9', err: null, blockTime: 9 }];
    const deps = fakeDeps({ [WALLET]: sigs }, { 'sig-9': buyTx('sig-9') });
    const trades: WalletTradeEvent[] = [];
    const watcher = createRpcWalletWatcher({ deps, watchedWallets: [WALLET], onTrade: (e) => trades.push(e) });
    await watcher.pollOnce(); // seed
    watcher.unwatchWallets([WALLET]);
    watcher.watchWallets([WALLET]);
    await watcher.pollOnce(); // re-seed, still no emit
    expect(trades).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// walletHitFromTrade
// ---------------------------------------------------------------------------

describe('walletHitFromTrade', () => {
  const wallet: TrackedWallet = {
    address: WALLET,
    label: 'Ansem',
    category: 'influencer',
    twitter: 'blknoiz06',
    notes: null,
    addedAt: 1,
  };

  function evt(): WalletTradeEvent {
    return {
      address: WALLET,
      raw: {
        txType: 'buy',
        mint: MINT,
        traderPublicKey: WALLET,
        solAmount: 9.5,
        tokenAmount: 1_000_000,
        signature: 'sig-1',
      },
      receivedAt: 4242,
    };
  }

  it('projects a trade into a hit using the wallet label', () => {
    const hit = walletHitFromTrade(evt(), wallet, () => 'fixed-id');
    expect(hit).toEqual({
      id: 'fixed-id',
      address: WALLET,
      label: 'Ansem',
      mint: MINT,
      tokenName: null,
      tokenSymbol: null,
      side: 'buy',
      amountSol: 9.5,
      tokenAmount: 1_000_000,
      marketCapSol: null,
      txSignature: 'sig-1',
      at: 4242,
    });
  });

  it('carries optional name/symbol/marketCap when present', () => {
    const e = evt();
    e.raw.name = ' Doge Killer ';
    e.raw.symbol = ' DOGEK ';
    e.raw.marketCapSol = 64;
    const hit = walletHitFromTrade(e, wallet, () => 'id');
    expect(hit.tokenName).toBe('Doge Killer');
    expect(hit.tokenSymbol).toBe('DOGEK');
    expect(hit.marketCapSol).toBe(64);
  });
});
