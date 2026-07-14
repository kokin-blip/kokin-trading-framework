import { useEffect, useState } from 'react';
import type { WalletProfileDeletePreview, WalletProfileView } from '../../../ipc-types';

/**
 * Destructive-delete guard: fetches a data-count preview and requires typing the wallet's
 * exact name before the delete button enables. Stronger than the plain window.confirm used
 * elsewhere (e.g. TaxPanel disposal delete) because this can destroy real financial history.
 */
export function WalletDeleteConfirmModal({
  wallet,
  onCancel,
  onDeleted,
}: {
  wallet: WalletProfileView | null;
  onCancel: () => void;
  onDeleted: (activeWalletId?: string) => void;
}) {
  const [preview, setPreview] = useState<WalletProfileDeletePreview | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPreview(null);
    setTyped('');
    setError(null);
    if (!wallet) return;
    let alive = true;
    void window.kokincrypto.previewWalletProfileDelete(wallet.id).then((p) => {
      if (alive) setPreview(p);
    });
    return () => {
      alive = false;
    };
  }, [wallet]);

  if (!wallet) return null;

  const hasData =
    !!preview &&
    (preview.openLots > 0 ||
      preview.disposals > 0 ||
      preview.paperPositions > 0 ||
      preview.paperTrades > 0 ||
      preview.hasCoinbaseCredentials ||
      preview.hasGeminiCredentials);
  const canDelete = !busy && !!preview && !preview.isLastWallet && typed.trim() === wallet.name;

  async function doDelete() {
    if (!wallet) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.kokincrypto.deleteWalletProfile(wallet.id);
      if (!result.ok) {
        setError(result.error ?? 'Could not delete that wallet.');
        return;
      }
      const active = await window.kokincrypto.getActiveWalletProfile();
      onDeleted(active?.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        background: 'rgba(0,0,0,0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        className="glass-card"
        style={{ maxWidth: 420, width: '100%', padding: '1.1rem 1.25rem', border: '1px solid var(--tier-high)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--tier-high)' }}>Delete &quot;{wallet.name}&quot;?</h2>

        {preview?.isLastWallet ? (
          <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>
            This is your only wallet — it can&apos;t be deleted.
          </p>
        ) : !preview ? (
          <p style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: '0.6rem' }}>Checking what&apos;s inside…</p>
        ) : (
          <>
            <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', margin: '0.6rem 0', lineHeight: 1.6 }}>
              This permanently deletes its database and any stored Coinbase/Gemini keys. This cannot be undone.
            </p>
            {hasData ? (
              <ul style={{ margin: '0 0 0.8rem', paddingLeft: '1.1rem', fontSize: '0.74rem', color: 'var(--text)', lineHeight: 1.7 }}>
                {preview.openLots > 0 && <li>{preview.openLots} open tax lot{preview.openLots === 1 ? '' : 's'}</li>}
                {preview.disposals > 0 && <li>{preview.disposals} recorded disposal{preview.disposals === 1 ? '' : 's'}</li>}
                {preview.paperPositions > 0 && (
                  <li>{preview.paperPositions} paper wallet position{preview.paperPositions === 1 ? '' : 's'}</li>
                )}
                {preview.paperTrades > 0 && (
                  <li>{preview.paperTrades} paper trade{preview.paperTrades === 1 ? '' : 's'} in the journal</li>
                )}
                {preview.hasCoinbaseCredentials && <li>A connected Coinbase API key</li>}
                {preview.hasGeminiCredentials && <li>A connected Gemini key</li>}
              </ul>
            ) : (
              <p style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginBottom: '0.8rem' }}>
                This wallet is empty — nothing to lose.
              </p>
            )}
            <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.3rem' }}>
              Type <strong style={{ color: 'var(--text)' }}>{wallet.name}</strong> to confirm
            </label>
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={wallet.name}
              style={{
                width: '100%',
                background: 'var(--surface-3, #182018)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: '0.45rem',
                padding: '0.4rem 0.55rem',
                fontFamily: 'inherit',
                fontSize: '0.78rem',
                boxSizing: 'border-box',
              }}
            />
          </>
        )}

        {error && <p style={{ margin: '0.6rem 0 0', fontSize: '0.7rem', color: 'var(--tier-high)' }}>{error}</p>}

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', justifyContent: 'flex-end' }}>
          <button
            onClick={onCancel}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              borderRadius: '0.5rem',
              padding: '0.35rem 0.8rem',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: '0.74rem',
            }}
          >
            Cancel
          </button>
          {!preview?.isLastWallet && (
            <button
              disabled={!canDelete}
              onClick={() => void doDelete()}
              style={{
                background: canDelete ? 'var(--tier-high)' : 'var(--surface-3, #333)',
                border: 'none',
                borderRadius: '0.5rem',
                padding: '0.35rem 0.9rem',
                color: '#fff',
                cursor: canDelete ? 'pointer' : 'not-allowed',
                fontFamily: 'inherit',
                fontSize: '0.74rem',
                fontWeight: 700,
              }}
            >
              {busy ? 'Deleting…' : 'Delete wallet'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
