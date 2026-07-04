import { useEffect, useMemo, useState } from 'react';
import { InfoHint } from './InfoHint';
import type { StrategyBacktestView, TrackResult, EquityPoint } from '../../../ipc-types';

type TrackKey = 'hold' | 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol';

const TRACKS: { key: TrackKey; label: string; color: string }[] = [
  { key: 'hold', label: 'Hold', color: 'var(--text-dim)' },
  { key: 'passive', label: 'Passive', color: '#60a5fa' },
  { key: 'signal', label: 'Signal', color: 'var(--accent)' },
  { key: 'momentum', label: 'Momentum', color: '#fbbf24' },
  { key: 'voltarget', label: 'Vol-target', color: '#a78bfa' },
  { key: 'trendvol', label: 'Trend+Vol', color: '#f472b6' },
];

function pct(n: number | null, dp = 1): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}
function ratio(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return n.toFixed(2);
}
function usd(n: number): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}
function pnlColor(n: number | null): string {
  if (n === null || n === 0) return 'var(--text-muted)';
  return n > 0 ? 'var(--tier-low)' : 'var(--tier-high)';
}

const W = 720;
const H = 200;
const PAD = 6;

/** Normalize a curve to start=100 and map to an SVG path over a shared y-range. */
function linePath(eq: EquityPoint[], lo: number, hi: number, n: number): string {
  if (eq.length === 0) return '';
  const first = eq[0]!.value || 1;
  const span = hi - lo || 1;
  const xStep = n > 1 ? (W - PAD * 2) / (n - 1) : 0;
  return eq
    .map((p, i) => {
      const norm = (p.value / first) * 100;
      const x = PAD + i * xStep;
      const y = H - PAD - ((norm - lo) / span) * (H - PAD * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function Chart({ view }: { view: StrategyBacktestView }) {
  const { paths, lo, hi, n } = useMemo(() => {
    const curves: Record<TrackKey, EquityPoint[]> = {
      hold: view.hold.equity,
      passive: view.passive.equity,
      signal: view.signal.equity,
      momentum: view.momentum.equity,
      voltarget: view.voltarget.equity,
      trendvol: view.trendvol.equity,
    };
    const norms: number[] = [];
    for (const k of Object.keys(curves) as TrackKey[]) {
      const eq = curves[k];
      const first = eq[0]?.value || 1;
      for (const p of eq) norms.push((p.value / first) * 100);
    }
    const lo = norms.length ? Math.min(...norms) : 90;
    const hi = norms.length ? Math.max(...norms) : 110;
    const n = Math.max(
      view.hold.equity.length,
      view.passive.equity.length,
      view.signal.equity.length,
      view.momentum.equity.length,
      view.voltarget.equity.length,
      view.trendvol.equity.length,
    );
    const paths = TRACKS.map((t) => ({ ...t, d: linePath(curves[t.key], lo, hi, n) }));
    return { paths, lo, hi, n };
  }, [view]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
      {/* 100 baseline (starting value) */}
      {hi > 100 && lo < 100 && (
        <line
          x1={PAD}
          x2={W - PAD}
          y1={H - PAD - ((100 - lo) / (hi - lo || 1)) * (H - PAD * 2)}
          y2={H - PAD - ((100 - lo) / (hi - lo || 1)) * (H - PAD * 2)}
          stroke="var(--border)"
          strokeDasharray="3 5"
        />
      )}
      {paths.map((p) => (p.d ? <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth={p.key === 'hold' || p.key === 'passive' ? 1.6 : 2.2} strokeLinejoin="round" /> : null))}
      <title>{`${n} days, normalized to 100`}</title>
    </svg>
  );
}

function MetricsTable({ view }: { view: StrategyBacktestView }) {
  const tracks: { key: TrackKey; label: string; color: string; r: TrackResult }[] = TRACKS.map((t) => ({
    ...t,
    r: view[t.key],
  }));
  // Winner = highest Sortino (nulls last).
  const bestSortino = Math.max(...tracks.map((t) => t.r.metrics.sortino ?? -Infinity));

  const head: React.CSSProperties = { fontSize: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)', textAlign: 'right' };
  const cell: React.CSSProperties = { fontSize: '0.78rem', textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr repeat(6, minmax(54px, auto))', gap: '0.4rem 0.9rem', alignItems: 'center', marginTop: '0.5rem' }}>
      <span />
      <span style={head}>
        Return
      </span>
      <span style={head}>Max DD</span>
      <span style={head}>Est. cost</span>
      <span style={{ ...head, display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
        Sharpe<InfoHint id="sharpe" align="right" />
      </span>
      <span style={{ ...head, display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
        Sortino<InfoHint id="sortino" align="right" />
      </span>
      <span style={{ ...head, display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
        Calmar<InfoHint id="calmar" align="right" />
      </span>
      {tracks.map((t) => {
        const wins = t.r.metrics.sortino !== null && t.r.metrics.sortino === bestSortino;
        return (
          <div key={t.key} style={{ display: 'contents' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: wins ? 700 : 500 }}>
              <span style={{ width: 10, height: 3, background: t.color, borderRadius: 2 }} />
              {t.label}
              {wins && <span style={{ fontSize: '0.56rem', fontWeight: 700, color: 'var(--accent)' }}>BEST</span>}
            </span>
            <span style={{ ...cell, color: pnlColor(t.r.metrics.totalReturnPct) }}>{pct(t.r.metrics.totalReturnPct)}</span>
            <span style={{ ...cell, color: 'var(--tier-high)' }}>{pct(t.r.metrics.maxDrawdownPct)}</span>
            <span style={{ ...cell, color: t.r.costs.totalCostUsd > 0 ? 'var(--text-muted)' : 'var(--text-dim)' }}>
              {usd(t.r.costs.totalCostUsd)}
            </span>
            <span style={cell}>{ratio(t.r.metrics.sharpe)}</span>
            <span style={{ ...cell, fontWeight: wins ? 700 : 500, color: wins ? 'var(--accent)' : 'var(--text)' }}>{ratio(t.r.metrics.sortino)}</span>
            <span style={cell}>{ratio(t.r.metrics.calmar)}</span>
          </div>
        );
      })}
    </div>
  );
}

const VERDICT: Record<
  StrategyBacktestView['significance']['verdict'],
  { label: string; color: string; bg: string }
> = {
  significant: { label: 'REAL EDGE', color: 'var(--tier-low)', bg: 'rgba(52,211,153,0.10)' },
  inconclusive: { label: 'UNPROVEN', color: '#fbbf24', bg: 'rgba(251,191,36,0.10)' },
  no_edge: { label: 'NO EDGE', color: 'var(--text-muted)', bg: 'var(--surface-2)' },
  insufficient_data: { label: 'TOO SHORT', color: 'var(--text-muted)', bg: 'var(--surface-2)' },
};

function SignificanceBanner({ s }: { s: StrategyBacktestView['significance'] }) {
  const v = VERDICT[s.verdict];
  const pctv = (x: number | null) => (x === null || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`);
  return (
    <div
      style={{
        marginTop: '0.7rem',
        padding: '0.7rem 0.85rem',
        borderRadius: '0.6rem',
        background: v.bg,
        border: `1px solid ${v.color}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 750,
            letterSpacing: '0.05em',
            color: v.color,
            border: `1px solid ${v.color}`,
            borderRadius: '0.4rem',
            padding: '0.1rem 0.4rem',
          }}
        >
          {v.label}
        </span>
        <span style={{ fontSize: '0.62rem', fontWeight: 650, color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
          Significance
          <InfoHint id="significance" align="left" />
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.64rem', color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums' }}>
          DSR {pctv(s.dsr)} · PSR {pctv(s.psr)} · {s.trials} tracks · {s.sampleDays}d
        </span>
      </div>
      <p style={{ margin: '0.45rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{s.note}</p>
    </div>
  );
}

const WF_VERDICT: Record<
  StrategyBacktestView['walkForward']['verdict'],
  { label: string; color: string; bg: string }
> = {
  adds_value: { label: 'ADDS VALUE', color: 'var(--tier-low)', bg: 'rgba(52,211,153,0.10)' },
  matches_passive: { label: 'NO EDGE', color: '#fbbf24', bg: 'rgba(251,191,36,0.10)' },
  lags_passive: { label: 'HURTS', color: 'var(--tier-high)', bg: 'rgba(248,113,113,0.10)' },
  insufficient_data: { label: 'TOO SHORT', color: 'var(--text-muted)', bg: 'var(--surface-2)' },
};

function WalkForwardBanner({ w }: { w: StrategyBacktestView['walkForward'] }) {
  if (w.verdict === 'insufficient_data' && w.oosFolds === 0) return null;
  const v = WF_VERDICT[w.verdict];
  const f1 = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
  return (
    <div
      style={{
        marginTop: '0.5rem',
        padding: '0.7rem 0.85rem',
        borderRadius: '0.6rem',
        background: v.bg,
        border: `1px solid ${v.color}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
        <span
          style={{
            fontSize: '0.58rem',
            fontWeight: 750,
            letterSpacing: '0.05em',
            color: v.color,
            border: `1px solid ${v.color}`,
            borderRadius: '0.4rem',
            padding: '0.1rem 0.4rem',
          }}
        >
          {v.label}
        </span>
        <span style={{ fontSize: '0.62rem', fontWeight: 650, color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
          Out-of-sample (walk-forward)
          <InfoHint id="walkForward" align="left" />
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.64rem', color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums' }}>
          pick {f1(w.walkForwardReturnPct)} · hold {f1(w.holdReturnPct)} · passive {f1(w.passiveReturnPct)} · {w.oosFolds} folds
        </span>
      </div>
      <p style={{ margin: '0.45rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{w.note}</p>
    </div>
  );
}

const CADENCES = [7, 14, 30];
const BASED_ON_LABEL: Record<StrategyBacktestView['basedOn'], string> = {
  targets: 'your allocation targets',
  holdings: 'your current holdings (equal-weight)',
  majors: 'the majors (equal-weight) — set targets or add holdings to personalize',
};

export function StrategyBacktestCard() {
  const [view, setView] = useState<StrategyBacktestView | null>(null);
  const [loading, setLoading] = useState(true);
  const [cadence, setCadence] = useState(14);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void window.kokincrypto.getStrategyBacktest(cadence).then((v) => {
      if (alive) {
        setView(v);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [cadence]);

  const hasData = view !== null && view.days >= 2 && view.assets.length > 0;

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span className="eyebrow">
          Strategy backtest · signal vs momentum vs passive
          <InfoHint id="strategyBacktest" />
        </span>
        <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: '0.5rem', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          {CADENCES.map((c) => (
            <button
              key={c}
              onClick={() => setCadence(c)}
              style={{
                background: cadence === c ? 'var(--accent-soft)' : 'transparent',
                color: cadence === c ? 'var(--accent)' : 'var(--text-muted)',
                border: 'none',
                borderRadius: '0.4rem',
                padding: '0.15rem 0.5rem',
                fontSize: '0.66rem',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {c}d
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p style={{ margin: '0.9rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Running the backtest over daily history… (first run fetches closes — a few seconds.)
        </p>
      ) : !hasData ? (
        <p style={{ margin: '0.9rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Not enough daily history yet to backtest (need ~200 days past the trend warmup). Try again later.
        </p>
      ) : (
        <>
          <div style={{ marginTop: '0.7rem' }}>
            <Chart view={view} />
          </div>
          <MetricsTable view={view} />
          <SignificanceBanner s={view.significance} />
          <WalkForwardBanner w={view.walkForward} />
          {(() => {
            const tracks = [
              { label: 'Hold', ret: view.hold.metrics.totalReturnPct },
              { label: 'Passive', ret: view.passive.metrics.totalReturnPct },
              { label: 'Signal', ret: view.signal.metrics.totalReturnPct },
              { label: 'Momentum', ret: view.momentum.metrics.totalReturnPct },
              { label: 'Vol-target', ret: view.voltarget.metrics.totalReturnPct },
              { label: 'Trend+Vol', ret: view.trendvol.metrics.totalReturnPct },
            ];
            const allDown = tracks.every((t) => t.ret < 0);
            const best = tracks.reduce((a, b) => (b.ret > a.ret ? b : a));
            return allDown ? (
              <p style={{ margin: '0.6rem 0 0', fontSize: '0.68rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Every strategy is down over this window — it’s an all-bear stretch. In a market with no upside, risk ratios
                (Sortino/Calmar) get unreliable, so read <strong>return + max drawdown</strong>:{' '}
                <strong style={{ color: 'var(--tier-low)' }}>{best.label} preserved the most capital</strong>{' '}
                ({pct(best.ret)}).
              </p>
            ) : null;
          })()}
          <p style={{ margin: '0.7rem 0 0', fontSize: '0.64rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            {view.days} tradeable days · rebalanced every {view.rebalanceEveryDays}d · based on {BASED_ON_LABEL[view.basedOn]}.
            {view.cashAprPct > 0
              ? ` Defensive cash is credited ${view.cashAprPct}% APR (your Settings assumption — e.g. USDC rewards).`
              : ' Defensive cash is assumed to earn nothing (set a cash-yield APR in Settings to model USDC rewards).'}
            Returns are net of estimated fee/spread/slippage. Ranked on <strong>Sortino</strong> (return per unit of downside) — most meaningful once the window includes an up-market.
            History is fetched from Coinbase back up to ~8 years and cached locally, so the window grows to span full market cycles. Simulated, look-ahead-free; past results don’t predict the future.
          </p>
        </>
      )}
    </div>
  );
}
