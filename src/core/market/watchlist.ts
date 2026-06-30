/**
 * Watchlist — read-only tracking of *other people's* public wallets (notably US
 * politicians / public figures and government entities), separate from the
 * user's own holdings: these are never imported into the lot ledger.
 *
 * Attribution is the hard part. There is no authoritative public registry of
 * "politician wallets"; the credible attributions come from on-chain forensics
 * firms (e.g. Arkham) cross-referenced with disclosures. So every entry here is
 * flagged `verified: false` ("publicly reported, not confirmed by us") and
 * carries a `sourceUrl`. The seed list is intentionally tiny and includes only
 * addresses with strong public reporting; users curate the rest themselves.
 */

import { detectChain, type WalletChain } from './wallet-account';

export type WatchCategory = 'politician' | 'government' | 'other';

/** One watched public wallet. `seed` entries ship with the app and aren't removable. */
export interface WatchEntry {
  id: string;
  label: string;
  category: WatchCategory;
  chain: WalletChain;
  address: string;
  /** Reporting that attributes this address — always present for seed entries. */
  sourceUrl: string | null;
  /** Plain-English context on the attribution. */
  note: string | null;
  /** We do NOT independently confirm attributions; seeds are reported, not proven. */
  verified: boolean;
  /** True for built-in seed entries (not user-added, not removable). */
  seed: boolean;
}

/** A user-supplied watch entry (chain auto-detected from the address when omitted). */
export interface WatchEntryInput {
  label: string;
  category?: WatchCategory;
  address: string;
  chain?: WalletChain;
  sourceUrl?: string;
  note?: string;
}

/**
 * The built-in seed list — ONLY addresses with strong public reporting, each
 * cited. Balances may have since moved; this is about *who* an address is, not
 * its current value. Kept deliberately small and clearly "reported, unverified".
 */
export const SEED_WATCHLIST: WatchEntry[] = [
  {
    id: 'seed-trump-eth',
    label: 'Donald Trump (reported)',
    category: 'politician',
    chain: 'ethereum',
    address: '0x94845333028B1204Fbe14E1278Fd4Adde46B22ce',
    sourceUrl:
      'https://www.theblock.co/post/296847/crypto-wallet-linked-to-donald-trump-hits-10-million-in-value-arkham',
    note: "Arkham-attributed wallet receiving Trump NFT-card royalties; its balance has matched Trump's FEC disclosures. Attribution by Arkham, not confirmed by us.",
    verified: false,
    seed: true,
  },
  {
    id: 'seed-usg-btc-silkroad',
    label: 'U.S. Government (Silk Road seizure)',
    category: 'government',
    chain: 'bitcoin',
    address: 'bc1qlap8hkt9genaljz5nt2zlehhudx63zlahr2zek',
    sourceUrl:
      'https://www.theblock.co/post/308099/us-government-associated-crypto-wallet-transfers-2-billion-of-doj-seized-bitcoin-arkham-data',
    note: 'A DOJ-seized Silk Road BTC tranche tracked by Arkham. Funds from these addresses have since been moved.',
    verified: false,
    seed: true,
  },
];

/**
 * Validate a user-supplied entry into a {@link WatchEntry} (or `null`). The chain
 * is taken from the input when valid, else detected from the address; an address
 * we can't classify is rejected. New entries are always `seed:false`,
 * `verified:false`.
 */
export function sanitizeWatchEntry(input: WatchEntryInput, id: string): WatchEntry | null {
  if (!input || typeof input !== 'object') return null;
  const address = typeof input.address === 'string' ? input.address.trim() : '';
  if (!address) return null;
  const chain =
    input.chain === 'bitcoin' || input.chain === 'ethereum' || input.chain === 'solana'
      ? input.chain
      : detectChain(address);
  if (!chain) return null;
  const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim() : address;
  const category: WatchCategory =
    input.category === 'politician' || input.category === 'government' || input.category === 'other'
      ? input.category
      : 'other';
  return {
    id,
    label: label.slice(0, 80),
    category,
    chain,
    address,
    sourceUrl: typeof input.sourceUrl === 'string' && input.sourceUrl.trim() ? input.sourceUrl.trim().slice(0, 300) : null,
    note: typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null,
    verified: false,
    seed: false,
  };
}
