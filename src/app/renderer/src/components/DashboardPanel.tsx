import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { InfoHint } from './InfoHint';
import { PaperAutoCard } from './PaperAutoCard';
import { FearGreedGauge } from './FearGreedGauge';
import type {
  PortfolioView,
  DashboardMover,
  LongTermSignal,
  LongTermAction,
  Allocation,
} from '../../../ipc-types';

function fmtUsd(n: number | null, dp = 2): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(6);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function signed(n: number | null): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function pct(n: number | null, dp = 1): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}

/** A rotating accent palette for the allocation bars. */
const ALLOC_COLORS = [
  'var(--accent)',
  'var(--tier-low)',
  'var(--tier-medium)',
  'var(--tier-high)',
  '#7c9cff',
  '#c084fc',
  '#22d3ee',
  '#f472b6',
];

const ACTION_COLOR: Record<LongTermAction, string> = {
  accumulate: 'var(--tier-low)',
  hold: 'var(--text-muted)',
  trim: 'var(--tier-medium)',
  exit: 'var(--tier-high)',
};

function pnlColor(n: number | null): string {
  if (n === null) return 'var(--text-muted)';
  return n >= 0 ? 'var(--tier-low)' : 'var(--tier-high)';
}

// ── Hero ────────────────────────────────────────────────────────────────────

