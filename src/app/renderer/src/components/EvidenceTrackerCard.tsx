import { useEffect, useMemo, useState } from 'react';
import { InfoHint } from './InfoHint';
import type { EvidenceTrackerView } from '../../../ipc-types';

const W = 720;
const H = 90;
const PAD = 8;

/** DSR-over-time sparkline with the 95% gate line. */
function DsrTrail({ view }: { view: EvidenceTrackerView }) {
  const points = useMemo(
    () => view.history.filter((h) => h.dsr !== null && Number.isFinite(h.dsr)),
    [view],
  );
  if (points.length < 2) return null;

  const y = (dsr: number) => H - PAD - dsr * (H - PAD * 2);
  const xStep = (W - PAD * 2) / (points.length - 1);
  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(PAD + i * xStep).toFixed(1)},${y(p.dsr!).toFixed(1)}`)
    .join(' ');

  return (
    <div style={{ marginTop: '0.6rem' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
        <line x1={PAD} x2={W - PAD} y1={y(0.95)} y2={y(0.95)} stroke="var(--tier-low)" strokeDasharray="4 5" strokeWidth={1} />
        <text x={W - PAD} y={y(0.95) - 4} textAnchor="end" fontSize={10} fill="var(--tier-low)">
          95% gate
        </text>
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
        <title>Deflated Sharpe over time ({points.length} recorded days)</title>
      </svg>
      <p style={{ margin: '0.2rem 0 0', fontSize: '0.6rem', color: 'var(--text-dim)' }}>
        DSR trail · {points.length} recorded day{points.length === 1 ? '' : 's'} · recorded each time the scoreboard runs
      </p>
    </div>
  );
}

/**
 * Evidence tracker — the visible path to the LIVE gate. Renders the four-check
 * checklist for the latest scoreboard run and the recorded DSR trail toward
 * the 95% bar. Meeting the bar unlocks nothing; it earns a conversation.
 */
export function EvidenceTrackerCard() {
  const [view, setView] = useState<EvidenceTrackerView | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void window.kokincrypto.getEvidenceTracker().then((v) => {
      if (alive) setView(v);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!view) {
    return (
      <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
        <span className="eyebrow">Evidence tracker · path to live</span>
        <p style={{ margin: '0.7rem 0 0', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
          Scoring the latest backtest against the live-trading evidence bar…
        </p>
      </div>
    );
  }

  const { gate } = view;
  const metCount = gate.items.filter((i) => i.met).length;
  async function exportReport() {
    setMsg(null);
    const r = await window.kokincrypto.exportEvidenceReport();
    setMsg(r.ok ? `Report exported: ${r.path}` : r.error ?? 'Export cancelled.');
  }

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span className="eyebrow">Evidence tracker · path to live</span>
        <InfoHint id="evidenceTracker" />
        <button
          type="button"
          onClick={() => void exportReport()}
          style={{
            background: 'transparent',
            border: '1px solid var(--border)',
            borderRadius: '0.5rem',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '0.66rem',
            padding: '0.18rem 0.5rem',
          }}
        >
          Export report
        </button>
        <span
          style={{
            marginLeft: 'auto',
            fontSize: '0.62rem',
            fontWeight: 750,
            letterSpacing: '0.04em',
            color: gate.allMet ? 'var(--tier-low)' : '#fbbf24',
            border: `1px solid ${gate.allMet ? 'var(--tier-low)' : '#fbbf24'}`,
            borderRadius: '0.4rem',
            padding: '0.12rem 0.45rem',
          }}
        >
          {metCount}/{gate.items.length} CHECKS MET
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.75rem' }}>
        {gate.items.map((item) => (
          <div key={item.id} style={{ display: 'flex', gap: '0.55rem', alignItems: 'baseline' }}>
            <span
              style={{
                fontSize: '0.8rem',
                fontWeight: 800,
                color: item.met ? 'var(--tier-low)' : 'var(--text-dim)',
                width: 14,
                flexShrink: 0,
              }}
            >
              {item.met ? '✓' : '○'}
            </span>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: 650, color: item.met ? 'var(--text)' : 'var(--text-muted)' }}>
                {item.label}
              </div>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>{item.detail}</div>
            </div>
          </div>
        ))}
      </div>

      <DsrTrail view={view} />

      <p style={{ margin: '0.7rem 0 0', fontSize: '0.66rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {gate.summary}
      </p>
      {msg && <p style={{ margin: '0.35rem 0 0', fontSize: '0.62rem', color: 'var(--accent)', wordBreak: 'break-word' }}>{msg}</p>}
    </div>
  );
}
