import { useState, useEffect, useMemo } from 'react';
import type { CoinMeta, CandleTimeframe, CandleSeries, Ohlc, DcaResult } from '../../../ipc-types';

const TIMEFRAMES: CandleTimeframe[] = ['1H', '1D', '1W', '1M', '1Y'];

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 6 })}`;
}

/** Candlestick chart over an OHLC series, scaled to the window's high/low. */
function Candles({ candles }: { candles: Ohlc[] }) {
  const W = 1000;
  const H = 380;
  const padTop = 12;
  const padBottom = 18;
  const { lo, hi } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const k of candles) {
      if (k.l < lo) lo = k.l;
      if (k.h > hi) hi = k.h;
    }
    return { lo, hi };
  }, [candles]);
  if (candles.length < 2 || !Number.isFinite(lo) || hi <= lo) return null;

  const span = hi - lo;
  const plotH = H - padTop - padBottom;
  const y = (v: number) => padTop + (1 - (v - lo) / span) * plotH;
  const step = W / candles.length;
  const bodyW = Math.max(1, Math.min(step * 0.7, 14));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      preserveAspectRatio="none"
      style={{ display: 'block' }}
    >
      {/* horizontal gridlines at quartiles */}
      {[0.25, 0.5, 0.75].map((f) => (
        <line
          key={f}
          x1={0}
          x2={W}
          y1={padTop + f * plotH}
          y2={padTop + f * plotH}
          stroke="var(--border)"
          strokeWidth={1}
        />
      ))}
      {candles.map((k, i) => {
        const up = k.c >= k.o;
        const color = up ? 'var(--tier-low)' : 'var(--tier-high)';
        const cx = i * step + step / 2;
        const yo = y(k.o);
        const yc = y(k.c);
        const top = Math.min(yo, yc);
        const bodyH = Math.max(1, Math.abs(yc - yo));
        return (
          <g key={k.t}>
            <line x1={cx} x2={cx} y1={y(k.h)} y2={y(k.l)} stroke={color} strokeWidth={1} />
            <rect x={cx - bodyW / 2} y={top} width={bodyW} height={bodyH} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

export function ChartsPanel({ initialCoinId }: { initialCoinId?: string }) {
  const [catalog, setCatalog] = useState<CoinMeta[]>([]);
  const [coinId, setCoinId] = useState(initialCoinId ?? 'bitcoin');
  const [timeframe, setTimeframe] = useState<CandleTimeframe>('1D');
  const [series, setSeries] = useState<CandleSeries | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void window.pumpdeck.getCoins().then(({ catalog: cat, tracked }) => {
      // Prefer the tracked set up front, then the rest of the catalog.
      const ids = new Set(tracked.map((c) => c.id));
      setCatalog([...tracked, ...cat.filter((c) => !ids.has(c.id))]);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const load = () => {
      void window.pumpdeck.getCoinCandles(coinId, timeframe).then((s) => {
        if (!alive) return;
        setSeries(s);
        setLoading(false);
      });
    };
    load();
    const t = setInterval(load, 60_000); // refresh the latest candle gently
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [coinId, timeframe]);

  // Always include the selected coin in the dropdown, even if it came from
  // Markets/trending and isn't in the catalog.
  const options = useMemo(() => {
    if (catalog.some((c) => c.id === coinId)) return catalog;
    return [
      { id: coinId, symbol: coinId.toUpperCase(), name: coinId, kind: 'custom' as const },
      ...catalog,
    ];
  }, [catalog, coinId]);

  const coin = options.find((c) => c.id === coinId);
  const candles = series?.candles ?? [];
  const last = candles[candles.length - 1]?.c ?? null;
  const first = candles[0]?.o ?? null;
  const changePct =
    last !== null && first !== null && first > 0 ? ((last - first) / first) * 100 : null;
  const up = (changePct ?? 0) >= 0;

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
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Charts
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Price action, candle by candle.
        </h1>
      </div>

      <div
        className="glass-card"
        style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}
      >
        {/* header: coin select + last price + timeframe */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <select
              value={coinId}
              onChange={(e) => {
                setCoinId(e.target.value);
              }}
              style={{
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-inner)',
                padding: '0.5rem 0.7rem',
                fontFamily: 'inherit',
                fontSize: '0.85rem',
                fontWeight: 700,
                outline: 'none',
              }}
            >
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.symbol} · {c.name}
                </option>
              ))}
            </select>
            {last !== null && (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                <span
                  style={{
                    fontSize: '1.4rem',
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    color: 'var(--text)',
                  }}
                >
                  {fmtUsd(last)}
                </span>
                {changePct !== null && (
                  <span
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: up ? 'var(--tier-low)' : 'var(--tier-high)',
                    }}
                  >
                    {up ? '▲' : '▼'} {Math.abs(changePct).toFixed(2)}% · {timeframe}
                  </span>
                )}
              </div>
            )}
          </div>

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
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf;
              return (
                <button
                  key={tf}
                  onClick={() => {
                    setTimeframe(tf);
                  }}
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    border: active ? '1px solid var(--border-bright)' : '1px solid transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderRadius: '0.45rem',
                    padding: '0.3rem 0.7rem',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {tf}
                </button>
              );
            })}
          </div>
        </div>

        {/* chart body */}
        <div
          style={{
            minHeight: 380,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {loading && series === null ? (
            <span style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
              Loading {coin?.symbol ?? ''} candles…
            </span>
          ) : candles.length < 2 ? (
            <span
              style={{
                color: 'var(--text-dim)',
                fontSize: '0.85rem',
                maxWidth: 360,
                textAlign: 'center',
              }}
            >
              No chart data for {coin?.symbol ?? 'this coin'} right now — the free price source is
              rate-limited; it&apos;ll fill in shortly.
            </span>
          ) : (
            <Candles candles={candles} />
          )}
        </div>

        {series && series.source !== 'none' && candles.length >= 2 && (
          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            {candles.length} candles · source:{' '}
            {series.source === 'coinbase' ? 'Coinbase' : 'CoinGecko'} · free market data
          </p>
        )}
      </div>

      <DcaCard coinId={coinId} symbol={coin?.symbol ?? ''} />
    </div>
  );
}

const FREQ: { label: string; days: number }[] = [
  { label: 'Daily', days: 1 },
  { label: 'Weekly', days: 7 },
  { label: 'Monthly', days: 30 },
];

/** "What if I'd DCA'd into this coin?" — a backtest over the coin's daily history. */
function DcaCard({ coinId, symbol }: { coinId: string; symbol: string }) {
  const [contrib, setContrib] = useState('100');
  const [days, setDays] = useState(7);
  const [plan, setPlan] = useState<DcaResult | null>(null);
  const [ran, setRan] = useState(false);

  useEffect(() => {
    let alive = true;
    const amt = Number(contrib);
    if (!(amt > 0)) return;
    const t = setTimeout(() => {
      void window.pumpdeck.getDcaPlan(coinId, amt, days).then((p) => {
        if (!alive) return;
        setPlan(p);
        setRan(true);
      });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [coinId, contrib, days]);

  const beatLump = plan !== null && plan.returnPct >= plan.lumpSumReturnPct;
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(0)}%`;

  return (
    <div
      className="glass-card"
      style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '0.5rem',
          flexWrap: 'wrap',
        }}
      >
        <h3 className="section-title">DCA simulator · {symbol}</h3>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          over the coin&apos;s daily history
        </span>
      </div>
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
          }}
        >
          $
          <input
            type="number"
            value={contrib}
            onChange={(e) => {
              setContrib(e.target.value);
            }}
            style={{ width: 90 }}
          />
        </label>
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
          {FREQ.map((f) => {
            const active = days === f.days;
            return (
              <button
                key={f.days}
                onClick={() => {
                  setDays(f.days);
                }}
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  border: active ? '1px solid var(--border-bright)' : '1px solid transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  borderRadius: '0.45rem',
                  padding: '0.3rem 0.7rem',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {plan === null ? (
        <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-dim)' }}>
          {ran ? 'Not enough price history to simulate this one yet.' : 'Simulating…'}
        </p>
      ) : (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.75rem 1.75rem',
            alignItems: 'baseline',
          }}
        >
          <Metric
            label="Invested"
            value={fmt(plan.investedUsd)}
            note={`${plan.contributions} buys`}
          />
          <Metric
            label="Worth now"
            value={fmt(plan.valueUsd)}
            color={plan.returnPct >= 0 ? 'var(--tier-low)' : 'var(--tier-high)'}
            note={pct(plan.returnPct)}
          />
          <Metric
            label="Avg cost"
            value={`$${plan.avgCostUsd < 1 ? plan.avgCostUsd.toFixed(4) : plan.avgCostUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}
          />
          <Metric
            label="vs lump-sum"
            value={pct(plan.lumpSumReturnPct)}
            color={beatLump ? 'var(--tier-low)' : 'var(--text-muted)'}
            note={beatLump ? 'DCA won' : 'lump-sum won'}
          />
        </div>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  note,
  color,
}: {
  label: string;
  value: string;
  note?: string;
  color?: string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
      <span className="eyebrow">{label}</span>
      <span
        style={{
          fontSize: '1.1rem',
          fontWeight: 700,
          color: color ?? 'var(--text)',
          lineHeight: 1,
        }}
      >
        {value}
      </span>
      {note && <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>{note}</span>}
    </div>
  );
}
