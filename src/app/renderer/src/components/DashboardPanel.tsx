import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RiskBadge } from './RiskBadge';
import type {
  AppPipelineEvent,
  FeedStatus,
  TrackedWallet,
  WalletHit,
  WalletCategory,
} from '../../../ipc-types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CATEGORY_META: Record<WalletCategory, { label: string; color: string }> = {
  influencer: { label: 'Influencer', color: '#a78bfa' },
  whale: { label: 'Whale', color: '#38bdf8' },
  insider: { label: 'Insider', color: '#fbbf24' },
  project: { label: 'Project', color: '#34d399' },
  politician: { label: 'Politician', color: '#fb7185' },
  other: { label: 'Other', color: 'var(--text-muted)' },
};

const CATEGORY_ORDER: WalletCategory[] = [
  'influencer',
  'whale',
  'insider',
  'project',
  'politician',
  'other',
];

function truncate(s: string): string {
  return s.length > 16 ? `${s.slice(0, 5)}…${s.slice(-4)}` : s;
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Stat tile
// ---------------------------------------------------------------------------

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
      <span className="eyebrow">{label}</span>
      <span
        style={{
          fontSize: '1.5rem',
          fontWeight: 700,
          letterSpacing: '-0.02em',
          color: accent ? 'var(--accent)' : 'var(--text)',
          lineHeight: 1,
        }}
      >
        {value}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tracked-wallet hit row
// ---------------------------------------------------------------------------

function HitRow({
  hit,
  category,
  onAnalyze,
}: {
  hit: WalletHit;
  category: WalletCategory;
  onAnalyze: (mint: string) => void;
}) {
  const meta = CATEGORY_META[category];
  const isBuy = hit.side === 'buy';
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '0.75rem 0.875rem',
        borderRadius: '0.875rem',
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      {/* side pill */}
      <span
        style={{
          flexShrink: 0,
          fontSize: '0.65rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: isBuy ? 'var(--tier-low)' : 'var(--tier-high)',
          background: isBuy ? 'rgba(52,211,153,0.10)' : 'rgba(251,113,133,0.10)',
          border: `1px solid ${isBuy ? 'rgba(52,211,153,0.25)' : 'rgba(251,113,133,0.25)'}`,
          borderRadius: '0.4rem',
          padding: '0.15rem 0.4rem',
        }}
      >
        {isBuy ? 'BUY' : 'SELL'}
      </span>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ fontWeight: 650, fontSize: '0.8125rem', color: 'var(--text)' }}>{hit.label}</span>
          <span
            style={{
              fontSize: '0.6rem',
              fontWeight: 600,
              color: meta.color,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            {meta.label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.15rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {hit.tokenSymbol || truncate(hit.mint)}
          </span>
          {hit.marketCapSol !== null && (
            <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>MC {hit.marketCapSol.toFixed(1)} SOL</span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem', flexShrink: 0 }}>
        <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text)' }}>
          {hit.amountSol.toFixed(2)} SOL
        </span>
        <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)' }}>{timeAgo(hit.at)}</span>
      </div>

      <button
        className="btn-ghost"
        style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', flexShrink: 0 }}
        onClick={() => { onAnalyze(hit.mint); }}
      >
        Vet
      </button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Wallet manager (add / remove tracked wallets)
// ---------------------------------------------------------------------------

function WalletManager({
  wallets,
  onAdd,
  onRemove,
}: {
  wallets: TrackedWallet[];
  onAdd: (input: { address: string; label: string; category: WalletCategory; twitter: string }) => Promise<string | null>;
  onRemove: (address: string) => void;
}) {
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<WalletCategory>('influencer');
  const [twitter, setTwitter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!address.trim() || !label.trim() || busy) return;
    setBusy(true);
    setError(null);
    const err = await onAdd({ address: address.trim(), label: label.trim(), category, twitter: twitter.trim() });
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setAddress('');
    setLabel('');
    setTwitter('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
      {/* Add form */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input
            type="text"
            placeholder="Wallet address (base58)"
            value={address}
            onChange={(e) => { setAddress(e.target.value); }}
            style={{ flex: 2 }}
          />
          <input
            type="text"
            placeholder="Label, e.g. Ansem"
            value={label}
            onChange={(e) => { setLabel(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
            style={{ flex: 1 }}
          />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <select
            value={category}
            onChange={(e) => { setCategory(e.target.value as WalletCategory); }}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-inner)',
              padding: '0.55rem 0.7rem',
              fontFamily: 'inherit',
              fontSize: '0.8rem',
              outline: 'none',
            }}
          >
            {CATEGORY_ORDER.filter((c) => c !== 'politician').map((c) => (
              <option key={c} value={c}>{CATEGORY_META[c].label}</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="@twitter (optional)"
            value={twitter}
            onChange={(e) => { setTwitter(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
            style={{ flex: 1 }}
          />
          <button className="btn-primary" onClick={() => void submit()} disabled={busy || !address.trim() || !label.trim()}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
        {error && (
          <p style={{ margin: 0, color: 'var(--tier-high)', fontSize: '0.75rem' }}>{error}</p>
        )}
      </div>

      {/* Current watchlist */}
      {wallets.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {wallets.map((w) => (
            <span
              key={w.address}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: '9999px',
                padding: '0.2rem 0.4rem 0.2rem 0.6rem',
              }}
            >
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: CATEGORY_META[w.category].color }} />
              {w.label}
              <button
                aria-label={`Remove ${w.label}`}
                onClick={() => { onRemove(w.address); }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  lineHeight: 1,
                  padding: '0 0.1rem',
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export function DashboardPanel({ onAnalyze }: { onAnalyze: (mint: string) => void }) {
  const [events, setEvents] = useState<AppPipelineEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>('disconnected');
  const [wallets, setWallets] = useState<TrackedWallet[]>([]);
  const [hits, setHits] = useState<WalletHit[]>([]);
  const [showManager, setShowManager] = useState(false);

  const refreshWallets = useCallback(async () => {
    setWallets(await window.pumpdeck.listTrackedWallets());
  }, []);

  useEffect(() => {
    void window.pumpdeck.getRecentEvents(200).then(setEvents);
    void window.pumpdeck.getFeedStatus().then(setStatus);
    void window.pumpdeck.getWalletHits(60).then(setHits);
    void refreshWallets();

    const unsubEvent = window.pumpdeck.onFeedEvent((event) => {
      setEvents((prev) => [event, ...prev].slice(0, 200));
    });
    const unsubStatus = window.pumpdeck.onFeedStatus(setStatus);
    const unsubHit = window.pumpdeck.onWalletHit((hit) => {
      setHits((prev) => [hit, ...prev].slice(0, 60));
    });
    return () => { unsubEvent(); unsubStatus(); unsubHit(); };
  }, [refreshWallets]);

  const categoryByAddress = useMemo(() => {
    const m = new Map<string, WalletCategory>();
    for (const w of wallets) m.set(w.address, w.category);
    return m;
  }, [wallets]);

  // Fresh, lower-risk launches — the "worth a look" column.
  const movers = useMemo(
    () =>
      events
        .filter((e) => e.report.tier === 'low' || e.report.tier === 'medium')
        .slice(0, 8),
    [events],
  );

  const flagged = useMemo(
    () => events.filter((e) => e.report.tier === 'high' || e.report.tier === 'critical').length,
    [events],
  );

  async function handleAdd(input: { address: string; label: string; category: WalletCategory; twitter: string }) {
    const res = await window.pumpdeck.addTrackedWallet({
      address: input.address,
      label: input.label,
      category: input.category,
      twitter: input.twitter || null,
    });
    if (!res.ok) return res.error ?? 'Failed to add wallet';
    await refreshWallets();
    return null;
  }

  async function handleRemove(address: string) {
    await window.pumpdeck.removeTrackedWallet(address);
    await refreshWallets();
  }

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header */}
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Command Center</p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          What notable money is doing — right now.
        </h1>
      </div>

      {/* Stat row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem' }}>
        <Stat label="Feed" value={status === 'connected' ? 'Live' : status === 'connecting' ? 'Connecting' : 'Offline'} accent={status === 'connected'} />
        <Stat label="Scored this session" value={String(events.length)} />
        <Stat label="High-risk flagged" value={String(flagged)} />
        <Stat label="Tracked wallets" value={String(wallets.length)} accent={wallets.length > 0} />
      </div>

      {/* Main two-column */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '1.25rem', alignItems: 'start' }}>
        {/* ── Tracked wallets ── */}
        <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 className="section-title">Tracked Wallets · Live</h3>
            <button
              className="btn-ghost"
              style={{ padding: '0.35rem 0.7rem', fontSize: '0.7rem' }}
              onClick={() => { setShowManager((v) => !v); }}
            >
              {showManager ? 'Done' : 'Manage'}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {showManager && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                style={{ overflow: 'hidden' }}
              >
                <WalletManager wallets={wallets} onAdd={handleAdd} onRemove={(a) => void handleRemove(a)} />
              </motion.div>
            )}
          </AnimatePresence>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: 120 }}>
            {hits.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-dim)' }}>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {wallets.length === 0 ? 'No wallets tracked yet.' : 'Watching — no trades from your wallets yet.'}
                </span>
                <span style={{ fontSize: '0.75rem', maxWidth: 320 }}>
                  {wallets.length === 0
                    ? 'Add a notable wallet (paste its address + a label) to get pinged the moment it apes into or dumps a pump.fun coin.'
                    : 'A buy or sell by any tracked wallet shows up here the instant it lands on-chain.'}
                </span>
                {wallets.length === 0 && !showManager && (
                  <button className="btn-primary" style={{ marginTop: '0.4rem' }} onClick={() => { setShowManager(true); }}>
                    Add a wallet
                  </button>
                )}
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {hits.map((hit) => (
                  <HitRow
                    key={hit.id}
                    hit={hit}
                    category={categoryByAddress.get(hit.address) ?? 'other'}
                    onAnalyze={onAnalyze}
                  />
                ))}
              </AnimatePresence>
            )}
          </div>
        </div>

        {/* ── Right column ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Quick analyze */}
          <div className="glass-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <h3 className="section-title">Vet a Mint</h3>
            <QuickAnalyze onAnalyze={onAnalyze} />
          </div>

          {/* Fresh low-risk launches */}
          <div className="glass-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
            <h3 className="section-title">Fresh · Lower-Risk Launches</h3>
            {movers.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                {status === 'connected' ? 'Scanning new launches…' : 'Feed offline — start it from the Live Feed tab.'}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {movers.map((e) => (
                  <button
                    key={`${e.snapshot.mint}-${e.snapshot.observedAt}`}
                    onClick={() => { onAnalyze(e.snapshot.mint); }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.5rem 0.6rem',
                      borderRadius: '0.7rem',
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      color: 'var(--text)',
                    }}
                  >
                    <RiskBadge tier={e.report.tier} score={e.report.score} size="sm" />
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {e.snapshot.symbol || '???'}
                      <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: '0.4rem' }}>
                        {e.snapshot.name || 'Unknown'}
                      </span>
                    </span>
                    <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                      {timeAgo(e.snapshot.observedAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickAnalyze({ onAnalyze }: { onAnalyze: (mint: string) => void }) {
  const [mint, setMint] = useState('');
  return (
    <div style={{ display: 'flex', gap: '0.5rem' }}>
      <input
        type="text"
        placeholder="Paste mint address…"
        value={mint}
        onChange={(e) => { setMint(e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && mint.trim()) onAnalyze(mint.trim()); }}
        style={{ flex: 1 }}
      />
      <button className="btn-primary" disabled={!mint.trim()} onClick={() => { if (mint.trim()) onAnalyze(mint.trim()); }}>
        Analyze
      </button>
    </div>
  );
}
