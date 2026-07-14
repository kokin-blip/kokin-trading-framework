import { useEffect, useState } from 'react';
import type { WalletCompareSummary, WalletProfileView } from '../../../ipc-types';
import { WalletIconGlyph } from './walletIcons';

function fmtUsd(n: number, dp = 0): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function pnlColor(n: number): string {
  if (n > 0) return 'var(--tier-low)';
  if (n < 0) return 'var(--tier-high)';
  return 'var(--text-muted)';
}

/**
 * Read-only side-by-side view across wallets — additive to the switchable single-active-wallet
 * model, not a rearchitecture: each summary is computed from that wallet's own db (the active
 * wallet's live state, short-lived connections for the rest) via IPC.PROFILE_COMPARE.
 */
export function ComparePanel() {
  const [wallets, setWallets] = useState<WalletProfileView[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summaries, setSummaries] = useState<WalletCompareSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void window.kokincrypto.listWalletProfiles().then((ws) => {
      setWallets(ws);
      setSelected(new Set(ws.map((w) => w.id)));
    });
  }, []);

  useEffect(() => {
    if (selected.size === 0) {
      setSummaries([]);
      return;
    }
    let alive = true;
    setLoading(true);
    void window.kokincrypto.compareWalletProfiles([...selected]).then((s) => {
      if (!alive) return;
      setSummaries(s);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [selected]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const combinedValue = summaries.reduce((s, w) => s + w.totalValueUsd + w.paperWalletValueUsd, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <h2 style={{ margin: '0 0 0.3rem', fontSize: '1.1rem' }}>Compare wallets</h2>
        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
          A read-only side-by-side view. Each wallet&apos;s real + paper holdings are priced live — nothing here is
          combined into one portfolio.
        </p>
      </div>

      {wallets.length > 1 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {wallets.map((w) => {
            const on = selected.has(w.id);
            return (
              <button
                key={w.id}
                onClick={() => toggle(w.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  background: on ? 'var(--accent-soft)' : 'transparent',
                  border: `1px solid ${on ? 'var(--border-bright)' : 'var(--border)'}`,
                  borderRadius: '0.55rem',
                  padding: '0.35rem 0.65rem',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: '0.74rem',
                  color: on ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: w.color }} />
                {w.name}
              </button>
            );
          })}
        </div>
      ) : (
        <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
          Add another wallet to compare — use the wallet switcher in the header.
        </p>
      )}

      {summaries.length > 0 && (
        <div className="glass-card" style={{ padding: '0.8rem 1rem' }}>
          <span className="eyebrow">
            Combined value ({summaries.length} wallet{summaries.length === 1 ? '' : 's'})
          </span>
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{fmtUsd(combinedValue)}</div>
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
          gap: '0.8rem',
          opacity: loading ? 0.6 : 1,
          transition: 'opacity 150ms',
        }}
      >
        {summaries.map((s) => (
          <div key={s.id} className="glass-card" style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: s.color,
                  display: 'grid',
                  placeItems: 'center',
                  color: '#04130d',
                  flexShrink: 0,
                }}
              >
                <WalletIconGlyph icon={s.icon} />
              </span>
              <strong style={{ fontSize: '0.88rem' }}>{s.name}</strong>
            </div>
            <div>
              <span className="eyebrow">Portfolio value</span>
              <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{fmtUsd(s.totalValueUsd)}</div>
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <div>
                <span className="eyebrow">Unrealized P&amp;L</span>
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: pnlColor(s.totalUnrealizedPnlUsd) }}>
                  {fmtUsd(s.totalUnrealizedPnlUsd)}
                </div>
              </div>
              <div>
                <span className="eyebrow">Paper wallet</span>
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  {fmtUsd(s.paperWalletValueUsd)}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
              {s.openLots} open lot{s.openLots === 1 ? '' : 's'} · {s.disposals} disposal{s.disposals === 1 ? '' : 's'}
              {s.unpriced > 0 && ` · ${s.unpriced} unpriced`}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
