import { useEffect, useState } from 'react';
import { InfoHint } from './InfoHint';
import type { RealityCheckView, RealityNotice } from '../../../ipc-types';

const SEVERITY_STYLE: Record<RealityNotice['severity'], { color: string; bg: string; tag: string }> = {
  warn: { color: '#fbbf24', bg: 'rgba(251,191,36,0.08)', tag: 'HEADS UP' },
  info: { color: 'var(--text-dim)', bg: 'var(--surface-2)', tag: 'GOOD TO KNOW' },
};

/**
 * Honest, situation-aware disclaimers under the automation card: portfolio too
 * small for strategies to matter, unproven edge, concentration, the paper→live
 * gap. Renders nothing when there is nothing worth saying.
 */
export function RealityCheckCard() {
  const [view, setView] = useState<RealityCheckView | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.kokincrypto.getRealityCheck().then((v) => {
        if (alive) setView(v);
      });
    };
    tick();
    const t = setInterval(tick, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!view || view.notices.length === 0) return null;

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <span className="eyebrow">Reality check · before you trust any of this</span>
        <InfoHint id="realityCheck" />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.7rem' }}>
        {view.notices.map((n) => {
          const st = SEVERITY_STYLE[n.severity];
          return (
            <div
              key={n.kind}
              style={{
                padding: '0.6rem 0.75rem',
                borderRadius: '0.55rem',
                background: st.bg,
                border: `1px solid ${n.severity === 'warn' ? st.color : 'var(--border)'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '0.54rem',
                    fontWeight: 750,
                    letterSpacing: '0.05em',
                    color: st.color,
                    border: `1px solid ${st.color}`,
                    borderRadius: '0.35rem',
                    padding: '0.08rem 0.35rem',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {st.tag}
                </span>
                <span style={{ fontSize: '0.76rem', fontWeight: 650 }}>{n.title}</span>
              </div>
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
                {n.body}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
