import { useEffect, useState } from 'react';
import type { WalletProfileView } from '../../../ipc-types';

/** Compact context bar for pages whose data belongs to one wallet profile. */
export function WalletPageSelector({
  activeWalletId,
  onWalletSwitch,
}: {
  activeWalletId: string | null;
  onWalletSwitch: (id: string) => void;
}) {
  const [wallets, setWallets] = useState<WalletProfileView[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const refresh = () => {
      void window.kokincrypto.listWalletProfiles().then(setWallets);
    };
    refresh();
    window.addEventListener('kokincrypto:wallet-profiles-changed', refresh);
    return () => window.removeEventListener('kokincrypto:wallet-profiles-changed', refresh);
  }, []);

  if (wallets.length <= 1) return null;

  return (
    <div
      style={{
        maxWidth: 1100,
        margin: '0 auto 0.75rem',
        display: 'flex',
        justifyContent: 'flex-end',
        alignItems: 'center',
        gap: '0.45rem',
      }}
    >
      <label htmlFor="wallet-page-selector" style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>
        Viewing wallet
      </label>
      <select
        id="wallet-page-selector"
        value={activeWalletId ?? wallets.find((wallet) => wallet.isActive)?.id ?? ''}
        disabled={busy}
        onChange={(event) => {
          const id = event.target.value;
          if (!id || id === activeWalletId) return;
          setBusy(true);
          void window.kokincrypto
            .switchWalletProfile(id)
            .then((record) => {
              if (record) onWalletSwitch(id);
            })
            .finally(() => setBusy(false));
        }}
        style={{
          minWidth: 180,
          padding: '0.35rem 0.55rem',
          borderRadius: '0.5rem',
          border: '1px solid var(--border)',
          background: 'var(--surface-2)',
          color: 'var(--text)',
          fontFamily: 'inherit',
          fontSize: '0.7rem',
        }}
      >
        {wallets.map((wallet) => (
          <option key={wallet.id} value={wallet.id}>
            {wallet.name}
          </option>
        ))}
      </select>
    </div>
  );
}
