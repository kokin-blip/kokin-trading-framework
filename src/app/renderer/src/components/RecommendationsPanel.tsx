import { useEffect, useState } from 'react';
import type { RecommendationsView, BuyCandidateScore } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const dp = Math.abs(n) >= 1 ? 2 : 6;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: dp })}`;
}

function fmtPct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function fmtBigUsd(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'transparent',
        border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.76rem',
        fontFamily: 'inherit', padding: 0,
      }}
    >
      <span style={{ width: 28, height: 16, borderRadius: 8, background: on ? 'var(--accent)' : 'var(--surface-3, #2a3a32)', border: '1px solid var(--border)', position: 'relative', transition: 'background 160ms', flexShrink: 0 }}>
        <span style={{ position: 'absolute', top: 1, left: on ? 13 : 1, width: 12, height: 12, borderRadius: '50%', background: '#fff', transition: 'left 160ms' }} />
      </span>
      {label}
    </button>
  );
}

function ScorePill({ score }: { score: number }) {
  const color = score >= 70 ? 'var(--tier-low)' : score >= 50 ? '#fbbf24' : 'var(--text-dim)';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 2, color }}>
      <strong style={{ fontSize: '1.05rem', fontWeight: 700 }}>{score}</strong>
      <span style={{ fontSize: '0.6rem', color: 'var(--text-dim)' }}>/100</span>
    </span>
  );
}

function CandidateRow({
  c,
  onApply,
  busy,
}: {
  c: BuyCandidateScore;
  onApply: (c: BuyCandidateScore) => void;
  busy: boolean;
}) {
  const isBuy = c.action === 'BUY';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', padding: '0.75rem 0.9rem', borderTop: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <span style={{
          fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.04em', padding: '0.15rem 0.4rem',
          borderRadius: '0.4rem', textTransform: 'uppercase',
          color: isBuy ? 'var(--tier-low)' : 'var(--text-dim)',
          background: isBuy ? 'color-mix(in srgb, var(--tier-low) 15%, transparent)' : 'var(--surface-2)',
          border: `1px solid ${isBuy ? 'var(--tier-low)' : 'var(--border)'}`,
        }}>{c.action}</span>
        <strong style={{ fontSize: '0.9rem' }}>{c.asset.symbol}</strong>
        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.asset.name}</span>
        <ScorePill score={c.score} />
        <button
          type="button"
          disabled={!isBuy || busy}
          onClick={() => onApply(c)}
          className={isBuy ? 'btn-primary' : undefined}
          title={isBuy ? 'Rotate a small paper sleeve into this coin (no real money)' : 'Only confirmed BUY candidates can be applied'}
          style={!isBuy ? { opacity: 0.4, cursor: 'not-allowed', background: 'transparent', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.3rem 0.7rem', color: 'var(--text-dim)', fontFamily: 'inherit', fontSize: '0.72rem' } : { fontSize: '0.72rem' }}
        >
          {busy ? '…' : 'Apply to paper'}
        </button>
      </div>
      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{c.explanation}</p>
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        <span>Price {fmtUsd(c.priceUsd)}</span>
        <span>RSI {c.metrics.rsi14 !== null ? c.metrics.rsi14.toFixed(0) : '—'}</span>
        <span>7d {fmtPct(c.metrics.return7dPct)}</span>
        <span>30d {fmtPct(c.metrics.return30dPct)}</span>
        <span>Vol {c.metrics.volatility30dPct !== null ? `${c.metrics.volatility30dPct.toFixed(0)}%` : '—'}</span>
        <span>Vol24h {fmtBigUsd(c.metrics.volume24hUsd)}</span>
        <span>MCap {fmtBigUsd(c.metrics.marketCapUsd)}</span>
      </div>
    </div>
  );
}

/**
 * Recommendations — the algorithm's ranked buy candidates (trend + momentum + RSI
 * + liquidity + volatility filters). Paper-only: "Apply to paper" rotates a small
 * sleeve of the pretend wallet into a coin. No real money is ever placed.
 */
export function RecommendationsPanel() {
  const [view, setView] = useState<RecommendationsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  function load() {
    setLoading(true);
    void window.kokincrypto.getRecommendations().then((v) => {
      setView(v);
      setLoading(false);
    });
  }
  useEffect(load, []);

  async function apply(c: BuyCandidateScore) {
    setBusyId(c.asset.id);
    setNote(null);
    const res = await window.kokincrypto.applyRecommendationToPaper({ asset: c.asset, priceUsd: c.priceUsd });
    setBusyId(null);
    if (res.applied) {
      setNote(`✓ Rotated a paper sleeve into ${c.asset.symbol} — see the Paper tab’s activity.`);
      void window.kokincrypto.getRecommendations().then(setView);
    } else {
      setNote(res.reason ?? 'Could not apply.');
    }
  }

  function toggleAuto() {
    if (!view) return;
    void window.kokincrypto.setRecommendAutoApply(!view.autoApply).then((on) => setView({ ...view, autoApply: on }));
  }

  const candidates = view?.candidates ?? [];
  const buys = candidates.filter((c) => c.action === 'BUY').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem', maxWidth: 900 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            Recommendations
            <InfoHint id="recommendations" />
          </h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            The algorithm’s ranked buy candidates. Apply one to your paper wallet — no real money is placed.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.55rem', padding: '0.35rem 0.75rem', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.75rem' }}>
          {loading ? 'Scanning…' : '↻ Refresh'}
        </button>
      </div>

      {/* Safety + auto-apply bar */}
      <div className="glass-card" style={{ padding: '0.8rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.7rem' }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          <span style={{ color: 'var(--tier-medium)', fontWeight: 700 }}>◆ PAPER ONLY</span>
          {' '}— each apply rotates ~{view ? (view.sleevePct * 100).toFixed(0) : '8'}% of your paper wallet
          {view ? ` (${fmtUsd(view.paperWalletUsd)})` : ''} into the coin. Real trading stays disabled.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <Toggle on={view?.autoApply ?? false} onClick={toggleAuto} label="Auto-apply top pick to paper" />
          <InfoHint id="recommendAutoApply" />
        </div>
      </div>

      {note && (
        <div className="glass-card" style={{ padding: '0.6rem 0.9rem', fontSize: '0.76rem', color: note.startsWith('✓') ? 'var(--tier-low)' : 'var(--text-muted)' }}>
          {note}
        </div>
      )}

      {view && !view.paperFunded && (
        <div className="glass-card" style={{ padding: '0.6rem 0.9rem', fontSize: '0.74rem', color: 'var(--text-dim)' }}>
          Your paper wallet is empty — the first apply will seed it from a read-only snapshot of your holdings so there’s something to rotate from. Or stock it yourself on the Paper tab.
        </div>
      )}

      <div className="glass-card" style={{ padding: '0.4rem 0 0.2rem' }}>
        <div style={{ padding: '0.5rem 0.9rem', display: 'flex', justifyContent: 'space-between' }}>
          <span className="eyebrow" style={{ margin: 0 }}>Ranked candidates</span>
          <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{buys} buy · {candidates.length} scanned</span>
        </div>
        {loading && candidates.length === 0 ? (
          <p style={{ margin: 0, padding: '1.4rem 0.9rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
            Scoring the market (trend · momentum · RSI · liquidity · volatility)…
          </p>
        ) : candidates.length === 0 ? (
          <p style={{ margin: 0, padding: '1.4rem 0.9rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
            No candidates right now — nothing cleared the entry filter. Check back later.
          </p>
        ) : (
          candidates.map((c) => <CandidateRow key={c.asset.id} c={c} onApply={apply} busy={busyId === c.asset.id} />)
        )}
      </div>

      <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        Candidates need confirmed trend + momentum, adequate liquidity/volume, and non-overheated RSI/volatility to score a BUY.
        This is decision support on your paper wallet — not financial advice, and never a real order.
      </p>
    </div>
  );
}
