import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { WalletManifest } from './index';

// Deliberately a separate file from ./index: this module touches node:fs, and core files
// are bundled into the renderer too (renderer components import WALLET_COLORS/WALLET_ICONS
// from ./index for the color/icon pickers). Pulling node:fs into that shared file breaks
// under vite's browser externalization — the same class of gotcha node:crypto hit before.
// Only the Electron main process should ever import from here.

/** Read the manifest from disk. Returns null if the file is missing or unreadable/corrupt —
 * callers should treat null as "no manifest yet" and build a fresh one. */
export function loadWalletManifest(path: string): WalletManifest | null {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as WalletManifest).version === 1 &&
      Array.isArray((parsed as WalletManifest).wallets)
    ) {
      return parsed as WalletManifest;
    }
    return null;
  } catch {
    return null;
  }
}

/** Write the manifest atomically: write to a sibling temp file, then rename over the target. */
export function saveWalletManifestAtomic(path: string, manifest: WalletManifest): void {
  const tmpPath = `${path}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf8');
  renameSync(tmpPath, path);
}
