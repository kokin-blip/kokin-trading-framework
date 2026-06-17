import { describe, expect, it, vi } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';

// Mock only the spl-token parsing helpers; keep the real program ids and enums.
// The fake connection supplies account bytes; unpackMint is stubbed per test.
vi.mock('@solana/spl-token', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@solana/spl-token')>();
  return {
    ...actual,
    unpackMint: vi.fn(),
    getTransferHook: vi.fn(() => null),
    getPermanentDelegate: vi.fn(() => null),
    getDefaultAccountState: vi.fn(() => null),
  };
});

import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getTransferHook,
  unpackMint,
  type Mint,
} from '@solana/spl-token';
import { createRpcClientFromConnection } from '../src/core/rpc';

const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SYS = '11111111111111111111111111111111';

function fakeConnection(methods: Record<string, unknown>): Connection {
  return methods as unknown as Connection;
}

function accountOwnedBy(owner: PublicKey) {
  return { owner, lamports: 1, data: Buffer.alloc(0), executable: false, rentEpoch: 0 };
}

function mintFixture(over: Partial<Mint> = {}): Mint {
  return {
    address: new PublicKey(MINT),
    mintAuthority: null,
    supply: 1000n,
    decimals: 6,
    isInitialized: true,
    freezeAuthority: null,
    tlvData: Buffer.alloc(0),
    ...over,
  } as unknown as Mint;
}

describe('rpc client wrapper', () => {
  it('maps a classic SPL mint — authorities to base58/null, supply to a string', async () => {
    vi.mocked(unpackMint).mockReturnValue(
      mintFixture({ mintAuthority: new PublicKey(SYS), supply: 1_000_000n }),
    );
    const conn = fakeConnection({
      getAccountInfo: vi.fn(async () => accountOwnedBy(TOKEN_PROGRAM_ID)),
    });

    const info = await createRpcClientFromConnection(conn).getMintInfo(MINT);

    expect(info).toEqual({
      mint: MINT,
      decimals: 6,
      supply: '1000000',
      mintAuthority: new PublicKey(SYS).toBase58(),
      freezeAuthority: null,
      isInitialized: true,
      tokenProgram: 'token',
      riskyExtensions: [],
    });
  });

  it('flags risky Token-2022 extensions (transfer hook)', async () => {
    vi.mocked(unpackMint).mockReturnValue(mintFixture());
    vi.mocked(getTransferHook).mockReturnValueOnce({} as never);
    const conn = fakeConnection({
      getAccountInfo: vi.fn(async () => accountOwnedBy(TOKEN_2022_PROGRAM_ID)),
    });

    const info = await createRpcClientFromConnection(conn).getMintInfo(MINT);

    expect(info.tokenProgram).toBe('token-2022');
    expect(info.riskyExtensions).toContain('transfer_hook');
  });

  it('throws when the mint account is missing', async () => {
    const conn = fakeConnection({ getAccountInfo: vi.fn(async () => null) });
    await expect(createRpcClientFromConnection(conn).getMintInfo(MINT)).rejects.toThrow(
      'not found',
    );
  });

  it('returns a capped, normalized holder list', async () => {
    const getTokenLargestAccounts = vi.fn().mockResolvedValue({
      context: { slot: 1 },
      value: [
        { address: new PublicKey(MINT), amount: '500', decimals: 6, uiAmount: 5e-4 },
        { address: new PublicKey(SYS), amount: '100', decimals: 6, uiAmount: 1e-4 },
      ],
    });

    const holders = await createRpcClientFromConnection(
      fakeConnection({ getTokenLargestAccounts }),
    ).getTokenHolders(MINT, 1);

    expect(getTokenLargestAccounts).toHaveBeenCalledOnce();
    expect(holders).toHaveLength(1);
    expect(holders[0]).toEqual({ address: MINT, amount: '500', uiAmount: 5e-4 });
  });

  it('passes through a raw account fetch', async () => {
    const getAccountInfo = vi.fn().mockResolvedValue(accountOwnedBy(new PublicKey(SYS)));
    const res = await createRpcClientFromConnection(
      fakeConnection({ getAccountInfo }),
    ).getAccountInfo(MINT);
    expect(res?.lamports).toBe(1);
  });
});
