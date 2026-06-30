import { useState, useEffect, useCallback, type CSSProperties } from 'react';
import type { WatchlistView, WatchCategory } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
function fmtBal(n: number | null, sym: string): string {
  if (n === null) return '—';
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${sym}`;
}
const CHAIN_SYM: Record<string, string> = { bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL' };

const CAT_META: Record<WatchCategory, { label: string; color: string }> = {
  politician: { label: 'Politician', color: '#c084fc' },
  government: { label: 'Government', color: '#60a5fa' },
  other: { label: 'Other', color: 'var(--text-muted)' },
};
const CATS: WatchCategory[] = ['politician', 'government', 'other'];

function shortAddr(a: string): string {
  return a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
}

export function WatchlistPanel() {
  const [view, setView] = useState<WatchlistView | null>(null);
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState<WatchCategory>('politician');
  const [sourceUrl, setSourceUrl] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    void window.kokintrader.getWatchlist().then(setView);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 120_000); // balances change slowly; refresh gently
    return () => clearInterval(t);
  }, [load]);

  async function add() {
    if (!address.trim()) return;
    setAdding(true);
    try {
      const v = await window.kokintrader.addWatchEntry({
        label: label.trim(),
        address: address.trim(),
        category,
        ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
      });
      setView(v);
      setLabel('');
      setAddress('');
      setSourceUrl('');
    } finally {
      setAdding(false);
    }
  }

  async function remove(id: string) {
    setView(await window.kokintrader.removeWatchEntry(id));
  }

  const entries = view?.entries ?? [];
  const chip: CSSProperties = { padding: '0.3rem 0.6rem', borderRadius: '0.5rem', border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.74rem' };
  const chipOn: CSSProperties = { ...chip, borderColor: 'var(--accent)', color: 'var(--accent)' };

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Watch · Public wallets<InfoHint id="watchlist" /></p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Follow the money on-chain.
        </h1>
        <p style={{ margin: '0.6rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: 640, lineHeight: 1.55 }}>
          Track public wallets attributed to politicians, government entities, and other public
          figures — read-only balances, never mixed into your portfolio.
        </p>
      </div>

      {/* Honesty banner — attributions are reported, not proven. */}
      <div style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)', borderRadius: '0.6rem', padding: '0.7rem 0.9rem', fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        <strong style={{ color: '#fbbf24' }}>Attributions are unverified.</strong> Linking a wallet to
        a person relies on third-party on-chain forensics (e.g. Arkham) and public reporting — it can
        be wrong, stale, or incomplete. Treat every entry as <em>“reported, not confirmed.”</em> Use the
        source links to judge for yourself, and discover more addresses on{' '}
        <a href="https://arkm.com/explorer" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Arkham</a>.
      </div>

      {/* Add form */}
      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        <span className="eyebrow">Add a wallet to watch</span>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="text" placeholder="Label (e.g. Senator X)" value={label} onChange={(e) => setLabel(e.target.value)} style={{ flex: '1 1 160px', minWidth: 0 }} />
          <input type="text" placeholder="Public address (BTC / ETH / SOL)" value={address} onChange={(e) => setAddress(e.target.value)} style={{ flex: '2 1 240px', minWidth: 0 }} />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="text" placeholder="Source URL (optional)" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} style={{ flex: '2 1 240px', minWidth: 0 }} />
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            {CATS.map((c) => (
              <button key={c} style={c === category ? chipOn : chip} onClick={() => setCategory(c)}>{CAT_META[c].label}</button>
            ))}
          </div>
          <button className="btn-primary" disabled={adding || !address.trim()} onClick={() => void add()}>
            {adding ? 'Adding…' : 'Watch'}
          </button>
        </div>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>Chain is auto-detected from the address. Native balance only (BTC/ETH/SOL).</span>
      </div>

      {/* Entries */}
      {entries.length === 0 ? (
        <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>Loading watched wallets…</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {entries.map((e) => {
            const cat = CAT_META[e.category];
            return (
              <div key={e.id} className="glass-card" style={{ padding: '0.85rem 1.1rem', display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <strong style={{ fontSize: '0.9rem' }}>{e.label}</strong>
                    <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: cat.color, border: `1px solid ${cat.color}`, borderRadius: '0.35rem', padding: '0.1rem 0.4rem' }}>
                      {cat.label}
                    </span>
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-dim)', border: '1px solid var(--border)', borderRadius: '0.35rem', padding: '0.1rem 0.4rem' }} title="Attribution is reported, not confirmed by us">
                      unverified
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.25rem' }}>
                    <code style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }} title={e.address}>{CHAIN_SYM[e.chain]} · {shortAddr(e.address)}</code>
                    {e.sourceUrl && (
                      <a href={e.sourceUrl} target="_blank" rel="noreferrer" style={{ fontSize: '0.66rem', color: 'var(--accent)' }}>source ↗</a>
                    )}
                  </div>
                  {e.note && <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', marginTop: '0.25rem', lineHeight: 1.4 }}>{e.note}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{fmtUsd(e.valueUsd)}</div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>{fmtBal(e.balance, CHAIN_SYM[e.chain] ?? '')}</div>
                </div>
                {!e.seed && (
                  <button aria-label={`Remove ${e.label}`} title="Remove" onClick={() => void remove(e.id)} style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '1rem' }}>
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
