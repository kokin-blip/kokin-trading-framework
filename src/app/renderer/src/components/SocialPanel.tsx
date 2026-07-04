import { useEffect, useState } from 'react';
import type { SocialConsensus, SocialView } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

type SocialStatus = Pick<SocialView, 'geminiConnected' | 'primaryConnected'>;

function fmtSignedPct(n: number): string {
  const v = Math.round(n * 100);
  return `${v >= 0 ? '+' : ''}${v}%`;
}

function fmtNum(n: number | null, dp = 0): string {
  if (n === null || !Number.isFinite(n)) return '-';
  return n.toLocaleString('en-US', { maximumFractionDigits: dp });
}

function verdictLabel(v: SocialConsensus['verdict']): string {
  if (v === 'strong_agree') return 'Strong agree';
  if (v === 'agree') return 'Agree';
  if (v === 'mixed') return 'Mixed';
  if (v === 'single_source') return 'Single source';
  return 'No data';
}

function sourceChip(on: boolean, label: string, note: string) {
  return (
    <span
      title={note}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        border: '1px solid var(--border)',
        borderRadius: '0.5rem',
        padding: '0.25rem 0.55rem',
        color: on ? 'var(--tier-low)' : 'var(--text-dim)',
        background: on ? 'rgba(52,211,153,0.08)' : 'var(--surface-2)',
        fontSize: '0.7rem',
        fontWeight: 650,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: on ? 'var(--tier-low)' : 'var(--text-dim)',
        }}
      />
      {label}
    </span>
  );
}

function ConsensusRow({ c }: { c: SocialConsensus }) {
  const positive = c.modifier >= 0;
  const color = c.verdict === 'mixed' ? '#fbbf24' : positive ? 'var(--tier-low)' : 'var(--tier-high)';
  const width = `${Math.max(4, Math.round(Math.abs(c.modifier) * 100))}%`;
  return (
    <div
      className="glass-card"
      style={{
        padding: '0.95rem 1.1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.65rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '1rem', color: 'var(--text)' }}>{c.symbol}</strong>
        <span
          style={{
            color,
            background: 'var(--surface-2)',
            border: `1px solid ${color}`,
            borderRadius: '0.45rem',
            padding: '0.15rem 0.45rem',
            fontSize: '0.62rem',
            fontWeight: 750,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          {verdictLabel(c.verdict)}
        </span>
        <span style={{ marginLeft: 'auto', color, fontWeight: 750, fontSize: '0.9rem' }}>
          {fmtSignedPct(c.modifier)}
        </span>
      </div>

      <div
        title="Bounded conviction modifier. It is not a trade signal by itself."
        style={{
          height: 6,
          borderRadius: 999,
          background: 'var(--surface-2)',
          overflow: 'hidden',
          border: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            width,
            height: '100%',
            marginLeft: positive ? '50%' : `calc(50% - ${width})`,
            background: color,
            opacity: 0.8,
          }}
        />
      </div>

      <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.78rem', lineHeight: 1.45 }}>
        {c.summary}
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '0.6rem',
          fontSize: '0.7rem',
          color: 'var(--text-dim)',
        }}
      >
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.5rem' }}>
          <strong style={{ color: 'var(--text-muted)' }}>Primary social read</strong>
          {c.signal ? (
            <div style={{ marginTop: '0.3rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span>Bull {fmtNum(c.signal.galaxyScore)}%</span>
              {c.signal.altRank !== null && <span>Trending #{fmtNum(c.signal.altRank)}</span>}
              <span>Sent {fmtSignedPct(c.signal.sentiment ?? 0)}</span>
            </div>
          ) : (
            <div style={{ marginTop: '0.3rem' }}>No usable metric for this coin.</div>
          )}
        </div>
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.5rem' }}>
          <strong style={{ color: 'var(--text-muted)' }}>AI check</strong>
          {c.judgment ? (
            <div style={{ marginTop: '0.3rem', lineHeight: 1.45 }}>
              <span style={{ textTransform: 'capitalize' }}>{c.judgment.stance}</span>
              <span> · conf {fmtNum(c.judgment.confidence * 100)}%</span>
              {c.judgment.rationale && <div>{c.judgment.rationale}</div>}
            </div>
          ) : (
            <div style={{ marginTop: '0.3rem' }}>Not connected or no read returned.</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SocialPanel() {
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [view, setView] = useState<SocialView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.kokincrypto.getSocialStatus().then(setStatus);
  }, []);

  async function run() {
    setLoading(true);
    setError(null);
    try {
      const next = await window.kokincrypto.getSocialConsensus();
      setView(next);
      setStatus({ geminiConnected: next.geminiConnected, primaryConnected: next.primaryConnected });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Social read failed.');
    } finally {
      setLoading(false);
    }
  }

  const connected = !!status && (status.geminiConnected || status.primaryConnected);
  const rows = view?.consensus ?? [];

  return (
    <div style={{ maxWidth: 1050, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Social · Intuition layer
          <InfoHint id="socialConsensus" />
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Read the crowd first, then let AI sanity-check it.
        </h1>
        <p style={{ margin: '0.6rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: 700, lineHeight: 1.55 }}>
          CoinGecko community signals (crowd sentiment, watchlist attention, trending) are the
          primary social read — free and keyless. Gemini is a secondary check that confirms,
          cautions, or explains it. Together they produce one conclusion; neither places trades
          or overrides the price, trend, regime, or paper-evidence gates.
        </p>
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        {sourceChip(!!status?.primaryConnected, 'CoinGecko social', 'Free, keyless primary source: crowd sentiment votes, watchlist attention, and trending rank.')}
        {sourceChip(!!status?.geminiConnected, 'Gemini check', 'Secondary qualitative check; uses the same key as the advisor.')}
        <button className="btn-primary" disabled={!connected || loading} onClick={() => void run()} style={{ marginLeft: 'auto' }}>
          {loading ? 'Reading...' : rows.length ? 'Refresh read' : 'Run read'}
        </button>
      </div>

      {!connected && (
        <div style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)', borderRadius: '0.6rem', padding: '0.8rem 1rem', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          The primary CoinGecko social read is free and keyless. Add a Gemini key in Settings for the
          secondary AI check. With no sources available, the normal free price/trend strategy runs unchanged.
        </div>
      )}

      {error && <div style={{ color: 'var(--tier-high)', fontSize: '0.78rem' }}>{error}</div>}

      {connected && rows.length === 0 && !loading && (
        <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.85rem' }}>
          Run a read to combine the primary CoinGecko social signal with the secondary Gemini check.
        </p>
      )}

      {loading && (
        <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.85rem' }}>
          Building the conclusion. CoinGecko is the primary read; Gemini checks each coin one at a time, so this can take a moment.
        </p>
      )}

      {rows.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
          {rows.map((c) => (
            <ConsensusRow key={c.symbol} c={c} />
          ))}
        </div>
      )}

      {view && (
        <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.68rem' }}>
          Last read {new Date(view.asOf).toLocaleTimeString()}. Social consensus is a conviction
          modifier only; trading defaults are still decided by the paper scoreboard.
        </p>
      )}
    </div>
  );
}
