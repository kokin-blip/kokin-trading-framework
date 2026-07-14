import { useEffect, useState } from 'react';
import { WALLET_COLORS, WALLET_ICONS, type WalletIcon } from '../../../../core/wallets';
import type { WalletProfileView } from '../../../ipc-types';
import { WalletDeleteConfirmModal } from './WalletDeleteConfirmModal';
import { WalletIconGlyph } from './walletIcons';

const iconBtnStyle = {
  width: 24,
  height: 24,
  display: 'grid',
  placeItems: 'center',
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: '0.35rem',
  color: 'var(--text-muted)',
  cursor: 'pointer',
  fontSize: '0.7rem',
} as const;

export function WalletManageModal({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  /** Fired after any mutation; passes the active wallet id when a delete changed it. */
  onChanged: (activeWalletId?: string) => void;
}) {
  const [wallets, setWallets] = useState<WalletProfileView[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WalletProfileView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    void window.kokincrypto.listWalletProfiles().then(setWallets);
  }

  useEffect(() => {
    if (open) {
      refresh();
      setEditingId(null);
      setPickerFor(null);
      setError(null);
    }
  }, [open]);

  async function commitRename(id: string) {
    const name = editName.trim();
    setEditingId(null);
    if (!name) return;
    setBusy(true);
    try {
      await window.kokincrypto.updateWalletProfile({ id, name });
      refresh();
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function setColor(id: string, color: string) {
    setBusy(true);
    try {
      await window.kokincrypto.updateWalletProfile({ id, color });
      refresh();
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function setIcon(id: string, icon: WalletIcon) {
    setBusy(true);
    try {
      await window.kokincrypto.updateWalletProfile({ id, icon });
      refresh();
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function move(id: string, dir: -1 | 1) {
    const idx = wallets.findIndex((w) => w.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= wallets.length) return;
    const orderedIds = wallets.map((w) => w.id);
    const a = orderedIds[idx];
    const b = orderedIds[swapIdx];
    if (a === undefined || b === undefined) return;
    orderedIds[idx] = b;
    orderedIds[swapIdx] = a;
    setBusy(true);
    try {
      const fresh = await window.kokincrypto.reorderWalletProfiles(orderedIds);
      setWallets(fresh);
    } finally {
      setBusy(false);
    }
  }

  async function duplicate(w: WalletProfileView) {
    setBusy(true);
    setError(null);
    try {
      const created = await window.kokincrypto.duplicateWalletProfile({ id: w.id, name: `${w.name} copy` });
      if (!created) setError('Could not duplicate that wallet.');
      refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        className="glass-card"
        style={{ maxWidth: 480, width: '100%', padding: '1.1rem 1.25rem', maxHeight: '80vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Manage wallets</h2>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.1rem', lineHeight: 1 }}
          >
            ×
          </button>
        </div>
        <p style={{ margin: '0.4rem 0 0.9rem', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          Each wallet has its own portfolio, tax ledger, paper wallet, and Coinbase/Gemini connection.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          {wallets.map((w, i) => (
            <div key={w.id} style={{ border: '1px solid var(--border)', borderRadius: '0.6rem', padding: '0.55rem 0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setPickerFor(pickerFor === w.id ? null : w.id)}
                  title="Change color / icon"
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    background: w.color,
                    border: 'none',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#04130d',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <WalletIconGlyph icon={w.icon} />
                </button>

                {editingId === w.id ? (
                  <input
                    autoFocus
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onBlur={() => void commitRename(w.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(w.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: 'var(--surface-3, #182018)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: '0.4rem',
                      padding: '0.25rem 0.4rem',
                      fontFamily: 'inherit',
                      fontSize: '0.78rem',
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(w.id);
                      setEditName(w.name);
                    }}
                    style={{
                      flex: 1,
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text)',
                      cursor: 'text',
                      fontFamily: 'inherit',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      padding: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {w.name}
                    {w.isActive && (
                      <span style={{ fontSize: '0.6rem', color: 'var(--accent)', fontWeight: 700, marginLeft: '0.4rem' }}>ACTIVE</span>
                    )}
                  </button>
                )}

                <div style={{ display: 'flex', gap: '0.15rem', flexShrink: 0 }}>
                  <button disabled={i === 0 || busy} onClick={() => void move(w.id, -1)} title="Move up" style={iconBtnStyle}>
                    ↑
                  </button>
                  <button
                    disabled={i === wallets.length - 1 || busy}
                    onClick={() => void move(w.id, 1)}
                    title="Move down"
                    style={iconBtnStyle}
                  >
                    ↓
                  </button>
                  <button disabled={busy} onClick={() => void duplicate(w)} title="Duplicate" style={iconBtnStyle}>
                    ⧉
                  </button>
                  <button
                    disabled={busy || wallets.length <= 1}
                    onClick={() => setDeleteTarget(w)}
                    title="Delete"
                    style={{ ...iconBtnStyle, color: wallets.length <= 1 ? 'var(--text-dim)' : 'var(--tier-high)' }}
                  >
                    🗑
                  </button>
                </div>
              </div>

              {pickerFor === w.id && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '0.4rem',
                    marginTop: '0.5rem',
                    paddingTop: '0.5rem',
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  {WALLET_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => void setColor(w.id, c)}
                      title={c}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: c,
                        border: c === w.color ? '2px solid var(--text)' : '1px solid var(--border)',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  ))}
                  <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--border)', margin: '0 0.2rem' }} />
                  {WALLET_ICONS.map((ic) => (
                    <button
                      key={ic}
                      onClick={() => void setIcon(w.id, ic)}
                      title={ic}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '0.35rem',
                        background: ic === w.icon ? 'var(--accent-soft)' : 'transparent',
                        border: `1px solid ${ic === w.icon ? 'var(--accent)' : 'var(--border)'}`,
                        display: 'grid',
                        placeItems: 'center',
                        color: 'var(--text)',
                        cursor: 'pointer',
                      }}
                    >
                      <WalletIconGlyph icon={ic} size={11} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && <p style={{ margin: '0.7rem 0 0', fontSize: '0.7rem', color: 'var(--tier-high)' }}>{error}</p>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
          <button onClick={onClose} className="btn-primary" style={{ padding: '0.4rem 0.9rem', fontSize: '0.76rem' }}>
            Done
          </button>
        </div>
      </div>

      <WalletDeleteConfirmModal
        wallet={deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onDeleted={(activeWalletId) => {
          setDeleteTarget(null);
          refresh();
          onChanged(activeWalletId);
        }}
      />
    </div>
  );
}
