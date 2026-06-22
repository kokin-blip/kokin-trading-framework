import { randomUUID } from 'node:crypto';
import type { WalletTradeEvent } from './wallet-watcher';
import type { TrackedWallet, WalletHit } from '../types/wallet';

/**
 * Project a {@link WalletTradeEvent} (from the on-chain wallet watcher) into a
 * {@link WalletHit}, stamping the tracked wallet's label for display. Pure;
 * `generateId` is injectable so callers/tests stay deterministic.
 *
 * The watcher's {@link parseWalletTrade} already guarantees a valid buy/sell
 * with a mint and amounts, so this is a straight projection. Fields the chain
 * can't supply (`marketCapSol`, `name`, `symbol`, `signature`) degrade to `null`
 * so the UI can tell "unknown" apart from a real zero.
 */
export function walletHitFromTrade(
  event: WalletTradeEvent,
  wallet: TrackedWallet,
  generateId: () => string = randomUUID,
): WalletHit {
  const { raw } = event;
  return {
    id: generateId(),
    address: wallet.address,
    label: wallet.label,
    mint: raw.mint,
    tokenName: raw.name?.trim() || null,
    tokenSymbol: raw.symbol?.trim() || null,
    side: raw.txType,
    amountSol: raw.solAmount,
    tokenAmount: raw.tokenAmount,
    marketCapSol: typeof raw.marketCapSol === 'number' ? raw.marketCapSol : null,
    txSignature: raw.signature ?? null,
    at: event.receivedAt,
  };
}
