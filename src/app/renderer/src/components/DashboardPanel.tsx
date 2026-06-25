import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RiskBadge } from './RiskBadge';
import { CoinPicker } from './CoinPicker';
import { FearGreedGauge } from './FearGreedGauge';
import type {
  AppPipelineEvent,
  FeedStatus,
  TrackedWallet,
  WalletHit,
  WalletCategory,
  CuratedWallet,
  StrategySummary,
  WalletPerformance,
  DeployerProfile,
  MajorCoin,
  FeedHealth,
  CircuitBreakerStatus,
} from '../../../ipc-types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CATEGORY_META: Record<WalletCategory, { label: string; color: string }> = {
  influencer: { label: 'Influencer', color: '#a78bfa' },
  whale: { label: 'Whale', color: '#38bdf8' },
  insider: { label: 'Insider', color: '#fbbf24' },
  project: { label: 'Project', color: '#34d399' },
  politician: { label: 'Politician', color: '#fb7185' },
  other: { label: 'Other', color: 'var(--text-muted)' },
};

const CATEGORY_ORDER: WalletCategory[] = [
  'influencer',
  'whale',
  'insider',
  'project',
  'politician',
  'other',
];

function truncate(s: string): string {
  return s.length > 16 ? `${s.slice(0, 5)}…${s.slice(-4)}` : s;
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Stat tile
// ---------------------------------------------------------------------------

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div
      className="glass-card"
      style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}
    >
      <span className="eyebrow">{label}</span>
      <span
        style={{
          fontSize: '1.5rem',
          fontWeight: 700,
          letterSpacing: '-0.02em',
          color: accent ? 'var(--accent)' : 'var(--text)',
          lineHeight: 1,
        }}
      >
        {value}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tracked-wallet hit row
// ---------------------------------------------------------------------------

