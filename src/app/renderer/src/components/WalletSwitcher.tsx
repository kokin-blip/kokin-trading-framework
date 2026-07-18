import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WalletProfileView } from '../../../ipc-types';
import { WalletManageModal } from './WalletManageModal';
import { WalletIconGlyph } from './walletIcons';

const PANEL_WIDTH = 260;

/**
 * Header wallet switcher: color-dot + active wallet name, opening a popover with the
 * full wallet list, a "+ New wallet" inline creator, and a link into the manage modal.
 * Mirrors AlertsBell's portal + outside-click-close pattern.
 */
export function WalletSwitcher({
  onActiveWalletChange,
}: {
  onActiveWalletChange: (walletId: string) => void;
}) {
  const [wallets, setWallets] = useState<WalletProfileView[]>([]);
  const [open, setOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function refresh() {
    void window.kokincrypto.listWalletProfiles().then(setWallets);
  }

  useEffect(() => {
    refresh();
    const onProfilesChanged = () => refresh();
    window.addEventListener('kokincrypto:wallet-profiles-changed', onProfilesChanged);
    return () => {
      window.removeEventListener('kokincrypto:wallet-profiles-changed', onProfilesChanged);
    };
  }, []);

  function place() {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 8, left: Math.max(8, r.left) });
  }

  function toggleOpen() {
    if (!open) {
      place();
      refresh();
      setOpen(true);
    } else {
      setOpen(false);
      setCreating(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
      setCreating(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        setCreating(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function switchTo(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const record = await window.kokincrypto.switchWalletProfile(id);
      if (record) {
        refresh();
        onActiveWalletChange(id);
        setOpen(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function createAndSwitch() {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const created = await window.kokincrypto.createWalletProfile({ name });
      const record = await window.kokincrypto.switchWalletProfile(created.id);
      setNewName('');
      setCreating(false);
      refresh();
      if (record) onActiveWalletChange(created.id);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  const active = wallets.find((w) => w.isActive) ?? wallets[0];

  return (
    <span style={{ display: 'inline-flex', WebkitAppRegion: 'no-drag' as never }}>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        title="Switch wallet"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          height: 32,
          padding: '0 0.65rem',
          borderRadius: '0.625rem',
          background: open ? 'var(--accent-soft)' : 'var(--surface-2)',
          border: `1px solid ${open ? 'var(--border-bright)' : 'var(--border)'}`,
          color: 'var(--text)',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: '0.76rem',
          fontWeight: 600,
          maxWidth: 160,
        }}
      >
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: '50%',
            background: active?.color ?? 'var(--text-dim)',
            flexShrink: 0,
          }}
        />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {active?.name ?? 'Wallet'}
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Wallets"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: PANEL_WIDTH,
              zIndex: 1000,
              background: 'var(--surface-2)',
              border: '1px solid var(--border-bright)',
              borderRadius: '0.75rem',
              boxShadow: '0 18px 44px -10px rgba(0,0,0,0.6)',
              overflow: 'hidden',
              WebkitAppRegion: 'no-drag' as never,
            }}
          >
            <div
              style={{
                padding: '0.5rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.15rem',
                maxHeight: '55vh',
                overflowY: 'auto',
              }}
            >
              {wallets.length === 0 && (
                <p
                  style={{
                    margin: 0,
                    padding: '0.5rem',
                    fontSize: '0.72rem',
                    color: 'var(--text-dim)',
                  }}
                >
                  Loading…
                </p>
              )}
              {wallets.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => void switchTo(w.id)}
                  disabled={busy}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    textAlign: 'left',
                    background: w.isActive ? 'var(--accent-soft)' : 'transparent',
                    border: 'none',
                    borderRadius: '0.55rem',
                    padding: '0.45rem 0.55rem',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    color: 'var(--text)',
                  }}
                >
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: w.color,
                      display: 'grid',
                      placeItems: 'center',
                      color: '#04130d',
                      flexShrink: 0,
                    }}
                  >
                    <WalletIconGlyph icon={w.icon} />
                  </span>
                  <span
                    style={{
                      flex: 1,
                      fontSize: '0.78rem',
                      fontWeight: w.isActive ? 700 : 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {w.name}
                  </span>
                  {w.isActive && (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  )}
                </button>
              ))}
            </div>

            <div style={{ borderTop: '1px solid var(--border)', padding: '0.5rem' }}>
              {creating ? (
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void createAndSwitch();
                      if (e.key === 'Escape') setCreating(false);
                    }}
                    placeholder="Wallet name"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: 'var(--surface-3, #182018)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      borderRadius: '0.45rem',
                      padding: '0.35rem 0.5rem',
                      fontFamily: 'inherit',
                      fontSize: '0.74rem',
                    }}
                  />
                  <button
                    className="btn-primary"
                    disabled={!newName.trim() || busy}
                    onClick={() => void createAndSwitch()}
                    style={{ padding: '0.35rem 0.6rem', fontSize: '0.72rem' }}
                  >
                    Add
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: '0.76rem',
                    padding: '0.4rem 0.3rem',
                  }}
                >
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      border: '1px dashed var(--border-bright)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    +
                  </span>
                  New wallet
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setManageOpen(true);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: '0.7rem',
                  padding: '0.35rem 0.3rem',
                  marginTop: '0.15rem',
                }}
              >
                Manage wallets…
              </button>
            </div>
          </div>,
          document.body,
        )}

      <WalletManageModal
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        onChanged={(activeWalletId) => {
          refresh();
          if (activeWalletId) onActiveWalletChange(activeWalletId);
        }}
      />
    </span>
  );
}
