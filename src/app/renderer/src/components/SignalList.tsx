import type { Signal, SignalType } from '../../../../app/ipc-types';

const TYPE_COLOR: Record<SignalType, string> = {
  buy:   '#22c55e',
  sell:  '#ef4444',
  avoid: '#ef4444',
  watch: '#f59e0b',
};

const TYPE_BG: Record<SignalType, string> = {
  buy:   'rgba(34,197,94,0.10)',
  sell:  'rgba(239,68,68,0.10)',
  avoid: 'rgba(239,68,68,0.10)',
  watch: 'rgba(245,158,11,0.10)',
};

function TypeIcon({ type }: { type: SignalType }) {
  const c = {
    width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 2.4,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  };
  if (type === 'buy') return <svg {...c}><path d="M7 17 17 7M9 7h8v8" /></svg>;
  if (type === 'sell') return <svg {...c}><path d="M7 7l10 10M17 9v8H9" /></svg>;
  if (type === 'avoid') return <svg {...c}><path d="M6 6 18 18M18 6 6 18" /></svg>;
  return <svg {...c}><circle cx="12" cy="12" r="3.2" /><path d="M2.5 12C4 8 7.5 5.5 12 5.5S20 8 21.5 12C20 16 16.5 18.5 12 18.5S4 16 2.5 12Z" /></svg>;
}

interface Props {
  signals: Signal[];
}

export function SignalList({ signals }: Props) {
  if (signals.length === 0) {
    return (
      <p style={{ color: 'var(--text-dim)', fontSize: '0.8125rem', margin: 0 }}>
        No signals computed yet.
      </p>
    );
  }

  // Sort: avoids first, then sell, watch, buy; then by confidence desc
  const ORDER: Record<SignalType, number> = { avoid: 0, sell: 1, watch: 2, buy: 3 };
  const sorted = [...signals].sort(
    (a, b) => ORDER[a.type] - ORDER[b.type] || b.confidence - a.confidence,
  );

  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {sorted.map((sig, i) => {
        const color = TYPE_COLOR[sig.type];
        const bg    = TYPE_BG[sig.type];
        return (
          <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem' }}>
            {/* Type badge */}
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              background: bg,
              color,
              border: `1px solid ${color}30`,
              borderRadius: '0.5rem',
              fontSize: '0.6875rem',
              fontWeight: 700,
              padding: '0.25rem 0.5rem',
              flexShrink: 0,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
            }}>
              <TypeIcon type={sig.type} /> {sig.type}
            </span>
            {/* Reason + confidence */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text)', lineHeight: 1.35 }}>
                {sig.reason}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginTop: '0.1rem' }}>
                {(sig.confidence * 100).toFixed(0)}% confidence
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