function Hero({ p }: { p: PortfolioView }) {
  const up = (p.totalUnrealizedPnlUsd ?? 0) >= 0;
  return (
    <div
      className="glass-card"
      style={{
        padding: '1.5rem 1.75rem',
        display: 'flex',
        gap: '3rem',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(120% 120% at 0% 0%, ${up ? 'rgba(var(--accent-rgb),0.10)' : 'rgba(239,68,68,0.08)'}, transparent 55%)`,
          pointerEvents: 'none',
        }}
      />
      <div style={{ position: 'relative' }}>
        <span className="eyebrow">Total value</span>
        <div
          style={{
            fontSize: '2.4rem',
            fontWeight: 700,
            letterSpacing: '-0.03em',
            color: 'var(--text)',
            lineHeight: 1.05,
          }}
        >
          {fmtUsd(p.totalValueUsd, 0)}
        </div>
      </div>
      <div style={{ position: 'relative' }}>
        <span className="eyebrow">
          Unrealized P&amp;L
          <InfoHint id="unrealizedPnl" />
        </span>
        <div style={{ fontSize: '1.5rem', fontWeight: 700, color: pnlColor(p.totalUnrealizedPnlUsd) }}>
          {signed(p.totalUnrealizedPnlUsd)}{' '}
          {p.totalUnrealizedPnlPct !== null && (
            <span style={{ fontSize: '0.9rem' }}>({pct(p.totalUnrealizedPnlPct)})</span>
          )}
        </div>
      </div>
      <div style={{ position: 'relative' }}>
        <span className="eyebrow">Cost basis</span>
        <div style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--text-muted)' }}>
          {fmtUsd(p.totalCostUsd, 0)}
        </div>
      </div>
    </div>
  );
}

// ── Allocation ────────────────────────────────────────────────────────────────

function Allocation({ p, allocation }: { p: PortfolioView; allocation: Allocation | null }) {
  const total = p.totalValueUsd;
  // Prefer the allocation view's slices (they carry target + drift); fall back to
  // raw holdings when targets haven't loaded yet.
  const rows =
    allocation && allocation.slices.length > 0
      ? allocation.slices
          .filter((s) => s.valueUsd > 0)
          .map((s) => ({ symbol: s.asset.symbol, value: s.valueUsd, target: s.targetWeight, drift: s.driftPct }))
      : p.holdings
          .filter((h) => h.valueUsd !== null && h.valueUsd > 0)
          .map((h) => ({ symbol: h.asset.symbol, value: h.valueUsd as number, target: null as number | null, drift: null as number | null }));
  const hasTargets = rows.some((r) => r.target !== null);

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem', flex: '1 1 320px' }}>
      <span className="eyebrow">
        Allocation{hasTargets ? ' · actual vs target' : ''}
        <InfoHint id={hasTargets ? 'drift' : 'allocation'} />
      </span>
      {rows.length === 0 || total <= 0 ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          No priced holdings to weigh yet.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', marginTop: '0.9rem' }}>
          {/* Stacked weight bar; a notch marks each holding's target share. */}
          <div style={{ display: 'flex', height: 10, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
            {rows.map((r, i) => (
              <div
                key={r.symbol}
                title={`${r.symbol} ${((r.value / total) * 100).toFixed(1)}%${r.target !== null ? ` · target ${(r.target * 100).toFixed(0)}%` : ''}`}
                style={{
                  position: 'relative',
                  width: `${(r.value / total) * 100}%`,
                  background: ALLOC_COLORS[i % ALLOC_COLORS.length],
                }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {rows.map((r, i) => {
              const actualPct = (r.value / total) * 100;
              return (
                <div key={r.symbol} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem' }}>
                  <span style={{ width: 9, height: 9, borderRadius: 3, background: ALLOC_COLORS[i % ALLOC_COLORS.length], flexShrink: 0 }} />
                  <strong style={{ minWidth: 44 }}>{r.symbol}</strong>
                  <span style={{ flex: 1, color: 'var(--text-dim)' }}>{fmtUsd(r.value, 0)}</span>
                  {r.target !== null && (
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                      {actualPct.toFixed(0)}→{(r.target * 100).toFixed(0)}%
                    </span>
                  )}
                  {r.drift !== null ? (
                    <span style={{ fontWeight: 700, minWidth: 52, textAlign: 'right', color: Math.abs(r.drift) < 0.5 ? 'var(--text-dim)' : r.drift > 0 ? '#fbbf24' : '#60a5fa' }}>
                      {r.drift >= 0 ? '+' : '−'}{Math.abs(r.drift).toFixed(1)}pp
                    </span>
                  ) : (
                    <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>{actualPct.toFixed(1)}%</span>
                  )}
                </div>
              );
            })}
          </div>
          {hasTargets && (
            <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-dim)' }}>
              Drift = actual − target (pp). <span style={{ color: '#fbbf24' }}>Amber</span> overweight,{' '}
              <span style={{ color: '#60a5fa' }}>blue</span> underweight.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ── Top movers ──────────────────────────────────────────────────────────────

function Movers({ movers }: { movers: DashboardMover[] | null }) {
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem', flex: '1 1 320px' }}>
      <span className="eyebrow">
        Top movers · 24h
        <InfoHint id="topMovers" />
      </span>
      {movers === null ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>Loading…</p>
      ) : movers.length === 0 ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          No held assets to track.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.9rem' }}>
          {movers.slice(0, 6).map((m) => (
            <div
              key={m.assetId}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr auto auto',
                gap: '0.6rem',
                alignItems: 'center',
                fontSize: '0.8rem',
              }}
            >
              <strong>{m.symbol}</strong>
              <span style={{ color: 'var(--text-dim)' }}>{fmtUsd(m.priceUsd)}</span>
              <span
                style={{
                  fontWeight: 700,
                  textAlign: 'right',
                  minWidth: 64,
                  color: pnlColor(m.change24hPct),
                }}
              >
                {pct(m.change24hPct)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Long-term regime ──────────────────────────────────────────────────────────

function Regime({ signals }: { signals: LongTermSignal[] | null }) {
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <span className="eyebrow">
        Long-term regime · majors
        <InfoHint id="regime" />
      </span>
      {signals === null ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Reading the tape…
        </p>
      ) : signals.length === 0 ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          No signals available right now.
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
            gap: '0.6rem',
            marginTop: '0.9rem',
          }}
        >
          {signals.map((s) => (
            <div
              key={s.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: '0.7rem',
                padding: '0.6rem 0.7rem',
                background: 'var(--surface-2)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '0.82rem' }}>{s.symbol}</strong>
                <span
                  style={{
                    fontSize: '0.6rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: ACTION_COLOR[s.action],
                  }}
                >
                  {s.action}
                </span>
              </div>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {fmtUsd(s.priceUsd)}
              </span>
              <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                {s.bull ? 'above' : 'below'} 200d · {s.regime}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export function DashboardPanel({ onGoToPortfolio }: { onGoToPortfolio: () => void }) {
  const [p, setP] = useState<PortfolioView | null>(null);
  const [movers, setMovers] = useState<DashboardMover[] | null>(null);
  const [regime, setRegime] = useState<LongTermSignal[] | null>(null);
  const [alloc, setAlloc] = useState<Allocation | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokintrader.getPortfolioView().then((v) => {
        if (alive) setP(v);
      });
      void window.kokintrader.getDashboardMovers().then((m) => {
        if (alive) setMovers(m);
      });
      void window.kokintrader.getAllocationView().then((a) => {
        if (alive) setAlloc(a.allocation);
      });
    };
    load();
    // Regime reuses the (cached, heavier) long-term engine — load once, lazily.
    void window.kokintrader.getLongTermSignals().then((s) => {
      if (alive) setRegime(s);
    });
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const empty = p !== null && p.holdings.length === 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{
        maxWidth: '1100px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.1rem',
      }}
    >
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Dashboard
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Your portfolio at a glance.
        </h1>
      </div>

      {empty ? (
        <>
        <div
          className="glass-card"
          style={{
            padding: '2.5rem 2rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
            alignItems: 'center',
          }}
        >
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Nothing tracked yet — add a holding to light up your dashboard.
          </p>
          <button className="btn-primary" onClick={onGoToPortfolio}>
            Add your first holding
          </button>
        </div>
        <FearGreedGauge />
        </>
      ) : (
        <>
          {p && <Hero p={p} />}
          <div style={{ display: 'flex', gap: '1.1rem', flexWrap: 'wrap' }}>
            {p && <Allocation p={p} allocation={alloc} />}
            <Movers movers={movers} />
            <FearGreedGauge />
          </div>
          <PaperAutoCard />
          <Regime signals={regime} />
          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            Live off free market data. Allocation shows actual-vs-target drift once you set targets in the Allocation tab.
          </p>
        </>
      )}
    </motion.div>
  );
}
