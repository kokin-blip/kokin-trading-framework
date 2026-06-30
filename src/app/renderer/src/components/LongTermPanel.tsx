import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LoadingState, SkeletonCard } from './Loading';
import { CoinPicker } from './CoinPicker';
import { InfoHint } from './InfoHint';
import type { LongTermSignal, LongTermAction } from '../../../ipc-types';

const ACTION_META: Record<
  LongTermAction,
  { label: string; color: string; bg: string; border: string }
> = {
  accumulate: {
    label: 'Accumulate',
    color: 'var(--tier-low)',
    bg: 'rgba(52,211,153,0.10)',
    border: 'rgba(52,211,153,0.30)',
  },
  hold: {
    label: 'Hold',
    color: 'var(--text-muted)',
    bg: 'var(--surface-2)',
    border: 'var(--border)',
  },
  trim: {
    label: 'Trim',
    color: '#fbbf24',
    bg: 'rgba(251,191,36,0.10)',
    border: 'rgba(251,191,36,0.30)',
  },
  exit: {
    label: 'Exit',
    color: 'var(--tier-high)',
    bg: 'rgba(251,113,133,0.10)',
    border: 'rgba(251,113,133,0.30)',
  },
};

function fmtUsd(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
}

/** Minimal inline sparkline of the recent daily closes. */
function Spark({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return null;
  const w = 120;
  const h = 34;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / span) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SignalCard({ s }: { s: LongTermSignal }) {
  const meta = ACTION_META[s.action];
  const up = (s.change24hPct ?? 0) >= 0;
  return (
    <motion.div
      layout
      className="glass-card"
      style={{
        padding: '1.1rem 1.25rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', minWidth: 0 }}>
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text)' }}>
            {s.symbol}
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-dim)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {s.name}
          </span>
        </div>
        {/* A read-only signal chip, not a control. The leading dot + "signal"
            caption + default cursor make clear it's the model's recommendation,
            not a button you press to act. */}
        <span
          title="The model's read on this coin — decision support, not a button. Acting is up to you."
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            cursor: 'default',
            fontSize: '0.66rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: meta.color,
            background: meta.bg,
            border: `1px solid ${meta.border}`,
            borderRadius: '0.4rem',
            padding: '0.2rem 0.5rem',
          }}
        >
          <span
            style={{ width: 6, height: 6, borderRadius: '50%', background: meta.color, flexShrink: 0 }}
          />
          <span style={{ opacity: 0.65, fontWeight: 600 }}>signal</span>
          {meta.label}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div>
          <div
            style={{
              fontSize: '1.25rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: 'var(--text)',
              lineHeight: 1,
            }}
          >
            {fmtUsd(s.priceUsd)}
          </div>
          {s.change24hPct !== null && (
            <div
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                color: up ? 'var(--tier-low)' : 'var(--tier-high)',
                marginTop: '0.2rem',
              }}
            >
              {up ? '▲' : '▼'} {Math.abs(s.change24hPct).toFixed(1)}% · 24h
            </div>
          )}
        </div>
        <Spark data={s.spark} color={s.bull ? 'var(--tier-low)' : 'var(--tier-high)'} />
      </div>

      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {s.rationale}
      </p>

      <div
        style={{ display: 'flex', gap: '1.25rem', fontSize: '0.66rem', color: 'var(--text-dim)' }}
      >
        <span>
          RSI{' '}
          <strong style={{ color: 'var(--text-muted)' }}>
            {s.rsi !== null ? s.rsi.toFixed(0) : '—'}
          </strong>
        </span>
        <span>
          vs 200d{' '}
          <strong style={{ color: s.bull ? 'var(--tier-low)' : 'var(--tier-high)' }}>
            {s.pctFromTrend !== null
              ? `${s.pctFromTrend >= 0 ? '+' : ''}${s.pctFromTrend.toFixed(0)}%`
              : '—'}
          </strong>
        </span>
        <span>
          regime{' '}
          <strong style={{ color: s.bull ? 'var(--tier-low)' : 'var(--tier-high)' }}>
            {s.bull ? 'bull' : 'bear'}
          </strong>
        </span>
        {s.volatilityPct !== null && (
          <span title="Annualized realized volatility over the last 30 days. A volatile tape needs a stronger signal before acting on sentiment.">
            vol{' '}
            <strong style={{ color: s.regime === 'volatile' ? '#fbbf24' : 'var(--text-muted)' }}>
              {s.volatilityPct.toFixed(0)}%{s.regime === 'volatile' ? ' ⚡' : ''}
            </strong>
          </span>
        )}
      </div>

      {s.unlock && <UnlockFlag u={s.unlock} symbol={s.symbol} />}

      {s.backtest && <Backtest bt={s.backtest} />}
    </motion.div>
  );
}

/** Compact tokens formatter, e.g. 58_598_571 → "58.6M". */
function fmtTokens(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}

