/**
 * Tracked "famous person" wallets and the trade events they generate.
 *
 * The user curates a watchlist of notable Solana wallets (influencers, whales,
 * known insiders, project teams). When one of them buys or sells a pump.fun
 * token, the live feed emits a {@link WalletHit} — an early, informational
 * signal of where notable money is moving. Like every other module this is a
 * thin projection of these source-of-truth types (CLAUDE.md §2): every value
 * the dashboard shows for a tracked wallet is a field here.
 *
 * This is a *context layer*, not an automation trigger — a tracked wallet
 * buying is a reason to look, never an instruction to trade.
 */

/** Why a wallet is worth watching. Drives grouping/colour in the UI. */
export type WalletCategory =
  | 'influencer' // KOL / public caller
  | 'whale' // large-size trader
  | 'insider' // historically early / well-connected
  | 'project' // a team / treasury / launchpad wallet
  | 'politician' // reserved for the future CapitolTrades layer
  | 'other';

/** One curated wallet on the watchlist. */
export interface TrackedWallet {
  /** Solana wallet public key (base58). The stable identity. */
  address: string;
  /** Human label shown everywhere, e.g. "Ansem". The display source of truth. */
  label: string;
  /** Why it's tracked. */
  category: WalletCategory;
  /** X/Twitter handle without the leading `@`, or null. */
  twitter: string | null;
  /** Freeform user note, or null. */
  notes: string | null;
  /** Unix ms the wallet was added to the watchlist. */
  addedAt: number;
}

/** Direction of a tracked-wallet trade. */
export type WalletTradeSide = 'buy' | 'sell';

/**
 * A recorded trade by a tracked wallet — the headline dashboard event.
 *
 * Denormalizes the wallet's `label` at capture time so a hit renders correctly
 * (and historically) even if the wallet is later relabeled or removed.
 */
export interface WalletHit {
  /** Unique id (uuid). */
  id: string;
  /** The tracked wallet's address. */
  address: string;
  /** The tracked wallet's label at the time of the hit. */
  label: string;
  /** Mint the wallet traded. */
  mint: string;
  /** Token name if the feed carried it, else null. */
  tokenName: string | null;
  /** Token symbol if the feed carried it, else null. */
  tokenSymbol: string | null;
  /** buy or sell. */
  side: WalletTradeSide;
  /** SOL spent (buy) or received (sell) on this trade. */
  amountSol: number;
  /** Raw token amount moved, or null if absent. */
  tokenAmount: number | null;
  /** Token market cap in SOL at trade time, or null. */
  marketCapSol: number | null;
  /** On-chain signature, or null. */
  txSignature: string | null;
  /** Unix ms the trade was observed. */
  at: number;
}
