import { describe, expect, it } from 'vitest';
import { detectChain, fetchWalletBalance, walletLot } from '../src/core/market/wallet-account';
import type { HttpClient, HttpResult } from '../src/core/http';

const NOW = 1_700_000_000_000;

const BTC_ADDR = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'; // genesis coinbase
const ETH_ADDR = '0x742d35Cc6634C0532925a3b844Bc454e4438f44e';
const SOL_ADDR = 'So11111111111111111111111111111111111111112';

/** Fake HttpClient: route GET by URL fragment, POST by JSON-RPC method. */
function fakeHttp(opts: {
  get?: Record<string, unknown>;
  post?: Record<string, unknown>;
  fail?: boolean;
}): HttpClient {
  const ok = <T>(data: unknown): Promise<HttpResult<T>> =>
    Promise.resolve(
      opts.fail
        ? { ok: false, status: 500, reason: 'http', retried: 0 }
        : { ok: true, data: data as T, status: 200 },
    );
  return {
    getJson<T>(url: string): Promise<HttpResult<T>> {
      for (const [frag, data] of Object.entries(opts.get ?? {})) {
        if (url.includes(frag)) return ok<T>(data);
      }
      return Promise.resolve({ ok: false, status: 404, reason: 'http', retried: 0 });
    },
    postJson<T>(_url: string, body: unknown): Promise<HttpResult<T>> {
      const method = (body as { method?: string }).method ?? '';
      const data = (opts.post ?? {})[method];
      return data !== undefined
        ? ok<T>(data)
        : Promise.resolve({ ok: false, status: 404, reason: 'http', retried: 0 });
    },
  };
}

describe('detectChain', () => {
  it('identifies each chain from address shape', () => {
    expect(detectChain(ETH_ADDR)).toBe('ethereum');
    expect(detectChain('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe('bitcoin');
    expect(detectChain(BTC_ADDR)).toBe('bitcoin');
    expect(detectChain(SOL_ADDR)).toBe('solana');
    expect(detectChain('not an address')).toBeNull();
  });
});

describe('fetchWalletBalance', () => {
  it('reads BTC balance from blockstream (sats → BTC)', async () => {
    const http = fakeHttp({ get: { '/address/': { chain_stats: { funded_txo_sum: 150_000_000, spent_txo_sum: 50_000_000 } } } });
    expect(await fetchWalletBalance(http, 'bitcoin', BTC_ADDR)).toBeCloseTo(1, 8); // 1.0 BTC
  });

  it('reads ETH balance via JSON-RPC (hex wei → ETH)', async () => {
    // 1 ETH = 0xde0b6b3a7640000 wei
    const http = fakeHttp({ post: { eth_getBalance: { result: '0xde0b6b3a7640000' } } });
    expect(await fetchWalletBalance(http, 'ethereum', ETH_ADDR)).toBeCloseTo(1, 9);
  });

  it('reads SOL balance via JSON-RPC (lamports → SOL)', async () => {
    const http = fakeHttp({ post: { getBalance: { result: { value: 2_500_000_000 } } } });
    expect(await fetchWalletBalance(http, 'solana', SOL_ADDR)).toBeCloseTo(2.5, 9);
  });

  it('returns null on a failed read (degrade-safe)', async () => {
    const http = fakeHttp({ get: { '/address/': {} }, fail: true });
    expect(await fetchWalletBalance(http, 'bitcoin', BTC_ADDR)).toBeNull();
  });
});

describe('walletLot', () => {
  it('projects a balance into an onchain TaxLot with no cost basis', () => {
    const lot = walletLot('ethereum', ETH_ADDR, 1.5, NOW);
    expect(lot.asset.id).toBe('ETH');
    expect(lot.asset.coingeckoId).toBe('ethereum');
    expect(lot.asset.coinbaseProductId).toBe('ETH-USD');
    expect(lot.quantity).toBe(1.5);
    expect(lot.remaining).toBe(1.5);
    expect(lot.costUsd).toBe(0);
    expect(lot.source).toBe('onchain');
    expect(lot.externalId).toBe(`wallet:ethereum:${ETH_ADDR}`);
  });
});
