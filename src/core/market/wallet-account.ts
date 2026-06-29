/**
 * On-chain wallet import — reads a public address's NATIVE balance (BTC / ETH /
 * SOL) from free, keyless endpoints and projects it into the lot ledger. Same
 * idea as the Coinbase AccountSource, but read-only public data (no keys, no
 * signing) and no cost basis (we can't know what was paid → costUsd 0).
 *
 * Free/keyless sources (§1A): Bitcoin via blockstream REST, Ethereum/Solana via
 * public JSON-RPC. Token balances (ERC-20/SPL) are deferred (need keyed indexers).
 * Degrade-safe: any failed read returns null and imports nothing.
 */

import type { HttpClient } from '../http';
import type { AssetRef, TaxLot } from '../types';

export type WalletChain = 'bitcoin' | 'ethereum' | 'solana';

export interface TrackedWallet {
  id: string;
  chain: WalletChain;
  address: string;
  label?: string;
}

const BLOCKSTREAM = 'https://blockstream.info/api';
const ETH_RPC = 'https://ethereum-rpc.publicnode.com';
const SOL_RPC = 'https://api.mainnet-beta.solana.com';

/** Native asset metadata per chain (matches the curated majors for pricing). */
const NATIVE: Record<WalletChain, { id: string; name: string; coingeckoId: string }> = {
  bitcoin: { id: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin' },
  ethereum: { id: 'ETH', name: 'Ethereum', coingeckoId: 'ethereum' },
  solana: { id: 'SOL', name: 'Solana', coingeckoId: 'solana' },
};

/** Best-guess the chain from an address shape (used to prefill the UI selector). */
export function detectChain(address: string): WalletChain | null {
  const a = address.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'ethereum';
  if (/^bc1[a-z0-9]{20,}$/i.test(a)) return 'bitcoin';
  if (/^[13][a-km-zA-HJ-NP-Z1-9]{24,34}$/.test(a)) return 'bitcoin'; // legacy P2PKH/P2SH
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return 'solana';
  return null;
}

interface BlockstreamAddr {
  chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
}

/** Native balance for an address, or null on any failure (degrade-safe). */
export async function fetchWalletBalance(
  http: HttpClient,
  chain: WalletChain,
  address: string,
): Promise<number | null> {
  try {
    if (chain === 'bitcoin') {
      const res = await http.getJson<BlockstreamAddr>(`${BLOCKSTREAM}/address/${address}`);
      if (!res.ok) return null;
      const s = res.data.chain_stats;
      const sats = (Number(s?.funded_txo_sum) || 0) - (Number(s?.spent_txo_sum) || 0);
      return sats > 0 ? sats / 1e8 : 0;
    }
    if (!http.postJson) return null;
    if (chain === 'ethereum') {
      const res = await http.postJson<{ result?: unknown }>(ETH_RPC, {
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getBalance',
        params: [address, 'latest'],
      });
      if (!res.ok || typeof res.data.result !== 'string') return null;
      return Number(BigInt(res.data.result)) / 1e18;
    }
    // solana
    const res = await http.postJson<{ result?: { value?: number } }>(SOL_RPC, {
      jsonrpc: '2.0',
      id: 1,
      method: 'getBalance',
      params: [address],
    });
    if (!res.ok) return null;
    const lamports = Number(res.data.result?.value);
    return Number.isFinite(lamports) ? lamports / 1e9 : null;
  } catch {
    return null;
  }
}

/** Project a fetched native balance into an `onchain` TaxLot (no cost basis). */
export function walletLot(
  chain: WalletChain,
  address: string,
  balance: number,
  now: number,
): TaxLot {
  const n = NATIVE[chain];
  const asset: AssetRef = {
    id: n.id,
    symbol: n.id,
    name: n.name,
    coinbaseProductId: `${n.id}-USD`,
    coingeckoId: n.coingeckoId,
  };
  return {
    id: `wallet-${chain}-${address}`,
    asset,
    quantity: balance,
    remaining: balance,
    costUsd: 0,
    acquiredAt: now,
    source: 'onchain',
    externalId: `wallet:${chain}:${address}`,
  };
}
