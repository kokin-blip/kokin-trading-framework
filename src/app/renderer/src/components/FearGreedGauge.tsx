import { useState, useEffect } from 'react';
import type { FearGreed } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

/** Color for a 0–100 sentiment value (red fear → amber → green greed). */
function valueColor(v: number): string {
  if (v < 25) return 'var(--tier-high)';
  if (v < 45) return 'var(--tier-medium)';
  if (v < 55) return 'var(--text-muted)';
  if (v < 75) return 'var(--tier-low)';
  return 'var(--tier-low)';
}

function ago(ms: number): string {
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function FearGreedGauge() {
  const [fg, setFg] = useState<FearGreed | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokincrypto.getFearGreedIndex().then((v) => {
        if (!alive) return;
        setFg(v);
        setLoaded(true);
      });
    };
    load();
    const t = setInterval(load, 10 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem', flex: '1 1 240px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <span className="eyebrow">Fear &amp; Greed</span>
        <InfoHint id="fearGreed" />
      </div>

      {!fg ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          {loaded ? 'Sentiment unavailable right now.' : 'Loading…'}
        </p>
      ) : (
        <div style={{ marginTop: '0.8rem' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
            <span style={{ fontSize: '2rem', fontWeight: 700, color: valueColor(fg.value), lineHeight: 1 }}>
              {fg.value}
            </span>
            <span style={{ fontSize: '0.9rem', fontWeight: 600, color: valueColor(fg.value) }}>
              {fg.classification}
            </span>
          </div>

          {/* Gradient track with a marker at value/100 */}
          <div style={{ position: 'relative', marginTop: '0.9rem' }}>
            <div
              style={{
                height: 8,
                borderRadius: 4,
                background:
                  'linear-gradient(90deg, var(--tier-high) 0%, var(--tier-medium) 45%, var(--tier-low) 100%)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: -3,
                left: `calc(${Math.min(100, Math.max(0, fg.value))}% - 7px)`,
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: 'var(--text)',
                border: '2px solid var(--surface-2)',
                boxShadow: '0 1px 4px rgba(0,0,0,0.5)',
              }}
            />
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: '0.4rem',
              fontSize: '0.6rem',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--text-dim)',
            }}
          >
            <span>Extreme fear</span>
            <span>Extreme greed</span>
          </div>
          <div style={{ marginTop: '0.5rem', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            Updated {ago(fg.updatedAt)} · alternative.me
          </div>
        </div>
      )}
    </div>
  );
}
