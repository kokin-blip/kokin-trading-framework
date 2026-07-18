import type {
  CoinbaseAuthErrorCode,
  CoinbaseKeyAlgorithm,
  CoinbaseKeyFormat,
  CoinbaseStatus,
} from '../ipc-types';

export interface PersistedCoinbaseStatus {
  state: 'verified' | 'attention';
  verifiedAt: number | null;
  lastAuthError: CoinbaseAuthErrorCode | null;
  algorithm: CoinbaseKeyAlgorithm | null;
  keyFormat: CoinbaseKeyFormat | null;
}

/** Derive display state from non-secret SQLite markers only. */
export function coinbaseStatusFromMarkers(
  configured: boolean,
  rawStatus: string | null,
): CoinbaseStatus {
  if (!configured) {
    return { connected: false, state: 'disconnected', verifiedAt: null, lastAuthError: null };
  }
  if (rawStatus) {
    try {
      const saved = JSON.parse(rawStatus) as Partial<PersistedCoinbaseStatus>;
      if (saved.state === 'verified' || saved.state === 'attention') {
        return {
          connected: true,
          state: saved.state,
          verifiedAt: typeof saved.verifiedAt === 'number' ? saved.verifiedAt : null,
          lastAuthError: saved.lastAuthError ?? null,
        };
      }
    } catch {
      // Fall through to v0.2 compatibility below.
    }
  }
  return { connected: true, state: 'verified', verifiedAt: null, lastAuthError: null };
}

/** Only conclusive authorization failures downgrade a previously verified marker. */
export function attentionStatusAfterFailure(
  prior: CoinbaseStatus,
  errorCode: CoinbaseAuthErrorCode,
  algorithm: CoinbaseKeyAlgorithm,
  keyFormat: CoinbaseKeyFormat,
): PersistedCoinbaseStatus | null {
  if (errorCode !== 'unauthorized' && errorCode !== 'forbidden') return null;
  return {
    state: 'attention',
    verifiedAt: prior.verifiedAt,
    lastAuthError: errorCode,
    algorithm,
    keyFormat,
  };
}
