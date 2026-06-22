import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiBudget, ApiStatus } from '../../../ipc-types';

const POLL_MS = 2000;

/** Pick a bar color from how much budget is left (green → amber → red). */
function barColor(ratio: number): string {
  if (ratio <= 0.1) return 'var(--tier-high)';
  if (ratio <= 0.25) return 'var(--tier-medium)';
  return 'var(--accent)';
}

function MeteredBar({ remaining, capacity, window }: { remaining: number; capacity: number; window: string }) {
  const ratio = Math.max(0, Math.min(1, remaining / capacity));
  const pct = Math.round(ratio * 100);
  return (
    <>
      <div
        style={{
          position: 'relative',
          height: 8,
          borderRadius: 999,
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          overflow: 'hidden',
        }}
      >
        <motion.div
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: [0.32, 0.72, 0, 1] }}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            borderRadius: 999,
            background: `linear-gradient(90deg, ${barColor(ratio)}, color-mix(in srgb, ${barColor(ratio)} 60%, #000))`,
            boxShadow: `0 0 10px -2px ${barColor(ratio)}`,
          }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
        <span>
          <span style={{ color: 'var(--text)', fontWeight: 600 }}>{remaining.toLocaleString()}</span>
          {' / '}
          {capacity.toLocaleString()} requests left
        </span>
        <span style={{ color: 'var(--text-dim)' }}>refills every {window}</span>
      </div>
    </>
  );
}

function BudgetCard({ b }: { b: ApiBudget }) {
  return (
    <div
      className="glass-card"
      style={{
        padding: '1rem 1.125rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        opacity: b.active ? 1 : 0.62,
      }}
    >
      {/* Title row */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text)' }}>{b.label}</span>
        <span
          style={{
            fontSize: '0.5625rem',
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: b.active ? 'var(--accent)' : 'var(--text-dim)',
            border: `1px solid ${b.active ? 'var(--border-bright)' : 'var(--border)'}`,
            borderRadius: 999,
            padding: '0.05rem 0.4rem',
          }}
        >
          {b.active ? 'Live' : 'Idle'}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
          {b.sessionCount.toLocaleString()} this session
        </span>
      </div>

      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{b.note}</p>

      {b.capacity !== null && b.capacity > 0 ? (
        <MeteredBar remaining={b.remaining} capacity={b.capacity} window={b.window} />
      ) : (
        // Unmetered: show the running session counter instead of a bar.
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
          <span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text)', letterSpacing: '-0.02em' }}>
            {b.remaining.toLocaleString()}
          </span>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>calls this {b.window} · no fixed quota</span>
        </div>
      )}
    </div>
  );
}

export function ApiUsage() {
  const [status, setStatus] = useState<ApiStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.pumpdeck.getApiStatus().then((s) => {
        if (alive) setStatus(s);
      });
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
      <div>
        <h2 className="section-title" style={{ marginBottom: '0.3rem' }}>API usage</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
          How many requests are left before each provider's rate window resets. Bars deplete as the live
          feed scores tokens and refill automatically.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.875rem' }}>
        {status?.budgets.map((b) => <BudgetCard key={b.id} b={b} />)}
      </div>

      {status && (
        <p style={{ margin: 0, fontSize: '0.6875rem', color: 'var(--text-dim)' }}>
          Updated {new Date(status.sampledAt).toLocaleTimeString()} · refreshes every {POLL_MS / 1000}s
        </p>
      )}
    </div>
  );
}