function HitRow({
  hit,
  category,
  onAnalyze,
}: {
  hit: WalletHit;
  category: WalletCategory;
  onAnalyze: (mint: string) => void;
}) {
  const meta = CATEGORY_META[category];
  const isBuy = hit.side === 'buy';
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '0.75rem 0.875rem',
        borderRadius: '0.875rem',
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      {/* side pill */}
      <span
        style={{
          flexShrink: 0,
          fontSize: '0.65rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          color: isBuy ? 'var(--tier-low)' : 'var(--tier-high)',
          background: isBuy ? 'rgba(52,211,153,0.10)' : 'rgba(251,113,133,0.10)',
          border: `1px solid ${isBuy ? 'rgba(52,211,153,0.25)' : 'rgba(251,113,133,0.25)'}`,
          borderRadius: '0.4rem',
          padding: '0.15rem 0.4rem',
        }}
      >
        {isBuy ? 'BUY' : 'SELL'}
      </span>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ fontWeight: 650, fontSize: '0.8125rem', color: 'var(--text)' }}>
            {hit.label}
          </span>
          <span
            style={{
              fontSize: '0.6rem',
              fontWeight: 600,
              color: meta.color,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            {meta.label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.15rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {hit.tokenSymbol || truncate(hit.mint)}
          </span>
          {hit.marketCapSol !== null && (
            <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
              MC {hit.marketCapSol.toFixed(1)} SOL
            </span>
          )}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '0.15rem',
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text)' }}>
          {hit.amountSol.toFixed(2)} SOL
        </span>
        <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)' }}>{timeAgo(hit.at)}</span>
      </div>

      <button
        className="btn-ghost"
        style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', flexShrink: 0 }}
        onClick={() => {
          onAnalyze(hit.mint);
        }}
      >
        Vet
      </button>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Curated suggestions — one-click leads for the politician/public-figure layer
// ---------------------------------------------------------------------------

function CuratedSuggestions({
  curated,
  wallets,
  onAdd,
}: {
  curated: CuratedWallet[];
  wallets: TrackedWallet[];
  onAdd: (input: {
    address: string;
    label: string;
    category: WalletCategory;
    twitter: string;
  }) => Promise<string | null>;
}) {
  const tracked = useMemo(() => new Set(wallets.map((w) => w.address)), [wallets]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span className="eyebrow">Suggested · Smart money &amp; figures</span>
      </div>
      <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
        Leads, not endorsements. Top traders churn and politicians don&apos;t disclose wallets, so
        open the source to copy a current address, paste it above, and let the leaderboard rank it.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        {curated.map((c) => {
          const dotColor = CATEGORY_META[c.category].color;
          const alreadyTracked = c.address !== null && tracked.has(c.address);
          return (
            <div
              key={c.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.5rem 0.6rem',
                borderRadius: '0.7rem',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: dotColor,
                  flexShrink: 0,
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text)' }}>
                  {c.label}
                </div>
                <div
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-dim)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {c.note}
                </div>
              </div>
              {c.address !== null ? (
                <button
                  className="btn-ghost"
                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', flexShrink: 0 }}
                  disabled={alreadyTracked}
                  onClick={() => {
                    void onAdd({
                      address: c.address as string,
                      label: c.label,
                      category: c.category,
                      twitter: c.twitter ?? '',
                    });
                  }}
                >
                  {alreadyTracked ? 'Tracking' : 'Track'}
                </button>
              ) : (
                <button
                  className="btn-ghost"
                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem', flexShrink: 0 }}
                  onClick={() => {
                    window.open(c.source, '_blank');
                  }}
                >
                  Find ↗
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Wallet manager (add / remove tracked wallets)
// ---------------------------------------------------------------------------

function WalletManager({
  wallets,
  curated,
  onAdd,
  onRemove,
}: {
  wallets: TrackedWallet[];
  curated: CuratedWallet[];
  onAdd: (input: {
    address: string;
    label: string;
    category: WalletCategory;
    twitter: string;
  }) => Promise<string | null>;
  onRemove: (address: string) => void;
}) {
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<WalletCategory>('influencer');
  const [twitter, setTwitter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!address.trim() || !label.trim() || busy) return;
    setBusy(true);
    setError(null);
    const err = await onAdd({
      address: address.trim(),
      label: label.trim(),
      category,
      twitter: twitter.trim(),
    });
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setAddress('');
    setLabel('');
    setTwitter('');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
      {/* Add form */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input
            type="text"
            placeholder="Wallet address (base58)"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
            }}
            style={{ flex: 2 }}
          />
          <input
            type="text"
            placeholder="Label, e.g. Ansem"
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ flex: 1 }}
          />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as WalletCategory);
            }}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-inner)',
              padding: '0.55rem 0.7rem',
              fontFamily: 'inherit',
              fontSize: '0.8rem',
              outline: 'none',
            }}
          >
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_META[c].label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="@twitter (optional)"
            value={twitter}
            onChange={(e) => {
              setTwitter(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ flex: 1 }}
          />
          <button
            className="btn-primary"
            onClick={() => void submit()}
            disabled={busy || !address.trim() || !label.trim()}
          >
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
        {error && (
          <p style={{ margin: 0, color: 'var(--tier-high)', fontSize: '0.75rem' }}>{error}</p>
        )}
      </div>

      {/* Curated suggestions — the politician / public-figure starter list */}
      {curated.length > 0 && (
        <CuratedSuggestions curated={curated} wallets={wallets} onAdd={onAdd} />
      )}

      {/* Current watchlist */}
      {wallets.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {wallets.map((w) => (
            <span
              key={w.address}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: '9999px',
                padding: '0.2rem 0.4rem 0.2rem 0.6rem',
              }}
            >
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: CATEGORY_META[w.category].color,
                }}
              />
              {w.label}
              <button
                aria-label={`Remove ${w.label}`}
                onClick={() => {
                  onRemove(w.address);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  lineHeight: 1,
                  padding: '0 0.1rem',
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Smart-money leaderboard — tracked wallets ranked by realized P&L since tracked
// ---------------------------------------------------------------------------

function Leaderboard({ stats }: { stats: WalletPerformance[] }) {
  // Only worth showing once at least one wallet has a scored round-trip.
  const scored = useMemo(() => stats.filter((s) => s.closedSells > 0), [stats]);
  if (scored.length === 0) return null;
  const top = scored.slice(0, 5);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
      <span
        className="eyebrow"
        title="Realized P&L from trades observed after each wallet was added"
      >
        Smart money · P&amp;L since tracked
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        {top.map((s, i) => {
          const up = s.realizedPnlSol >= 0;
          return (
            <div
              key={s.address}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.3rem 0.5rem',
                borderRadius: '0.5rem',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
            >
              <span
                style={{
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  color: 'var(--text-dim)',
                  width: 14,
                  flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: 'var(--text)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {s.label}
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                {Math.round(s.winRate * 100)}% · {s.closedSells}
              </span>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: up ? 'var(--tier-low)' : 'var(--tier-high)',
                  flexShrink: 0,
                  minWidth: 64,
                  textAlign: 'right',
                }}
              >
                {signedSol(s.realizedPnlSol)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Creator leaderboard — observed token deployers ranked by launches & rugs
// ---------------------------------------------------------------------------

function DeployerBoard({ deployers }: { deployers: DeployerProfile[] }) {
  // Repeat creators are the signal — a one-launch wallet says little yet.
  const repeat = useMemo(() => deployers.filter((d) => d.tokensLaunched >= 2), [deployers]);
  if (repeat.length === 0) return null;
  const top = repeat.slice(0, 6);

  return (
    <div
      className="glass-card"
      style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        <h3 className="section-title">Creators · Repeat Deployers</h3>
        <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)' }}>
          by launches · rug record
        </span>
      </div>
      <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
        Wallets that have launched multiple tokens this session. A clean repeat deployer is a mild
        positive; a history of rugs is a strong avoid.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        {top.map((d, i) => {
          const rugged = d.knownRugs > 0;
          const rugRate =
            d.tokensLaunched > 0 ? Math.round((d.knownRugs / d.tokensLaunched) * 100) : 0;
          return (
            <div
              key={d.wallet}
              title={`${d.wallet}\n${d.tokensLaunched} launches · ${d.knownRugs} rugs · risk ${d.riskScore}/100`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.35rem 0.5rem',
                borderRadius: '0.5rem',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
            >
              <span
                style={{
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  color: 'var(--text-dim)',
                  width: 14,
                  flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: 'var(--text)',
                  fontFamily: 'var(--font-mono, monospace)',
                }}
              >
                {truncate(d.wallet)}
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                {d.tokensLaunched} launches
              </span>
              <span
                style={{
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                  flexShrink: 0,
                  minWidth: 58,
                  textAlign: 'right',
                  color: rugged ? 'var(--tier-high)' : 'var(--tier-low)',
                }}
              >
                {rugged ? `${rugRate}% rug` : 'clean'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Paper-trading P&L card
// ---------------------------------------------------------------------------

function signedSol(n: number): string {
  return `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(3)}`;
}

/** Risk-adjusted metrics line for a strategy — the real "is this edge good?" read. */
function StrategyMetricsRow({ m }: { m: StrategySummary['summary']['metrics'] }) {
  if (m.closedTrades === 0) return null;
  const fmt = (n: number | null, digits = 2) => (n === null ? '—' : n.toFixed(digits));
  // Color the headline quality reads: green when healthy, red when poor.
  const pfColor =
    m.profitFactor === null
      ? 'var(--text-muted)'
      : m.profitFactor >= 1
        ? 'var(--tier-low)'
        : 'var(--tier-high)';
  const expColor =
    m.expectancySol === null
      ? 'var(--text-muted)'
      : m.expectancySol >= 0
        ? 'var(--tier-low)'
        : 'var(--tier-high)';
  const item = (label: string, value: string, color = 'var(--text-muted)', title?: string) => (
    <span style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'baseline' }} title={title}>
      <span style={{ color: 'var(--text-dim)' }}>{label}</span>
      <span style={{ color, fontWeight: 600 }}>{value}</span>
    </span>
  );
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.4rem 1rem',
        fontSize: '0.66rem',
        paddingTop: '0.4rem',
        borderTop: '1px solid var(--border)',
      }}
    >
      {item(
        'win',
        m.winRatePct === null ? '—' : `${m.winRatePct.toFixed(0)}%`,
        'var(--text-muted)',
        `${m.closedTrades} closed round-trips`,
      )}
      {item(
        'PF',
        fmt(m.profitFactor),
        pfColor,
        'Profit factor — gross wins ÷ gross losses (≥1 is profitable)',
      )}
      {item(
        'exp',
        `${m.expectancySol !== null && m.expectancySol >= 0 ? '+' : ''}${fmt(m.expectancySol, 3)}`,
        expColor,
        'Expectancy — mean realized P&L per closed trade (SOL)',
      )}
      {item(
        'maxDD',
        `${m.maxDrawdownPct.toFixed(0)}%`,
        m.maxDrawdownPct >= 25 ? 'var(--tier-high)' : 'var(--text-muted)',
        'Max drawdown — worst peak-to-trough equity decline',
      )}
      {item(
        'Sortino',
        fmt(m.sortino),
        'var(--text-muted)',
        'Downside-risk-adjusted return (higher is better; relative to the other strategy)',
      )}
      {item(
        'Calmar',
        fmt(m.calmar),
        'var(--text-muted)',
        'Total return ÷ max drawdown (>1 means return beats worst drawdown)',
      )}
    </div>
  );
}

function StrategyRow({ strat }: { strat: StrategySummary }) {
  const s = strat.summary;
  const traded = s.filledTrades > 0;
  const up = s.totalPnlSol >= 0;
  const pnlColor = !traded ? 'var(--text-muted)' : up ? 'var(--tier-low)' : 'var(--tier-high)';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.4rem',
        padding: '0.75rem 0',
        borderTop: '1px solid var(--border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.8125rem', fontWeight: 650, color: 'var(--text)' }}>
            {strat.label}
          </div>
          <div
            style={{
              fontSize: '0.66rem',
              color: 'var(--text-dim)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {strat.note}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div
            style={{
              fontSize: '1.1rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: pnlColor,
              lineHeight: 1.1,
            }}
          >
            {signedSol(s.totalPnlSol)} SOL
          </div>
          <div style={{ fontSize: '0.7rem', fontWeight: 600, color: pnlColor }}>
            {s.pnlPct >= 0 ? '+' : '−'}
            {Math.abs(s.pnlPct).toFixed(1)}%
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        <span>Equity {s.equitySol.toFixed(2)}</span>
        <span>Open {s.openPositions}</span>
        <span>
          Trades {s.filledTrades} ({s.buyCount}B/{s.sellCount}S)
        </span>
      </div>
      <StrategyMetricsRow m={s.metrics} />
      {strat.autoExit !== null && (
        <div
          title="Open paper positions are auto-managed by this exit ladder"
          style={{
            fontSize: '0.6rem',
            color: 'var(--tier-low)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.35rem',
          }}
        >
          <span
            style={{
              width: 5,
              height: 5,
              borderRadius: '50%',
              background: 'var(--tier-low)',
              flexShrink: 0,
            }}
          />
          {strat.autoExit}
        </div>
      )}
    </div>
  );
}

function PaperCard({
  strategies,
  autoTrade,
}: {
  strategies: StrategySummary[];
  autoTrade: boolean;
}) {
  const anyTraded = strategies.some((s) => s.summary.filledTrades > 0);
  const anySells = strategies.some((s) => s.summary.sellCount > 0);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  async function handleExport() {
    setExportMsg('Exporting…');
    const res = await window.pumpdeck.exportClosedTrades();
    if (res.ok) setExportMsg(`Saved ${res.count} closed trades`);
    else if (res.canceled) setExportMsg(null);
    else setExportMsg(res.error ?? 'Export failed');
  }

  return (
    <div
      className="glass-card"
      style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        <h3 className="section-title">Paper P&amp;L · Edge</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            className="btn-ghost"
            style={{ padding: '0.2rem 0.5rem', fontSize: '0.65rem' }}
            disabled={!anySells}
            title={anySells ? 'Export closed round-trips to CSV' : 'No closed trades to export yet'}
            onClick={() => void handleExport()}
          >
            Export ⤓
          </button>
          <span
            title={
              autoTrade
                ? 'Auto-trade is armed — strategies are acting (paper).'
                : 'Auto-trade is off — this is the hypothetical P&L you would have made.'
            }
            style={{
              fontSize: '0.6rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: autoTrade ? '#fbbf24' : 'var(--text-muted)',
              background: autoTrade ? 'rgba(251,191,36,0.10)' : 'var(--surface-2)',
              border: `1px solid ${autoTrade ? 'rgba(251,191,36,0.30)' : 'var(--border)'}`,
              borderRadius: '0.4rem',
              padding: '0.15rem 0.4rem',
            }}
          >
            {autoTrade ? 'Auto · Paper' : 'What-if'}
          </span>
        </div>
      </div>
      {exportMsg !== null && (
        <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-muted)' }}>{exportMsg}</p>
      )}

      {!anyTraded ? (
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
          Nothing simulated yet. Each strategy runs a virtual 10 SOL book — even with auto-trade off
          — so you can see what you <em>would</em> have made: the <strong>Signal</strong> strategy
          needs the Live Feed running; <strong>Copy smart money</strong> reacts when a tracked
          wallet trades.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {strategies.map((s) => (
            <StrategyRow key={s.key} strat={s} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Feed health + signal-strategy entry funnel
// ---------------------------------------------------------------------------

function FeedHealthBar({ health }: { health: FeedHealth | null }) {
  if (!health) return null;
  const f = health.funnel;
  const considered = f.bought + f.rejectedRisk + f.neverConfirmed + f.expired;
  const item = (label: string, value: string | number, color?: string) => (
    <span style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'baseline' }}>
      <span style={{ color: 'var(--text-dim)' }}>{label}</span>
      <span style={{ color: color ?? 'var(--text-muted)', fontWeight: 600 }}>{value}</span>
    </span>
  );
  return (
    <div
      className="glass-card"
      style={{
        padding: '0.5rem 0.9rem',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.5rem 1.25rem',
        fontSize: '0.66rem',
        alignItems: 'center',
      }}
    >
      <span className="eyebrow" style={{ marginRight: '0.25rem' }}>
        Signal funnel
      </span>
      {item('scored', health.eventsProcessed)}
      {item('sampled-out', health.eventsDropped)}
      {item('queue', health.candidateQueue, 'var(--text)')}
      <span style={{ color: 'var(--border-bright)' }}>·</span>
      {item('entered', f.bought, f.bought > 0 ? 'var(--tier-low)' : 'var(--text-muted)')}
      {item('turned risky', f.rejectedRisk)}
      {item('no momentum', f.neverConfirmed)}
      {item('faded out', f.expired)}
      {considered > 0 &&
        item('entry rate', `${((f.bought / considered) * 100).toFixed(0)}%`, 'var(--accent)')}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Blue-chip market ticker — broad-market context band
// ---------------------------------------------------------------------------

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
}

function MarketTicker({ coins }: { coins: MajorCoin[] }) {
  if (coins.length === 0) return null;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        gap: 0,
        padding: '0.15rem 0',
        overflowX: 'auto',
      }}
    >
      {coins.map((c, i) => {
        const change = c.change24hPct;
        const up = (change ?? 0) >= 0;
        const changeColor =
          change === null ? 'var(--text-dim)' : up ? 'var(--tier-low)' : 'var(--tier-high)';
        return (
          <div
            key={c.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.15rem 1rem',
              borderLeft: i === 0 ? 'none' : '1px solid var(--border)',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                color: 'var(--text)',
                letterSpacing: '0.02em',
              }}
            >
              {c.symbol}
            </span>
            <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-muted)' }}>
              {fmtUsd(c.priceUsd)}
            </span>
            <span style={{ fontSize: '0.68rem', fontWeight: 600, color: changeColor }}>
              {change === null ? '—' : `${up ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}%`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Circuit-breaker banner — daily-loss safety
// ---------------------------------------------------------------------------

function CircuitBreakerBanner({ b }: { b: CircuitBreakerStatus | null }) {
  if (!b || b.level === 'ok') return null;
  const tripped = b.level === 'tripped';
  const color = tripped ? 'var(--tier-high)' : '#fbbf24';
  const bg = tripped ? 'rgba(251,113,133,0.10)' : 'rgba(251,191,36,0.10)';
  const border = tripped ? 'rgba(251,113,133,0.35)' : 'rgba(251,191,36,0.30)';
  return (
    <div
      className="fade-up"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.6rem',
        padding: '0.6rem 0.9rem',
        borderRadius: '0.75rem',
        background: bg,
        border: `1px solid ${border}`,
        color,
        fontSize: '0.78rem',
        fontWeight: 600,
      }}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
      >
        <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      </svg>
      {tripped ? (
        <span>
          <strong>Circuit breaker tripped.</strong> Daily loss {b.drawdownPct.toFixed(1)}% hit the{' '}
          {b.limitPct}% limit — new entries halted and auto-trade disarmed until UTC midnight.
        </span>
      ) : (
        <span>
          <strong>Approaching the daily loss limit.</strong> Down {b.drawdownPct.toFixed(1)}% of{' '}
          {b.limitPct}% — only high-conviction entries are taken now.
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export function DashboardPanel({
  onAnalyze,
  autoTrade,
}: {
  onAnalyze: (mint: string) => void;
  autoTrade: boolean;
}) {
  const [events, setEvents] = useState<AppPipelineEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>('disconnected');
  const [wallets, setWallets] = useState<TrackedWallet[]>([]);
  const [hits, setHits] = useState<WalletHit[]>([]);
  const [showManager, setShowManager] = useState(false);
  const [curated, setCurated] = useState<CuratedWallet[]>([]);
  const [strategies, setStrategies] = useState<StrategySummary[]>([]);
  const [stats, setStats] = useState<WalletPerformance[]>([]);
  const [deployers, setDeployers] = useState<DeployerProfile[]>([]);
  const [markets, setMarkets] = useState<MajorCoin[]>([]);
  const [feedHealth, setFeedHealth] = useState<FeedHealth | null>(null);
  const [breaker, setBreaker] = useState<CircuitBreakerStatus | null>(null);
  const [lens, setLens] = useState<'all' | 'politician'>('all');
  const [showCoins, setShowCoins] = useState(false);

  const refreshMarkets = useCallback(() => {
    void window.pumpdeck.getMarketPrices().then(setMarkets);
  }, []);

  const refreshStats = useCallback(async () => {
    setStats(await window.pumpdeck.getWalletStats());
  }, []);

  const refreshWallets = useCallback(async () => {
    setWallets(await window.pumpdeck.listTrackedWallets());
    await refreshStats();
  }, [refreshStats]);

  useEffect(() => {
    void window.pumpdeck.getRecentEvents(200).then(setEvents);
    void window.pumpdeck.getFeedStatus().then(setStatus);
    void window.pumpdeck.getWalletHits(60).then(setHits);
    void window.pumpdeck.getCuratedWallets().then(setCurated);
    void window.pumpdeck.getPaperStrategies().then(setStrategies);
    void window.pumpdeck.getDeployerLeaderboard().then(setDeployers);
    void refreshWallets();

    const unsubEvent = window.pumpdeck.onFeedEvent((event) => {
      setEvents((prev) => [event, ...prev].slice(0, 200));
      // A new launch bumps its deployer's counts — refresh the creator board.
      void window.pumpdeck.getDeployerLeaderboard().then(setDeployers);
    });
    const unsubStatus = window.pumpdeck.onFeedStatus(setStatus);
    const unsubHit = window.pumpdeck.onWalletHit((hit) => {
      setHits((prev) => [hit, ...prev].slice(0, 60));
      void refreshStats(); // a new trade can change the leaderboard
    });
    const unsubPaper = window.pumpdeck.onPaperUpdate(setStrategies);

    // Blue-chip ticker: fetch now and refresh on a slow cadence (prices are
    // cached in the main process; this just re-pulls the snapshot).
    void window.pumpdeck.getMarketPrices().then(setMarkets);
    const marketTimer = setInterval(() => {
      void window.pumpdeck.getMarketPrices().then(setMarkets);
    }, 60_000);

    // Feed health + entry funnel + circuit breaker, polled on a brisk cadence.
    void window.pumpdeck.getFeedHealth().then(setFeedHealth);
    void window.pumpdeck.getCircuitBreaker().then(setBreaker);
    const healthTimer = setInterval(() => {
      void window.pumpdeck.getFeedHealth().then(setFeedHealth);
      void window.pumpdeck.getCircuitBreaker().then(setBreaker);
    }, 5_000);

    return () => {
      unsubEvent();
      unsubStatus();
      unsubHit();
      unsubPaper();
      clearInterval(marketTimer);
      clearInterval(healthTimer);
    };
  }, [refreshWallets, refreshStats]);

  const categoryByAddress = useMemo(() => {
    const m = new Map<string, WalletCategory>();
    for (const w of wallets) m.set(w.address, w.category);
    return m;
  }, [wallets]);

  const politicianCount = useMemo(
    () => wallets.filter((w) => w.category === 'politician').length,
    [wallets],
  );

  const visibleHits = useMemo(
    () =>
      lens === 'politician'
        ? hits.filter((h) => categoryByAddress.get(h.address) === 'politician')
        : hits,
    [hits, lens, categoryByAddress],
  );

  // Fresh, lower-risk launches — the "worth a look" column.
  const movers = useMemo(
    () => events.filter((e) => e.report.tier === 'low' || e.report.tier === 'medium').slice(0, 8),
    [events],
  );

  const flagged = useMemo(
    () => events.filter((e) => e.report.tier === 'high' || e.report.tier === 'critical').length,
    [events],
  );

  async function handleAdd(input: {
    address: string;
    label: string;
    category: WalletCategory;
    twitter: string;
  }) {
    const res = await window.pumpdeck.addTrackedWallet({
      address: input.address,
      label: input.label,
      category: input.category,
      twitter: input.twitter || null,
    });
    if (!res.ok) return res.error ?? 'Failed to add wallet';
    await refreshWallets();
    return null;
  }

  async function handleRemove(address: string) {
    await window.pumpdeck.removeTrackedWallet(address);
    await refreshWallets();
  }

  return (
    <div
      style={{
        maxWidth: '1200px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      {/* Header */}
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Command Center
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          What notable money is doing — right now.
        </h1>
      </div>

      {/* Daily-loss circuit breaker (only shows when cautious/tripped) */}
      <CircuitBreakerBanner b={breaker} />

      {/* Tracked-coin market context + picker */}
      <div
        className="glass-card"
        style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
            <span className="eyebrow">Your coins</span>
            <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
              live prices · drives Long-term &amp; Simulation
            </span>
          </div>
          <button
            className="btn-ghost"
            style={{ padding: '0.3rem 0.7rem', fontSize: '0.7rem' }}
            onClick={() => {
              setShowCoins((v) => !v);
            }}
          >
            {showCoins ? 'Done' : 'Edit coins'}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {showCoins && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              style={{ overflow: 'hidden' }}
            >
              <div style={{ padding: '0.5rem 0.1rem 0.25rem' }}>
                <CoinPicker onChange={refreshMarkets} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {markets.length > 0 ? (
          <MarketTicker coins={markets} />
        ) : (
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            {showCoins ? 'Pick coins above to populate the ticker.' : 'Loading prices…'}
          </p>
        )}

        {/* Broad-market sentiment context (renders only once a reading is in) */}
        <FearGreedGauge />
      </div>

      {/* Feed health + signal entry funnel */}
      <FeedHealthBar health={feedHealth} />

      {/* Stat row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem' }}>
        <Stat
          label="Feed"
          value={
            status === 'connected' ? 'Live' : status === 'connecting' ? 'Connecting' : 'Offline'
          }
          accent={status === 'connected'}
        />
        <Stat label="Scored this session" value={String(events.length)} />
        <Stat label="High-risk flagged" value={String(flagged)} />
        <Stat label="Tracked wallets" value={String(wallets.length)} accent={wallets.length > 0} />
      </div>

      {/* Main two-column */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.4fr 1fr',
          gap: '1.25rem',
          alignItems: 'start',
        }}
      >
        {/* ── Tracked wallets ── */}
        <div
          className="glass-card"
          style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <h3 className="section-title">Tracked Wallets · Live</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              {/* Politicians lens — only worth showing once politicians are tracked */}
              {politicianCount > 0 && (
                <div
                  style={{
                    display: 'flex',
                    gap: '0.125rem',
                    padding: '0.15rem',
                    borderRadius: '0.6rem',
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {(['all', 'politician'] as const).map((l) => {
                    const active = lens === l;
                    return (
                      <button
                        key={l}
                        onClick={() => {
                          setLens(l);
                        }}
                        style={{
                          background: active ? 'var(--accent-soft)' : 'transparent',
                          border: active
                            ? '1px solid var(--border-bright)'
                            : '1px solid transparent',
                          color: active ? 'var(--accent)' : 'var(--text-muted)',
                          borderRadius: '0.45rem',
                          padding: '0.2rem 0.5rem',
                          fontSize: '0.66rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        {l === 'all' ? 'All' : `Politicians · ${politicianCount}`}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                className="btn-ghost"
                style={{ padding: '0.35rem 0.7rem', fontSize: '0.7rem' }}
                onClick={() => {
                  setShowManager((v) => !v);
                }}
              >
                {showManager ? 'Done' : 'Manage'}
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {showManager && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                style={{ overflow: 'hidden' }}
              >
                <WalletManager
                  wallets={wallets}
                  curated={curated}
                  onAdd={handleAdd}
                  onRemove={(a) => void handleRemove(a)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {!showManager && <Leaderboard stats={stats} />}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: 120 }}>
            {visibleHits.length === 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.6rem',
                  padding: '2.5rem 1rem',
                  textAlign: 'center',
                  color: 'var(--text-dim)',
                }}
              >
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {wallets.length === 0
                    ? 'No wallets tracked yet.'
                    : 'Watching — no trades from your wallets yet.'}
                </span>
                <span style={{ fontSize: '0.75rem', maxWidth: 320 }}>
                  {wallets.length === 0
                    ? 'Add a notable wallet (paste its address + a label) to get pinged the moment it apes into or dumps a pump.fun coin.'
                    : 'A buy or sell by any tracked wallet shows up here the instant it lands on-chain.'}
                </span>
                {wallets.length === 0 && !showManager && (
                  <button
                    className="btn-primary"
                    style={{ marginTop: '0.4rem' }}
                    onClick={() => {
                      setShowManager(true);
                    }}
                  >
                    Add a wallet
                  </button>
                )}
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {visibleHits.map((hit) => (
                  <HitRow
                    key={hit.id}
                    hit={hit}
                    category={categoryByAddress.get(hit.address) ?? 'other'}
                    onAnalyze={onAnalyze}
                  />
                ))}
              </AnimatePresence>
            )}
          </div>
        </div>

        {/* ── Right column ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Paper-trading P&L — strategy edge comparison */}
          <PaperCard strategies={strategies} autoTrade={autoTrade} />

          {/* Creator leaderboard — repeat deployers & their rug record */}
          <DeployerBoard deployers={deployers} />

          {/* Quick analyze */}
          <div
            className="glass-card"
            style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
          >
            <h3 className="section-title">Vet a Mint</h3>
            <QuickAnalyze onAnalyze={onAnalyze} />
          </div>

          {/* Fresh low-risk launches */}
          <div
            className="glass-card"
            style={{
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
            }}
          >
            <h3 className="section-title">Fresh · Lower-Risk Launches</h3>
            {movers.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                {status === 'connected'
                  ? 'Scanning new launches…'
                  : 'Feed offline — start it from the Live Feed tab.'}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {movers.map((e) => (
                  <button
                    key={`${e.snapshot.mint}-${e.snapshot.observedAt}`}
                    onClick={() => {
                      onAnalyze(e.snapshot.mint);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.5rem 0.6rem',
                      borderRadius: '0.7rem',
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      color: 'var(--text)',
                    }}
                  >
                    <RiskBadge tier={e.report.tier} score={e.report.score} size="sm" />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {e.snapshot.symbol || '???'}
                      <span
                        style={{
                          color: 'var(--text-muted)',
                          fontWeight: 400,
                          marginLeft: '0.4rem',
                        }}
                      >
                        {e.snapshot.name || 'Unknown'}
                      </span>
                    </span>
                    <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                      {timeAgo(e.snapshot.observedAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function QuickAnalyze({ onAnalyze }: { onAnalyze: (mint: string) => void }) {
  const [mint, setMint] = useState('');
  return (
    <div style={{ display: 'flex', gap: '0.5rem' }}>
      <input
        type="text"
        placeholder="Paste mint address…"
        value={mint}
        onChange={(e) => {
          setMint(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && mint.trim()) onAnalyze(mint.trim());
        }}
        style={{ flex: 1 }}
      />
      <button
        className="btn-primary"
        disabled={!mint.trim()}
        onClick={() => {
          if (mint.trim()) onAnalyze(mint.trim());
        }}
      >
        Analyze
      </button>
    </div>
  );
}
