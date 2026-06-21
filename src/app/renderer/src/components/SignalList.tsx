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

const TYPE_ICON: Record<SignalType, string> = {
  buy:   '↑',
  sell:  '↓',
  avoid: '✗',
  watch: '◎',
};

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
              gap: '0.25rem',
              background: bg,
              color,
              border: `1px solid ${color}30`,
              borderRadius: '0.375rem',
              fontSize: '0.7rem',
              fontWeight: 700,
              padding: '0.15rem 0.45rem',
              flexShrink: 0,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
            }}>
              {TYPE_ICON[sig.type]} {sig.type}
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
