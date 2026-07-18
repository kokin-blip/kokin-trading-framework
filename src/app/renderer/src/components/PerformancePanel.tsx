import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { InfoHint } from './InfoHint';
import type { BotView, PerformanceSummary, PortfolioSnapshot } from '../../../ipc-types';

function fmtUsd(n: number | null, dp = 0): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(2);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function signedUsd(n: number | null): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : '−'}${fmtUsd(Math.abs(n))}`;
}

function pct(n: number | null, dp = 1): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}

function readinessLabel(status: string | null | undefined): string {
  if (status === 'clears_paper_gate') return 'Clears paper gate';
  if (status === 'watching') return 'Watching';
  return 'Not ready';
}

function pnlColor(n: number | null): string {
  if (n === null || n === 0) return 'var(--text-muted)';
  return n > 0 ? 'var(--tier-low)' : 'var(--tier-high)';
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ── Value-over-time chart ─────────────────────────────────────────────────────

const W = 720;
const H = 220;
const PAD = 8;

function path(series: PortfolioSnapshot[], pick: (s: PortfolioSnapshot) => number, lo: number, hi: number): string {
  if (series.length === 0) return '';
  const span = hi - lo || 1;
  const xStep = series.length > 1 ? (W - PAD * 2) / (series.length - 1) : 0;
  return series
    .map((s, i) => {
      const x = PAD + i * xStep;
      const y = H - PAD - ((pick(s) - lo) / span) * (H - PAD * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function Chart({ series }: { series: PortfolioSnapshot[] }) {
  const { lo, hi, valuePath, costPath, areaPath, up } = useMemo(() => {
    const values = series.map((s) => s.valueUsd);
    const costs = series.map((s) => s.costUsd);
    const lo = Math.min(...values, ...costs);
    const hi = Math.max(...values, ...costs);
    const valuePath = path(series, (s) => s.valueUsd, lo, hi);
    const costPath = path(series, (s) => s.costUsd, lo, hi);
    const first = series[0]?.valueUsd ?? 0;
    const last = series[series.length - 1]?.valueUsd ?? 0;
    const area = valuePath ? `${valuePath} L${(W - PAD).toFixed(1)},${H - PAD} L${PAD},${H - PAD} Z` : '';
    return { lo, hi, valuePath, costPath, areaPath: area, up: last >= first };
  }, [series]);

  const stroke = up ? 'var(--tier-low)' : 'var(--tier-high)';
  const gid = up ? 'perfFillUp' : 'perfFillDown';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      {areaPath && <path d={areaPath} fill={`url(#${gid})`} />}
      {costPath && (
        <path d={costPath} fill="none" stroke="var(--text-dim)" strokeWidth="1.2" strokeDasharray="4 4" opacity="0.7" />
      )}
      {valuePath && <path d={valuePath} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />}
      <title>{`${fmtUsd(lo)} – ${fmtUsd(hi)}`}</title>
    </svg>
  );
}

// ── Stat card ─────────────────────────────────────────────────────────────────

