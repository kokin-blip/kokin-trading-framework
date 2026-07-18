import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { InfoHint } from './InfoHint';
import { FearGreedGauge } from './FearGreedGauge';
import { BotBuddy, botMoodFor } from './BotBuddy';
import type {
  PortfolioView,
  DashboardMover,
  LongTermSignal,
  LongTermAction,
  Allocation,
  BotView,
  NewsView,
  MultiWalletDashboardView,
  MultiWalletRefreshResult,
  WalletDashboardSummary,
} from '../../../ipc-types';

// ── Customizable layout ────────────────────────────────────────────────────
// Display-only preference (the engine never reads it) → localStorage, like the
// Iznob voice mute. Unknown ids from older builds are dropped on load.
type WidgetId = 'kokibot' | 'hero' | 'allocation' | 'movers' | 'feargreed' | 'regime' | 'news';
const ALL_WIDGETS: WidgetId[] = ['kokibot', 'hero', 'allocation', 'movers', 'feargreed', 'regime', 'news'];
const WIDGET_LABEL: Record<WidgetId, string> = {
  kokibot: 'Kokibot (the bot)',
  hero: 'Value & P&L',
  allocation: 'Allocation',
  movers: 'Top movers',
  feargreed: 'Fear & Greed',
  regime: 'Long-term regime',
  news: 'News & policy',
};
const LAYOUT_KEY = 'dashboard_layout_v1';

function loadLayout(): WidgetId[] {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return [...ALL_WIDGETS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...ALL_WIDGETS];
    const known = parsed.filter((x): x is WidgetId => ALL_WIDGETS.includes(x as WidgetId));
    const missing = ALL_WIDGETS.filter((id) => !known.includes(id));
    return [...known, ...missing];
  } catch {
    return [...ALL_WIDGETS];
  }
}

function saveLayout(layout: WidgetId[]): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // storage full/blocked — layout just won't persist
  }
}

/** Compact Kokibot card for the dashboard; click-through to the Bot tab. */
function KokibotWidget({ onGoToBot }: { onGoToBot?: (() => void) | undefined }) {
  const [view, setView] = useState<BotView | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.kokincrypto.getBotView().then((v) => {
        if (alive) setView(v);
      });
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const label = view?.state.resolvedStrategy
    ? { passive: 'Passive', signal: 'Signal', momentum: 'Momentum', voltarget: 'Vol-target', trendvol: 'Trend+Vol' }[view.state.resolvedStrategy] ?? view.state.resolvedStrategy
    : '—';
  const { mood, line } = botMoodFor(view, label);
  return (
    <div className="glass-card" style={{ padding: '0.9rem 1.1rem', display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
      <BotBuddy mood={mood} line={line} />
      {onGoToBot && (
        <button
          onClick={onGoToBot}
          style={{ marginLeft: 'auto', background: 'transparent', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.3rem 0.7rem', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.68rem' }}
        >
          Watch the bot →
        </button>
      )}
    </div>
  );
}

/** Free headlines + official policy items. Readout only — never a trading signal. */
function NewsWidget() {
  const [view, setView] = useState<NewsView | null>(null);
  const [loading, setLoading] = useState(false);
  const load = () => {
    setLoading(true);
    void window.kokincrypto.getNewsView().then((v) => {
      setView(v);
      setLoading(false);
    });
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  const age = (ms: number) => {
    if (!ms) return '';
    const h = Math.round((Date.now() - ms) / 3_600_000);
    return h < 1 ? 'now' : h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
  };
  return (
    <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <span className="eyebrow">News & policy</span>
        <InfoHint id="newsWidget" />
        <button className="btn-ghost" disabled={loading} onClick={load} style={{ marginLeft: 'auto', padding: '0.25rem 0.6rem', fontSize: '0.66rem' }}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {!view ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)' }}>Loading feeds…</p>
      ) : view.headlines.length === 0 && view.policy.length === 0 ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)' }}>Feeds unreachable right now — they retry every five minutes, or use Refresh.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.6rem' }}>
          {view.policy.slice(0, 2).map((p) => (
            <div key={p.url} style={{ padding: '0.4rem 0.55rem', borderRadius: '0.5rem', background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.4)' }}>
              <span style={{ fontSize: '0.55rem', fontWeight: 750, letterSpacing: '0.05em', color: '#fbbf24' }}>POLICY · {p.source.toUpperCase()}</span>
              <div style={{ fontSize: '0.7rem', lineHeight: 1.4, marginTop: 2 }}>
                <a href={p.url} target="_blank" rel="noreferrer" style={{ color: 'var(--text)' }}>{p.title}</a>
              </div>
            </div>
          ))}
          {view.headlines.slice(0, 6).map((n) => (
            <div key={n.url} style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline' }}>
              <span style={{ fontSize: '0.58rem', color: 'var(--text-dim)', flexShrink: 0, width: 24, textAlign: 'right' }}>{age(n.publishedAt)}</span>
              <div style={{ fontSize: '0.7rem', lineHeight: 1.4 }}>
                <a href={n.url} target="_blank" rel="noreferrer" style={{ color: 'var(--text-muted)' }}>{n.title}</a>
                <span style={{ fontSize: '0.58rem', color: 'var(--text-dim)' }}> · {n.source}</span>
              </div>
            </div>
          ))}
          <p style={{ margin: '0.3rem 0 0', fontSize: '0.58rem', color: 'var(--text-dim)' }}>
            Free feeds (CoinDesk · Cointelegraph · Decrypt · Federal Register · SEC). Awareness only — the strategy never trades on news.
          </p>
        </div>
      )}
    </div>
  );
}

