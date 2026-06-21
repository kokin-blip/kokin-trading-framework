import { describe, expect, it, afterEach, vi } from 'vitest';
import { getRpcClient, createRpcClient, clearRpcRegistry, createRpcClientFromConnection } from '../src/core/rpc';
import { Connection, PublicKey } from '@solana/web3.js';

afterEach(() => {
  clearRpcRegistry();
  vi.restoreAllMocks();
});

describe('getRpcClient singleton', () => {
  it('returns the same instance for the same URL and commitment', () => {
    const a = getRpcClient('https://rpc.example.com', 'confirmed');
    const b = getRpcClient('https://rpc.example.com', 'confirmed');
    expect(a).toBe(b);
  });

  it('returns different instances for different commitments', () => {
    const a = getRpcClient('https://rpc.example.com', 'confirmed');
    const b = getRpcClient('https://rpc.example.com', 'finalized');
    expect(a).not.toBe(b);
  });

  it('returns different instances for different URLs', () => {
    const a = getRpcClient('https://rpc-a.example.com');
    const b = getRpcClient('https://rpc-b.example.com');
    expect(a).not.toBe(b);
  });

  it('clearRpcRegistry causes new instance on next call', () => {
    const a = getRpcClient('https://rpc.example.com');
    clearRpcRegistry();
    const b = getRpcClient('https://rpc.example.com');
    expect(a).not.toBe(b);
  });

  it('createRpcClient always returns a fresh instance (backward compat)', () => {
    const a = createRpcClient('https://rpc.example.com');
    const b = createRpcClient('https://rpc.example.com');
    expect(a).not.toBe(b);
  });
});

describe('getMultipleAccounts', () => {
  it('returns null for missing accounts and mapped results for present ones', async () => {
    const fakeAccount = { data: Buffer.alloc(0), executable: false, lamports: 0, owner: PublicKey.default, rentEpoch: 0 };
    const fakeConnection = {
      getMultipleAccountsInfo: vi.fn(async () => [fakeAccount, null, fakeAccount]),
    } as unknown as Connection;

    const client = createRpcClientFromConnection(fakeConnection);
    // Use valid base58 public keys.
    const addr = (i: number) => { const b = Buffer.alloc(32); b.writeUInt32BE(i, 28); return new PublicKey(b).toBase58(); };
    const results = await client.getMultipleAccounts([addr(1), addr(2), addr(3)]);

    expect(results).toHaveLength(3);
    expect(results[0]).not.toBeNull();
    expect(results[1]).toBeNull();
    expect(results[2]).not.toBeNull();
  });

  it('chunks batches of more than 100 into sequential calls', async () => {
    const fakeConnection = {
      getMultipleAccountsInfo: vi.fn(async (keys: PublicKey[]) =>
        Array<null>(keys.length).fill(null),
      ),
    } as unknown as Connection;

    const client = createRpcClientFromConnection(fakeConnection);
    // Build 150 valid base58 public keys by writing an index into a 32-byte buffer.
    const addresses = Array.from({ length: 150 }, (_, i) => {
      const buf = Buffer.alloc(32);
      buf.writeUInt32BE(i + 1, 28);
      return new PublicKey(buf).toBase58();
    });

    await client.getMultipleAccounts(addresses);

    expect(fakeConnection.getMultipleAccountsInfo).toHaveBeenCalledTimes(2);
    const firstCall = (fakeConnection.getMultipleAccountsInfo as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as PublicKey[];
    const secondCall = (fakeConnection.getMultipleAccountsInfo as ReturnType<typeof vi.fn>).mock.calls[1]?.[0] as PublicKey[];
    expect(firstCall).toHaveLength(100);
    expect(secondCall).toHaveLength(50);
  });

  it('returns empty array for empty input', async () => {
    const fakeConnection = {
      getMultipleAccountsInfo: vi.fn(),
    } as unknown as Connection;
    const client = createRpcClientFromConnection(fakeConnection);
    const results = await client.getMultipleAccounts([]);
    expect(results).toEqual([]);
    expect(fakeConnection.getMultipleAccountsInfo).not.toHaveBeenCalled();
  });
});