function Stat({ label, value, hint, color }: { label: string; value: string; hint?: string; color?: string }) {
  return (
    <div className="glass-card" style={{ padding: '0.9rem 1.1rem', flex: '1 1 150px' }}>
      <span className="eyebrow">
        {label}
        {hint && <InfoHint id={hint} />}
      </span>
      <div style={{ fontSize: '1.25rem', fontWeight: 700, marginTop: '0.3rem', color: color ?? 'var(--text)' }}>
        {value}
      </div>
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

export function PerformancePanel() {
  const [perf, setPerf] = useState<PerformanceSummary | null>(null);
  const [bot, setBot] = useState<BotView | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokincrypto.getPerformanceView().then((p) => {
        if (alive) setPerf(p);
      });
      void window.kokincrypto.getBotView().then((v) => {
        if (alive) setBot(v);
      });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const enoughHistory = perf !== null && perf.series.length >= 2;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{ maxWidth: '1100px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}
    >
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Performance
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          How your portfolio has grown.
        </h1>
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
        <span className="eyebrow">Bot real-readiness · paper only</span>
        <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Status</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800 }}>{readinessLabel(bot?.realReadiness?.status)}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Net edge after costs</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{pct(bot?.realReadiness?.netEdgeAfterCostsPct ?? null)}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Annual cost drag</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{pct(bot?.realReadiness?.annualCostDragPct ?? null)}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Blocked edge/cost trades</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{bot?.plan?.blockedByProfitability ?? 0}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Forward paper days</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{bot?.realReadiness?.forwardPaperDays ?? 0}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Eligible decisions</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{bot?.realReadiness?.forwardPaperDecisions ?? 0}</div>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Paper fills</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{bot?.realReadiness?.forwardPaperFills ?? 0}</div>
          </div>
        </div>
      </div>

      {perf === null ? (
        <div className="glass-card" style={{ padding: '1.5rem' }}>
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.85rem' }}>Loading…</p>
        </div>
      ) : !enoughHistory ? (
        <div
          className="glass-card"
          style={{ padding: '2.5rem 2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '0.8rem', alignItems: 'center' }}
        >
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {perf.since === null
              ? 'No history yet. kokincrypto records your portfolio value each day you open it.'
              : `Tracking since ${fmtDate(perf.since)} — come back tomorrow to see your first trend.`}
          </p>
          <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-dim)', maxWidth: 420 }}>
            History is forward-only: it can’t show what your portfolio was worth before it started tracking.
            <InfoHint id="perfHistory" />
          </p>
        </div>
      ) : (
        <>
          {/* Hero: value + growth */}
          <div className="glass-card" style={{ padding: '1.4rem 1.6rem', display: 'flex', gap: '3rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
            <div>
              <span className="eyebrow">Current value</span>
              <div style={{ fontSize: '2.2rem', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--text)', lineHeight: 1.05 }}>
                {fmtUsd(perf.latestValueUsd)}
              </div>
            </div>
            <div>
              <span className="eyebrow">
                Market growth
                <InfoHint id="growthVsFlows" />
              </span>
              <div style={{ fontSize: '1.4rem', fontWeight: 700, color: pnlColor(perf.growthUsd) }}>
                {signedUsd(perf.growthUsd)}
              </div>
              <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                after {signedUsd(perf.netFlowUsd)} added/removed
              </span>
            </div>
            <div>
              <span className="eyebrow">Total P&amp;L</span>
              <div style={{ fontSize: '1.4rem', fontWeight: 700, color: pnlColor(perf.totalPnlUsd) }}>
                {signedUsd(perf.totalPnlUsd)}
              </div>
              <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>unrealized + realized</span>
            </div>
          </div>

          {/* Chart */}
          <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="eyebrow">
                Value over time
                <InfoHint id="perfHistory" />
              </span>
              <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                {perf.since !== null && `since ${fmtDate(perf.since)} · ${perf.series.length} days`}
              </span>
            </div>
            <div style={{ marginTop: '0.8rem' }}>
              <Chart series={perf.series} />
            </div>
            <div style={{ display: 'flex', gap: '1.2rem', marginTop: '0.6rem', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ width: 14, height: 2, background: 'var(--tier-low)', display: 'inline-block' }} /> value
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ width: 14, height: 0, borderTop: '1.5px dashed var(--text-dim)', display: 'inline-block' }} /> cost basis (money in)
              </span>
            </div>
          </div>

          {/* Stats */}
          <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap' }}>
            <Stat label="Period change" value={`${signedUsd(perf.periodChangeUsd)} (${pct(perf.periodChangePct)})`} color={pnlColor(perf.periodChangeUsd)} />
            <Stat label="Time-weighted return" value={pct(perf.timeWeightedReturnPct)} hint="twr" color={pnlColor(perf.timeWeightedReturnPct)} />
            <Stat label="Max drawdown" value={pct(perf.maxDrawdownPct)} hint="maxDrawdown" color={perf.maxDrawdownPct < 0 ? 'var(--tier-high)' : 'var(--text-muted)'} />
            <Stat label="Best / worst day" value={`${pct(perf.bestDayPct)} / ${pct(perf.worstDayPct)}`} />
          </div>

          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            Forward-only daily history, recorded each time you open the app. Growth strips out money you added so it reflects the market, not contributions.
          </p>
        </>
      )}
    </motion.div>
  );
}
