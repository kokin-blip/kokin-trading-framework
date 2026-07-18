/** Reserved id for the wallet that owns the app's pre-existing (pre-multi-wallet) data. */
export const MAIN_WALLET_ID = 'main';

export type WalletIcon = 'wallet' | 'star' | 'shield' | 'rocket' | 'leaf' | 'diamond';

export const WALLET_ICONS: readonly WalletIcon[] = [
  'wallet',
  'star',
  'shield',
  'rocket',
  'leaf',
  'diamond',
];

/** Same palette idiom as TargetSetupModal's allocation swatches, for visual consistency. */
export const WALLET_COLORS: readonly string[] = [
  '#60a5fa',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#a78bfa',
  '#f87171',
  '#22d3ee',
  '#c084fc',
];

const DEFAULT_ICON: WalletIcon = 'wallet';
const DEFAULT_COLOR: string = WALLET_COLORS[0] ?? '#60a5fa';
const MAX_NAME_LENGTH = 40;

/** One named wallet profile in the manifest — metadata only, never the ledger data itself. */
export interface WalletProfileRecord {
  id: string;
  name: string;
  color: string;
  icon: WalletIcon;
  /** Filename (not a full path) of this wallet's SQLite db, resolved against userData. */
  dbFilename: string;
  createdAt: number;
  lastOpenedAt: number;
  /** Display order in the switcher; lower sorts first. */
  order: number;
  /** Non-secret hashes used to prevent one Coinbase connection being assigned twice. */
  coinbaseKeyFingerprint?: string;
  coinbasePortfolioFingerprint?: string;
}

/** The root registry of all wallets, stored outside any individual wallet's db. */
export interface WalletManifest {
  version: 1;
  activeWalletId: string;
  wallets: WalletProfileRecord[];
}

/** Trim, collapse whitespace, cap length, and fall back to a default for an empty/invalid name. */
export function sanitizeWalletName(raw: unknown): string {
  const collapsed = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  const truncated = collapsed.slice(0, MAX_NAME_LENGTH);
  return truncated.length > 0 ? truncated : 'Wallet';
}

/** Pick the least-used palette color so new wallets default to visually distinct colors. */
export function nextWalletColor(existing: readonly WalletProfileRecord[]): string {
  const counts = new Map<string, number>(WALLET_COLORS.map((c) => [c, 0]));
  for (const w of existing) {
    counts.set(w.color, (counts.get(w.color) ?? 0) + 1);
  }
  let best: string = DEFAULT_COLOR;
  let bestCount = Infinity;
  for (const color of WALLET_COLORS) {
    const count = counts.get(color) ?? 0;
    if (count < bestCount) {
      best = color;
      bestCount = count;
    }
  }
  return best;
}

/** The db filename a (non-legacy) wallet id resolves to, joined against userData at the call site. */
export function dbFilenameForWallet(id: string): string {
  return `wallet-${id}.db`;
}

/** Generate an id for a new wallet. Uses globalThis.crypto — core files are bundled into the
 * renderer too, and `node:crypto` breaks under vite's browser externalization there. */
function newWalletId(): string {
  return globalThis.crypto.randomUUID();
}

/** The manifest created the first time the app boots under the multi-wallet system: a single
 * "Main Wallet" entry pointing at the existing (pre-multi-wallet) db file, unmoved and uncopied. */
export function buildDefaultManifest(legacyDbFilename: string): WalletManifest {
  const now = Date.now();
  const main: WalletProfileRecord = {
    id: MAIN_WALLET_ID,
    name: 'Main Wallet',
    color: DEFAULT_COLOR,
    icon: DEFAULT_ICON,
    dbFilename: legacyDbFilename,
    createdAt: now,
    lastOpenedAt: now,
    order: 0,
  };
  return { version: 1, activeWalletId: MAIN_WALLET_ID, wallets: [main] };
}

export interface CreateWalletInput {
  name: unknown;
  color?: string;
  icon?: WalletIcon;
}

/** Append a new wallet record (not switched to — callers decide whether to activate it). */
export function createWalletRecord(
  manifest: WalletManifest,
  input: CreateWalletInput,
): { manifest: WalletManifest; record: WalletProfileRecord } {
  const now = Date.now();
  const record: WalletProfileRecord = {
    id: newWalletId(),
    name: sanitizeWalletName(input.name),
    color:
      input.color && WALLET_COLORS.includes(input.color)
        ? input.color
        : nextWalletColor(manifest.wallets),
    icon: input.icon && WALLET_ICONS.includes(input.icon) ? input.icon : DEFAULT_ICON,
    dbFilename: '',
    createdAt: now,
    lastOpenedAt: now,
    order: manifest.wallets.length,
  };
  record.dbFilename = dbFilenameForWallet(record.id);
  return { manifest: { ...manifest, wallets: [...manifest.wallets, record] }, record };
}