/** Edit-mode chrome around a widget: label + move/remove controls. */
function EditFrame({
  label,
  onUp,
  onDown,
  onRemove,
  children,
}: {
  label: string;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const btn: React.CSSProperties = {
    background: 'var(--surface-2)',
    border: '1px solid var(--border)',
    borderRadius: '0.35rem',
    color: 'var(--text-muted)',
    width: 22,
    height: 22,
    fontSize: '0.7rem',
    cursor: 'pointer',
    fontFamily: 'inherit',
    lineHeight: 1,
  };
  return (
    <div style={{ position: 'relative', outline: '1px dashed var(--border-bright)', outlineOffset: 3, borderRadius: '0.8rem' }}>
      <div style={{ position: 'absolute', top: -12, right: 8, zIndex: 5, display: 'flex', gap: 4, alignItems: 'center', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '2px 6px' }}>
        <span style={{ fontSize: '0.58rem', fontWeight: 700, color: 'var(--text-muted)', marginRight: 2 }}>{label}</span>
        <button style={{ ...btn, opacity: onUp ? 1 : 0.35 }} disabled={!onUp} onClick={onUp ?? undefined} aria-label={`Move ${label} up`}>↑</button>
        <button style={{ ...btn, opacity: onDown ? 1 : 0.35 }} disabled={!onDown} onClick={onDown ?? undefined} aria-label={`Move ${label} down`}>↓</button>
        <button style={{ ...btn, color: 'var(--tier-high)' }} onClick={onRemove} aria-label={`Remove ${label}`}>×</button>
      </div>
      {children}
    </div>
  );
}

function fmtUsd(n: number | null, dp = 2): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(6);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function freshnessLabel(wallet: WalletDashboardSummary): string {
  if (wallet.freshness.state === 'error') return 'Data error';
  if (wallet.freshness.state === 'never') {
    return wallet.coinbase.connected ? 'Never synchronized' : 'Coinbase disconnected';
  }
  const age = wallet.freshness.ageMs ?? 0;
  if (age < 60_000) return 'Synced just now';
  if (age < 3_600_000) return `Synced ${Math.max(1, Math.floor(age / 60_000))}m ago`;
  if (age < 86_400_000) return `Synced ${Math.floor(age / 3_600_000)}h ago`;
  return `Synced ${Math.floor(age / 86_400_000)}d ago`;
}

function FamilyOverview({
  view,
  refreshing,
  refreshResult,
  onRefresh,
  onWalletSwitch,
}: {
  view: MultiWalletDashboardView;
  refreshing: boolean;
  refreshResult: MultiWalletRefreshResult | null;
  onRefresh: () => void;
  onWalletSwitch: (id: string) => void;
}) {
  const failures = refreshResult?.results.filter((result) => result.status === 'failed') ?? [];
  const refreshed = refreshResult?.results.filter((result) => result.status === 'refreshed') ?? [];
  return (
    <section className="glass-card" style={{ padding: '1rem 1.1rem' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.8rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>
            Family overview
          </p>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)' }}>
            Cached account data loads quietly. Coinbase refreshes only when you ask.
          </p>
        </div>
        <button className="btn-ghost" disabled={refreshing} onClick={onRefresh}>
          {refreshing ? 'Refreshing wallets…' : 'Refresh all Coinbase wallets'}
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '0.65rem',
          marginTop: '0.85rem',
        }}
      >
        <div style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '0.65rem' }}>
          <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)' }}>TRACKED VALUE</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 720, marginTop: '0.15rem' }}>
            {fmtUsd(view.trackedTotalUsd)}
          </div>
          <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
            Real/cached holdings only
          </span>
        </div>
        <div style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '0.65rem' }}>
          <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)' }}>PAPER VALUE</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 720, marginTop: '0.15rem' }}>
            {fmtUsd(view.paperTotalUsd)}
          </div>
          <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
            Simulation balances only
          </span>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))',
          gap: '0.65rem',
          marginTop: '0.65rem',
        }}
      >
        {view.wallets.map((wallet) => (
          <button
            key={wallet.id}
            onClick={() => onWalletSwitch(wallet.id)}
            style={{
              textAlign: 'left',
              padding: '0.75rem',
              border: `1px solid ${wallet.isActive ? wallet.color : 'var(--border)'}`,
              borderRadius: '0.65rem',
              background: wallet.isActive ? 'var(--accent-soft)' : 'var(--surface-2)',
              color: 'var(--text)',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <span
                aria-hidden
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: wallet.color,
                  flexShrink: 0,
                }}
              />
              <strong style={{ fontSize: '0.78rem' }}>{wallet.name}</strong>
              <span
                style={{
                  marginLeft: 'auto',
                  fontSize: '0.58rem',
                  color:
                    wallet.coinbase.state === 'verified'
                      ? 'var(--accent)'
                      : wallet.coinbase.state === 'attention'
                        ? '#fbbf24'
                        : 'var(--text-dim)',
                }}
              >
                {wallet.coinbase.state === 'verified'
                  ? 'Verified'
                  : wallet.coinbase.state === 'attention'
                    ? 'Needs attention'
                    : 'Disconnected'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '1rem', marginTop: '0.6rem' }}>
              <div>
                <span style={{ display: 'block', fontSize: '0.56rem', color: 'var(--text-dim)' }}>
                  TRACKED
                </span>
                <strong style={{ fontSize: '0.82rem' }}>{fmtUsd(wallet.trackedValueUsd)}</strong>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '0.56rem', color: 'var(--text-dim)' }}>
                  PAPER
                </span>
                <strong style={{ fontSize: '0.82rem' }}>{fmtUsd(wallet.paperValueUsd)}</strong>
                {wallet.paperCashUsd > 0 && (
                  <span
                    style={{ display: 'block', fontSize: '0.54rem', color: 'var(--text-dim)' }}
                  >
                    {fmtUsd(wallet.paperCashUsd)} cash
                  </span>
                )}
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '0.56rem', color: 'var(--text-dim)' }}>
                  BOT
                </span>
                <strong style={{ fontSize: '0.72rem' }}>
                  {wallet.bot.killed ? 'Stopped' : wallet.bot.armed ? 'Armed' : 'Off'}
                </strong>
              </div>
            </div>
            <div
              style={{
                marginTop: '0.55rem',
                fontSize: '0.6rem',
                color: wallet.freshness.state === 'fresh' ? 'var(--text-muted)' : '#fbbf24',
              }}
            >
              {wallet.error ?? freshnessLabel(wallet)}
              {wallet.unpriced > 0 ? ` · ${wallet.unpriced} unpriced` : ''}
              {` · risk ${wallet.riskState}`}
            </div>
            {(wallet.safetyStop?.active || wallet.warnings.length > 0) && (
              <div
                style={{
                  marginTop: '0.45rem',
                  padding: '0.4rem 0.45rem',
                  borderRadius: '0.4rem',
                  background: 'rgba(251, 191, 36, 0.08)',
                  color: '#fbbf24',
                  fontSize: '0.58rem',
                  lineHeight: 1.4,
                }}
              >
                {wallet.safetyStop?.active
                  ? `Stopped: ${wallet.safetyStop.reason}`
                  : wallet.warnings.join(' · ')}
              </div>
            )}
          </button>
        ))}
      </div>

      {refreshResult && (
        <p
          style={{
            margin: '0.7rem 0 0',
            fontSize: '0.66rem',
            color: failures.length > 0 ? '#fbbf24' : 'var(--accent)',
          }}
        >
          {refreshed.length} refreshed
          {failures.length > 0
            ? ` · ${failures.map((failure) => `${failure.walletName}: ${failure.error}`).join(' · ')}`
            : ' · all connected wallets completed'}
        </p>
      )}
    </section>
  );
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

