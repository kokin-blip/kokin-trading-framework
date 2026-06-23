import { useState, useEffect } from 'react';
import type { FearGreed } from '../../../ipc-types';

// ---------------------------------------------------------------------------
// Crypto Fear & Greed gauge — broad-market risk appetite, as dashboard context.
// 0 = extreme fear (degens risk-off), 100 = extreme greed (risk-on). Decision
// support, not a trade trigger.
// ---------------------------------------------------------------------------

/** Color for a 0–100 reading: red fear → muted neutral → green greed. */
function colorFor(value: number): string {
  if (value < 25) return 'var(--tier-high)'; // extreme fear
  if (value < 45) return '#fbbf24'; // fear (amber)
  if (value < 55) return 'var(--text-muted)'; // neutral
  if (value < 75) return 'var(--tier-low)'; // greed
  return 'var(--accent)'; // extreme greed
}

export function FearGreedGauge() {
  const [fg, setFg] = useState<FearGreed | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.pumpdeck.getFearGreedIndex().then((v) => {
        if (!alive) return;
        setFg(v);
        setLoaded(true);
      });
    };
    load();
    const t = setInterval(load, 10 * 60_000); // index moves daily; refresh gently
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // Nothing to show until we have a reading (keeps the band tidy on cold start).
  if (!loaded || !fg) return null;

  const color = colorFor(fg.value);
  return (
    <div
      title="Crypto Fear & Greed Index — broad-market risk appetite. Low = fearful (degens risk-off), high = greedy (risk-on). Context, not a trade signal."
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        minWidth: 0,
        borderTop: '1px solid var(--border)',
        paddingTop: '0.6rem',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', flexShrink: 0 }}>
        <span className="eyebrow">Fear &amp; Greed</span>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>market mood</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexShrink: 0 }}>
        <span
          style={{
            fontSize: '1.4rem',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color,
            lineHeight: 1,
          }}
        >
          {fg.value}
        </span>
        <span style={{ fontSize: '0.72rem', fontWeight: 600, color }}>{fg.classification}</span>
      </div>
      {/* Gradient track with a marker at the current value */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minWidth: 90,
          height: 6,
          borderRadius: 9999,
          background:
            'linear-gradient(90deg, var(--tier-high), #fbbf24, var(--tier-low), var(--accent))',
          opacity: 0.55,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: '50%',
            left: `${fg.value}%`,
            transform: 'translate(-50%, -50%)',
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: color,
            border: '2px solid var(--bg)',
            boxShadow: `0 0 6px ${color}`,
          }}
        />
      </div>
    </div>
  );
}
