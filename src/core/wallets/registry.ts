/**
 * Curated wallet registry — a starter watchlist the user can one-click track.
 *
 * The first cohort is the **politician / political-crypto** layer the dashboard
 * surfaces (BUILD_PLAN: the `politician` `WalletCategory` was reserved for this).
 *
 * ## Why most entries carry no `address`
 * Unlike US congressional *securities* disclosures (the STOCK Act, surfaced by
 * sites like CapitolTrades — which now include crypto *assets* but at the
 * ticker/asset level, **never an on-chain wallet address**), politicians do not
 * disclose Solana wallet addresses. The wallets that public-figure crypto
 * ventures *do* have on-chain are documented by entity-labelling services
 * (Arkham et al.), not by any official, machine-readable, verifiable feed.
 *
 * So this registry never ships a guessed base58 address into a financial tool.
 * Each entry is a *lead*: a label, X handle, and a `source` to verify against.
 * When a wallet is independently confirmed, fill its `address` (and flip
 * `verified`); until then the UI links out to the source so the user can find
 * and paste the address themselves. `verified` is the user's signal, not ours —
 * an entry being listed here is never an endorsement that an address is correct.
 */

import type { WalletCategory } from '../types/wallet';

/** A suggested wallet the user can add to their watchlist with one click. */
export interface CuratedWallet {
  /** Display label, e.g. "World Liberty Financial". */
  label: string;
  /** Why it's grouped this way. */
  category: WalletCategory;
  /** Base58 Solana address when independently verified, else null. */
  address: string | null;
  /** X/Twitter handle without the leading `@`, or null. */
  twitter: string | null;
  /** A URL to verify the entity / find its on-chain wallet. */
  source: string;
  /** One-line context shown under the label. */
  note: string;
  /** True only when `address` has been confirmed against a reputable source. */
  verified: boolean;
}

/**
 * Documented political / public-figure crypto entities with a Solana presence.
 * Addresses are intentionally `null` (see file header) — these are verification
 * leads, not ready-to-trust wallets.
 */
export const POLITICIAN_WALLETS: CuratedWallet[] = [
  {
    label: 'Official Trump (TRUMP)',
    category: 'politician',
    address: null,
    twitter: 'GetTrumpMemes',
    source: 'https://intel.arkm.com/explorer/token/official-trump',
    note: 'OFFICIAL TRUMP memecoin team/treasury — track via Arkham entity labels.',
    verified: false,
  },
  {
    label: 'Melania (MELANIA)',
    category: 'politician',
    address: null,
    twitter: 'MELANIATRUMP',
    source: 'https://intel.arkm.com/explorer/token/melania-meme',
    note: 'MELANIA memecoin, launched by MKT World LLC.',
    verified: false,
  },
  {
    label: 'World Liberty Financial',
    category: 'politician',
    address: null,
    twitter: 'worldlibertyfi',
    source: 'https://info.arkm.com/research/world-liberty-financial-wlfi-trump-tokenomics-stablecoin-products',
    note: 'Trump-family DeFi venture; USD1 stablecoin is live on Solana.',
    verified: false,
  },
];

/**
 * Smart-money leads. Top Solana memecoin traders churn and get burned, so a
 * hardcoded address list would be stale (and unverifiable) within days — exactly
 * what §8 warns against. Instead these point at the live, free leaderboards
 * where you can copy a *current* top wallet's address; paste it via Manage
 * (category Whale/Insider) and the copy strategy follows it while the
 * smart-money leaderboard ranks it by the realized P&L it actually earns here.
 */
export const SMART_MONEY_WALLETS: CuratedWallet[] = [
  {
    label: 'Kolscan — top traders',
    category: 'whale',
    address: null,
    twitter: null,
    source: 'https://kolscan.io/',
    note: 'Free live leaderboard of Solana traders ranked by realized P&L.',
    verified: false,
  },
  {
    label: 'GMGN — smart money',
    category: 'insider',
    address: null,
    twitter: null,
    source: 'https://gmgn.ai/',
    note: 'Wallets labelled KOL / whale / smart-money by PnL + trade history.',
    verified: false,
  },
  {
    label: 'Dune — profitable wallets',
    category: 'whale',
    address: null,
    twitter: null,
    source: 'https://dune.com/maditim/solmemecoinstradewallets',
    note: 'Community Dune board of profitable Solana memecoin wallets.',
    verified: false,
  },
];

/** All curated suggestions (politician + smart-money leads), for the UI. */
export const CURATED_WALLETS: CuratedWallet[] = [...POLITICIAN_WALLETS, ...SMART_MONEY_WALLETS];