export interface UpdateWalletInput {
  name?: unknown;
  color?: string;
  icon?: WalletIcon;
}

/** Patch a wallet's display metadata only — never touches dbFilename or any file/secret. */
export function updateWalletRecord(
  manifest: WalletManifest,
  id: string,
  patch: UpdateWalletInput,
): WalletManifest {
  return {
    ...manifest,
    wallets: manifest.wallets.map((w) => {
      if (w.id !== id) return w;
      return {
        ...w,
        name: patch.name !== undefined ? sanitizeWalletName(patch.name) : w.name,
        color: patch.color && WALLET_COLORS.includes(patch.color) ? patch.color : w.color,
        icon: patch.icon && WALLET_ICONS.includes(patch.icon) ? patch.icon : w.icon,
      };
    }),
  };
}

/** Remove a wallet's manifest entry. Does not touch its db file or keychain secrets — callers
 * handle that I/O separately, then call this to drop the registry entry last. */
export function removeWalletRecord(manifest: WalletManifest, id: string): WalletManifest {
  return { ...manifest, wallets: manifest.wallets.filter((w) => w.id !== id) };
}

export interface WalletCoinbaseIdentity {
  keyFingerprint: string;
  portfolioFingerprint: string | null;
}

/** Set or clear the non-secret Coinbase identity registered to one wallet. */
export function setWalletCoinbaseIdentity(
  manifest: WalletManifest,
  id: string,
  identity: WalletCoinbaseIdentity | null,
): WalletManifest {
  return {
    ...manifest,
    wallets: manifest.wallets.map((wallet) => {
      if (wallet.id !== id) return wallet;
      const updated = { ...wallet };
      if (identity) {
        updated.coinbaseKeyFingerprint = identity.keyFingerprint;
        if (identity.portfolioFingerprint) {
          updated.coinbasePortfolioFingerprint = identity.portfolioFingerprint;
        } else {
          delete updated.coinbasePortfolioFingerprint;
        }
      } else {
        delete updated.coinbaseKeyFingerprint;
        delete updated.coinbasePortfolioFingerprint;
      }
      return updated;
    }),
  };
}

/** Find another wallet using either the exact API key or the same Coinbase portfolio. */
export function findWalletWithCoinbaseIdentity(
  manifest: WalletManifest,
  identity: WalletCoinbaseIdentity,
  exceptWalletId: string,
): WalletProfileRecord | null {
  return (
    manifest.wallets.find(
      (wallet) =>
        wallet.id !== exceptWalletId &&
        (wallet.coinbaseKeyFingerprint === identity.keyFingerprint ||
          (identity.portfolioFingerprint !== null &&
            wallet.coinbasePortfolioFingerprint === identity.portfolioFingerprint)),
    ) ?? null
  );
}

/** Record that a wallet was just opened: bumps its lastOpenedAt and sets it as active. */
export function markWalletOpened(manifest: WalletManifest, id: string): WalletManifest {
  const now = Date.now();
  return {
    ...manifest,
    activeWalletId: id,
    wallets: manifest.wallets.map((w) => (w.id === id ? { ...w, lastOpenedAt: now } : w)),
  };
}

/**
 * Reorder wallets per `orderedIds`, which must be a permutation of the manifest's current
 * wallet ids (every existing id present exactly once, no others). Throws on mismatch — this is
 * an internal consistency invariant, not a user-facing validation the caller should recover from.
 */
export function reorderManifest(
  manifest: WalletManifest,
  orderedIds: readonly string[],
): WalletManifest {
  const current = new Set(manifest.wallets.map((w) => w.id));
  const requested = new Set(orderedIds);
  if (
    orderedIds.length !== manifest.wallets.length ||
    requested.size !== orderedIds.length ||
    [...current].some((id) => !requested.has(id))
  ) {
    throw new Error(
      "reorderManifest: orderedIds must be a permutation of the manifest's wallet ids",
    );
  }
  const orderById = new Map(orderedIds.map((id, i) => [id, i]));
  return {
    ...manifest,
    wallets: manifest.wallets.map((w) => ({ ...w, order: orderById.get(w.id) ?? w.order })),
  };
}