/** Supply-overhang flag: the next vesting unlock for this coin. */
function UnlockFlag({ u, symbol }: { u: NonNullable<LongTermSignal['unlock']>; symbol: string }) {
  const days = Math.max(0, Math.round((u.date - Date.now()) / 86_400_000));
  const when = days === 0 ? 'today' : days === 1 ? 'in 1 day' : `in ${days} days`;
  // Big unlocks (≥1% of supply) are the ones worth a sharper color.
  const heavy = u.pctSupply !== null && u.pctSupply >= 1;
  const color = heavy ? '#fbbf24' : 'var(--text-muted)';
  const size =
    u.pctSupply !== null
      ? `~${u.pctSupply.toFixed(u.pctSupply < 1 ? 2 : 1)}% of supply`
      : `${fmtTokens(u.amountTokens)} ${symbol}`;
  return (
    <div
      title={`Next vesting unlock: ${fmtTokens(u.amountTokens)} ${symbol} on ${new Date(u.date).toLocaleDateString()}. Large unlocks add sell pressure.`}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.4rem',
        fontSize: '0.66rem',
        color,
        background: heavy ? 'rgba(251,191,36,0.08)' : 'var(--surface-2)',
        border: `1px solid ${heavy ? 'rgba(251,191,36,0.25)' : 'var(--border)'}`,
        borderRadius: '0.45rem',
        padding: '0.3rem 0.5rem',
      }}
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
      >
        <rect x="3" y="11" width="18" height="10" rx="2" />
        <path d="M7 11V7a5 5 0 0 1 9.9-1" />
      </svg>
      <span>
        Unlocks <strong>{size}</strong> {when}
      </span>
    </div>
  );
}

/** 1-year backtest readout: did timing the trend beat just holding? */
function Backtest({ bt }: { bt: NonNullable<LongTermSignal['backtest']> }) {
  const beat = bt.totalReturnPct >= bt.buyHoldReturnPct;
  const stratColor = bt.totalReturnPct >= 0 ? 'var(--tier-low)' : 'var(--tier-high)';
  const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(0)}%`;
  return (
    <div
      style={{
        borderTop: '1px solid var(--border)',
        paddingTop: '0.6rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.3rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span
          style={{
            fontSize: '0.6rem',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: 'var(--text-dim)',
          }}
        >
          {bt.days}-day backtest
        </span>
        <span
          title="Strategy return vs simply buying and holding over the same window"
          style={{
            fontSize: '0.62rem',
            fontWeight: 700,
            color: beat ? 'var(--tier-low)' : 'var(--text-muted)',
          }}
        >
          {beat ? 'beat hold' : 'lagged hold'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.7rem', alignItems: 'baseline' }}>
        <span>
          strat <strong style={{ color: stratColor }}>{fmt(bt.totalReturnPct)}</strong>
        </span>
        <span style={{ color: 'var(--text-dim)' }}>
          hold <strong style={{ color: 'var(--text-muted)' }}>{fmt(bt.buyHoldReturnPct)}</strong>
        </span>
      </div>
      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.62rem', color: 'var(--text-dim)' }}>
        <span>maxDD −{bt.maxDrawdownPct.toFixed(0)}%</span>
        <span>{bt.trades} trades</span>
        <span>{bt.winRatePct.toFixed(0)}% win</span>
        <span>{bt.exposurePct.toFixed(0)}% invested</span>
      </div>
    </div>
  );
}

export function LongTermPanel() {
  const [signals, setSignals] = useState<LongTermSignal[] | null>(null);
  const [showCoins, setShowCoins] = useState(false);

  const load = useCallback(() => {
    void window.kokintrader.getLongTermSignals().then(setSignals);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5 * 60_000); // signals are daily; refresh gently
    return () => {
      clearInterval(t);
    };
  }, [load]);

  // Changing the tracked set can add/remove coins here; reflect it right away.
  const onCoinsChanged = useCallback(() => {
    setSignals(null);
    load();
  }, [load]);

  return (
    <div
      style={{
        maxWidth: '1100px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      <div
        className="fade-up"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '1rem',
        }}
      >
        <div>
          <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
            Long-term · Majors
          </p>
          <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
            Buy strength, accumulate dips, trim froth.
          </h1>
          <p
            style={{
              margin: '0.6rem 0 0',
              color: 'var(--text-muted)',
              fontSize: '0.85rem',
              maxWidth: 620,
              lineHeight: 1.55,
            }}
          >
            A slow, transparent read on blue-chips — trend (200-day average) + buy-the-dip (RSI) on
            daily closes. Decision support, not auto-trading: the call and the reasoning, so you act
            when it&apos;s actually great. Only your <strong>established</strong> coins appear here
            — memecoins are left out (they don&apos;t survive a 200-day horizon).
          </p>
          <div
            style={{
              display: 'flex',
              gap: '0.9rem',
              marginTop: '0.6rem',
              fontSize: '0.72rem',
              color: 'var(--text-dim)',
            }}
          >
            <span>
              Regime
              <InfoHint id="regime" />
            </span>
            <span>
              RSI
              <InfoHint id="rsi" />
            </span>
            <span>
              200-day
              <InfoHint id="trend200" />
            </span>
            <span>
              Backtest
              <InfoHint id="backtest" />
            </span>
          </div>
        </div>
        <button
          className="btn-ghost"
          style={{
            padding: '0.35rem 0.75rem',
            fontSize: '0.72rem',
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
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
            <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
              <CoinPicker onChange={onCoinsChanged} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {signals === null ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <LoadingState
            message="Fetching a year of daily prices for the majors…"
            hint="Free market data is rate-limited, so the first load can take ~30s. It's cached after."
          />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
              gap: '1rem',
            }}
          >
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </div>
      ) : signals.length === 0 ? (
        <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
          Nothing to show yet. Make sure at least one <strong>established</strong> coin is selected
          (use <em>Edit coins</em>) — memecoins don&apos;t appear here. If you have, the free price
          source is just rate-limited and it&apos;ll fill in shortly.
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '1rem',
          }}
        >
          {signals.map((s) => (
            <SignalCard key={s.id} s={s} />
          ))}
        </div>
      )}

      {signals !== null && signals.length > 0 && (
        <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
          Signals recompute hourly from free daily price data. This is decision support — a paper
          book that acts on these is a fast follow.
        </p>
      )}
    </div>
  );
}
