import { describe, expect, it, vi } from 'vitest';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import type { Mint } from '@solana/spl-token';

// Mock only spl-token's getMint; @solana/web3.js (PublicKey) stays real so address
// normalization is exercised for real. The connection itself is faked per test, so
// these are deterministic and never touch the network.
vi.mock('@solana/spl-token', () => ({ getMint: vi.fn() }));
import { getMint } from '@solana/spl-token';
import { createRpcClientFromConnection } from '../src/core/rpc';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SYS = '11111111111111111111111111111111';

function fakeConnection(methods: Record<string, unknown>): Connection {
  return methods as unknown as Connection;
}

describe('rpc client wrapper', () => {
  it('normalizes mint info — authorities to base58/null, supply to a string', async () => {
    const authority = new PublicKey(SYS);
    vi.mocked(getMint).mockResolvedValue({
      address: new PublicKey(USDC),
      mintAuthority: authority,
      supply: 1_000_000_000n,
      decimals: 6,
      isInitialized: true,
      freezeAuthority: null,
      tlvData: Buffer.alloc(0),
    } as unknown as Mint);

    const client = createRpcClientFromConnection(fakeConnection({}));
    const info = await client.getMintInfo(USDC);

    expect(info).toEqual({
      mint: USDC,
      decimals: 6,
      supply: '1000000000',
      mintAuthority: authority.toBase58(),
      freezeAuthority: null,
      isInitialized: true,
    });
  });

  it('returns a capped, normalized holder list', async () => {
    const getTokenLargestAccounts = vi.fn().mockResolvedValue({
      context: { slot: 1 },
      value: [
        { address: new PublicKey(USDC), amount: '500', decimals: 6, uiAmount: 5e-4 },
        { address: new PublicKey(SYS), amount: '100', decimals: 6, uiAmount: 1e-4 },
      ],
    });
    const client = createRpcClientFromConnection(fakeConnection({ getTokenLargestAccounts }));

    const holders = await client.getTokenHolders(USDC, 1);

    expect(getTokenLargestAccounts).toHaveBeenCalledOnce();
    expect(holders).toHaveLength(1); // capped at the limit
    expect(holders[0]).toEqual({ address: USDC, amount: '500', uiAmount: 5e-4 });
  });

  it('passes through a raw account fetch', async () => {
    const account = {
      lamports: 42,
      data: Buffer.alloc(0),
      owner: new PublicKey(SYS),
      executable: false,
      rentEpoch: 0,
    };
    const getAccountInfo = vi.fn().mockResolvedValue(account);
    const client = createRpcClientFromConnection(fakeConnection({ getAccountInfo }));

    const res = await client.getAccountInfo(USDC);

    expect(getAccountInfo).toHaveBeenCalledOnce();
    expect(res?.lamports).toBe(42);
  });
});
