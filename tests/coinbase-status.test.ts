import { describe, expect, it } from 'vitest';
import {
  attentionStatusAfterFailure,
  coinbaseStatusFromMarkers,
} from '../src/app/main/coinbase-status';

describe('Coinbase marker-only status', () => {
  it('does not require a secret to report disconnected', () => {
    expect(coinbaseStatusFromMarkers(false, null)).toEqual({
      connected: false,
      state: 'disconnected',
      verifiedAt: null,
      lastAuthError: null,
    });
  });

  it('treats an existing v0.2 marker as verified with unknown time', () => {
    expect(coinbaseStatusFromMarkers(true, null)).toEqual({
      connected: true,
      state: 'verified',
      verifiedAt: null,
      lastAuthError: null,
    });
  });

  it('restores verified and attention metadata without secret access', () => {
    expect(
      coinbaseStatusFromMarkers(
        true,
        JSON.stringify({ state: 'attention', verifiedAt: 123, lastAuthError: 'unauthorized' }),
      ),
    ).toEqual({
      connected: true,
      state: 'attention',
      verifiedAt: 123,
      lastAuthError: 'unauthorized',
    });
  });

  it('falls back safely for corrupt non-secret metadata', () => {
    expect(coinbaseStatusFromMarkers(true, '{bad').state).toBe('verified');
  });

  it('downgrades only 401/403 and preserves the last verified time', () => {
    const prior = coinbaseStatusFromMarkers(
      true,
      JSON.stringify({ state: 'verified', verifiedAt: 123, lastAuthError: null }),
    );
    expect(attentionStatusAfterFailure(prior, 'unauthorized', 'EdDSA', 'ed25519-raw-32')).toMatchObject({
      state: 'attention',
      verifiedAt: 123,
      lastAuthError: 'unauthorized',
    });
    for (const transient of ['network', 'timeout', 'rate_limited', 'http'] as const) {
      expect(attentionStatusAfterFailure(prior, transient, 'EdDSA', 'ed25519-raw-32')).toBeNull();
    }
  });
});