export function DashboardPanel({
  onGoToPortfolio,
  onGoToBot,
  onWalletSwitch,
}: {
  onGoToPortfolio: () => void;
  onGoToBot?: () => void;
  onWalletSwitch: (id: string) => void;
}) {
  const [p, setP] = useState<PortfolioView | null>(null);
  const [movers, setMovers] = useState<DashboardMover[] | null>(null);
  const [regime, setRegime] = useState<LongTermSignal[] | null>(null);
  const [alloc, setAlloc] = useState<Allocation | null>(null);
  const [layout, setLayout] = useState<WidgetId[]>(loadLayout);
  const [editing, setEditing] = useState(false);
  const [family, setFamily] = useState<MultiWalletDashboardView | null>(null);
  const [refreshingFamily, setRefreshingFamily] = useState(false);
  const [refreshResult, setRefreshResult] = useState<MultiWalletRefreshResult | null>(null);

  const applyLayout = (next: WidgetId[]) => {
    setLayout(next);
    saveLayout(next);
  };
  const move = (id: WidgetId, dir: -1 | 1) => {
    const i = layout.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= layout.length) return;
    const next = [...layout];
    next[i] = next[j]!;
    next[j] = id;
    applyLayout(next);
  };
  const remove = (id: WidgetId) => applyLayout(layout.filter((x) => x !== id));
  const add = (id: WidgetId) => applyLayout([...layout, id]);
  const hidden = ALL_WIDGETS.filter((id) => !layout.includes(id));

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokincrypto.getPortfolioView().then((v) => {
        if (alive) setP(v);
      });
      void window.kokincrypto.getDashboardMovers().then((m) => {
        if (alive) setMovers(m);
      });
      void window.kokincrypto.getAllocationView().then((a) => {
        if (alive) setAlloc(a.allocation);
      });
      void window.kokincrypto.getMultiWalletDashboard().then((view) => {
        if (alive) setFamily(view);
      });
    };
    load();
    // Regime reuses the (cached, heavier) long-term engine — load once, lazily.
    void window.kokincrypto.getLongTermSignals().then((s) => {
      if (alive) setRegime(s);
    });
    window.addEventListener('kokincrypto:wallet-profiles-changed', load);
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('kokincrypto:wallet-profiles-changed', load);
    };
  }, []);

  const empty = p !== null && p.holdings.length === 0;
  const refreshFamily = () => {
    setRefreshingFamily(true);
    setRefreshResult(null);
    void window.kokincrypto
      .refreshAllCoinbaseWallets()
      .then((result) => {
        setRefreshResult(result);
        setFamily(result.dashboard);
      })
      .finally(() => setRefreshingFamily(false));
  };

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
      <div className="fade-up" style={{ display: 'flex', alignItems: 'flex-end', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
            Dashboard
          </p>
          <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
            Your portfolio at a glance.
          </h1>
        </div>
        <button
          onClick={() => setEditing((e) => !e)}
          style={{
            marginLeft: 'auto',
            background: editing ? 'var(--accent-soft)' : 'transparent',
            color: editing ? 'var(--accent)' : 'var(--text-muted)',
            border: `1px solid ${editing ? 'var(--border-bright)' : 'var(--border)'}`,
            borderRadius: '0.5rem',
            padding: '0.3rem 0.7rem',
            fontSize: '0.68rem',
            fontWeight: 600,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          {editing ? 'Done' : 'Customize'}
        </button>
      </div>

      {family && family.wallets.length > 1 && (
        <FamilyOverview
          view={family}
          refreshing={refreshingFamily}
          refreshResult={refreshResult}
          onRefresh={refreshFamily}
          onWalletSwitch={onWalletSwitch}
        />
      )}

      {editing && hidden.length > 0 && (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Add back:</span>
          {hidden.map((id) => (
            <button
              key={id}
              onClick={() => add(id)}
              style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.2rem 0.55rem', fontSize: '0.66rem', color: 'var(--text)', cursor: 'pointer', fontFamily: 'inherit' }}
            >
              + {WIDGET_LABEL[id]}
            </button>
          ))}
        </div>
      )}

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
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.1rem' }}>
            {layout.map((id, i) => {
              const widget =
                id === 'kokibot' ? (
                  <KokibotWidget onGoToBot={onGoToBot} />
                ) : id === 'hero' ? (
                  p && <Hero p={p} />
                ) : id === 'allocation' ? (
                  p && <Allocation p={p} allocation={alloc} />
                ) : id === 'movers' ? (
                  <Movers movers={movers} />
                ) : id === 'feargreed' ? (
                  <FearGreedGauge />
                ) : id === 'news' ? (
                  <NewsWidget />
                ) : (
                  <Regime signals={regime} />
                );
              if (!widget) return null;
              // Full-width rows for the wide widgets; the small three flow in rows.
              const wide = id === 'hero' || id === 'regime' || id === 'kokibot' || id === 'news';
              const style: React.CSSProperties = wide ? { flex: '1 1 100%' } : { flex: '1 1 300px', minWidth: 280 };
              return (
                <div key={id} style={style}>
                  {editing ? (
                    <EditFrame
                      label={WIDGET_LABEL[id]}
                      onUp={i > 0 ? () => move(id, -1) : null}
                      onDown={i < layout.length - 1 ? () => move(id, 1) : null}
                      onRemove={() => remove(id)}
                    >
                      {widget}
                    </EditFrame>
                  ) : (
                    widget
                  )}
                </div>
              );
            })}
          </div>
          {layout.length === 0 && (
            <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--text-dim)' }}>
              Every widget is hidden — hit Customize to add some back.
            </p>
          )}
          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            Live off free market data. Allocation shows actual-vs-target drift once you set targets in the Allocation tab.
          </p>
        </>
      )}
    </motion.div>
  );
}
