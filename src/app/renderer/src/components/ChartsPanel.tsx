import { useState, useEffect, useMemo, useCallback, type CSSProperties } from 'react';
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

export function ChartsPanel({ initialCoinId }: { initialCoinId?: string | undefined }) {
  const [catalog, setCatalog] = useState<CoinMeta[]>([]);
  const [coinId, setCoinId] = useState(initialCoinId ?? 'bitcoin');
  const [timeframe, setTimeframe] = useState<CandleTimeframe>('1D');
  const [series, setSeries] = useState<CandleSeries | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  useEffect(() => {
    void window.kokincrypto.getCoins().then(({ catalog: cat, tracked }) => {
      // Prefer the tracked set up front, then the rest of the catalog.
      const ids = new Set(tracked.map((c) => c.id));
      setCatalog([...tracked, ...cat.filter((c) => !ids.has(c.id))]);
    });
  }, []);

  const loadCandles = useCallback(async () => {
    setLoading(true);
    const s = await window.kokincrypto.getCoinCandles(coinId, timeframe);
    setSeries(s);
    setLastUpdated(Date.now());
    setLoading(false);
  }, [coinId, timeframe]);

  useEffect(() => {
    void loadCandles();
    const t = setInterval(() => void loadCandles(), 60_000); // refresh the latest candle gently
    return () => {
      clearInterval(t);
    };
  }, [loadCandles]);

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

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {lastUpdated && (
              <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                Updated {new Date(lastUpdated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
            <button className="btn-ghost" disabled={loading} onClick={() => void loadCandles()}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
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
              No chart data for {coin?.symbol ?? 'this coin'} right now. The free price source may be
              rate-limited; it retries every minute, or use Refresh.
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

      <PlaybackCard candles={candles} symbol={coin?.symbol ?? ''} />

      <DcaCard coinId={coinId} symbol={coin?.symbol ?? ''} />
    </div>
  );
}

const DAY_MS = 86_400_000;
const SPEEDS = [1, 2, 4, 8];

/**
 * Playback simulator: "invest $X at this point, then watch it ride the market."
 * Walks a cursor along the loaded closes, valuing a fixed-quantity position at
 * each step and reporting P&L + the per-day / per-week rate so far. Pure replay
 * of already-loaded candles — no extra fetches.
 */
function PlaybackCard({ candles, symbol }: { candles: Ohlc[]; symbol: string }) {
  const [investStr, setInvestStr] = useState('1000');
  const [startIdx, setStartIdx] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);

  const n = candles.length;
  const last = n - 1;

  // New coin/timeframe → reset to the start of the fresh series.
  useEffect(() => {
    setStartIdx(0);
    setCursor(0);
    setPlaying(false);
  }, [candles]);

  // Advance the cursor while playing; stop at the end.
  useEffect(() => {
    if (!playing || n < 2) return;
    const id = setInterval(() => {
      setCursor((c) => {
        if (c >= last) {
          setPlaying(false);
          return c;
        }
        return c + 1;
      });
    }, 600 / speed);
    return () => clearInterval(id);
  }, [playing, speed, n, last]);

  if (n < 2) return null;

  const sIdx = Math.min(startIdx, last - 1);
  const cIdx = Math.max(sIdx, Math.min(cursor, last));
  const invest = Math.max(0, Number(investStr) || 0);
  const startClose = candles[sIdx]!.c;
  const curClose = candles[cIdx]!.c;
  const qty = startClose > 0 ? invest / startClose : 0;
  const value = qty * curClose;
  const pnl = value - invest;
  const pnlPct = invest > 0 ? (pnl / invest) * 100 : 0;
  const elapsedDays = Math.max(0, (candles[cIdx]!.t - candles[sIdx]!.t) / DAY_MS);
  const perDay = elapsedDays > 0 ? pnl / elapsedDays : 0;
  const perWeek = perDay * 7;
  const pos = pnl >= 0;
  const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
  const signed = (x: number) => `${x >= 0 ? '+' : '−'}${fmtUsd(Math.abs(x))}`;

  // Line chart of closes; the traveled segment (start→cursor) drawn in accent.
  const W = 1000;
  const H = 220;
  const pad = 10;
  const lo = Math.min(...candles.map((k) => k.c));
  const hi = Math.max(...candles.map((k) => k.c));
  const span = hi - lo || 1;
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - 2 * pad);
  const line = (a: number, b: number) =>
    candles.slice(a, b + 1).map((k, j) => `${x(a + j).toFixed(1)},${y(k.c).toFixed(1)}`).join(' ');

  const ctrlBtn = (active: boolean): CSSProperties => ({
    padding: '0.3rem 0.6rem',
    borderRadius: '0.5rem',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
    background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: '0.72rem',
    fontWeight: 700,
    fontFamily: 'inherit',
  });

  return (
    <div className="glass-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <h3 className="section-title" style={{ margin: 0 }}>Playback · {symbol}</h3>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
          {fmtDate(candles[sIdx]!.t)} → {fmtDate(candles[cIdx]!.t)} · {Math.round(elapsedDays)}d
        </span>
      </div>

      {/* the market line with the traveled segment + cursor */}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
        <polyline points={line(0, last)} fill="none" stroke="var(--border-bright)" strokeWidth={1.5} strokeLinejoin="round" />
        <polyline points={line(sIdx, cIdx)} fill="none" stroke={pos ? 'var(--tier-low)' : 'var(--tier-high)'} strokeWidth={2.5} strokeLinejoin="round" />
        <line x1={x(sIdx)} x2={x(sIdx)} y1={pad} y2={H - pad} stroke="var(--text-dim)" strokeWidth={1} strokeDasharray="4 3" />
        <line x1={x(cIdx)} x2={x(cIdx)} y1={pad} y2={H - pad} stroke="var(--accent)" strokeWidth={1.5} />
      </svg>

      {/* invested amount + the wallet value as it rides the line */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.85rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
          <span className="eyebrow">Invested</span>
          <input type="number" value={investStr} onChange={(e) => setInvestStr(e.target.value)} style={{ width: 110, fontSize: '0.95rem', fontWeight: 700 }} />
        </div>
        <Metric label="Wallet value" value={fmtUsd(value)} note={`${qty.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${symbol}`} />
        <Metric label="P&L" value={signed(pnl)} note={`${pos ? '+' : '−'}${Math.abs(pnlPct).toFixed(1)}%`} color={pos ? 'var(--tier-low)' : 'var(--tier-high)'} />
        <Metric label="Per day" value={signed(perDay)} color={perDay >= 0 ? 'var(--tier-low)' : 'var(--tier-high)'} />
        <Metric label="Per week" value={signed(perWeek)} color={perWeek >= 0 ? 'var(--tier-low)' : 'var(--tier-high)'} />
      </div>

      {/* start point + scrubber */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
          <span style={{ width: 64 }}>Start</span>
          <input
            type="range" min={0} max={last - 1} value={sIdx}
            onChange={(e) => { const v = Number(e.target.value); setStartIdx(v); setCursor(v); setPlaying(false); }}
            style={{ flex: 1 }}
          />
          <span style={{ width: 84, textAlign: 'right', color: 'var(--text-muted)' }}>{fmtDate(candles[sIdx]!.t)}</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
          <span style={{ width: 64 }}>Now</span>
          <input
            type="range" min={sIdx} max={last} value={cIdx}
            onChange={(e) => { setCursor(Number(e.target.value)); setPlaying(false); }}
            style={{ flex: 1 }}
          />
          <span style={{ width: 84, textAlign: 'right', color: 'var(--text-muted)' }}>{fmtDate(candles[cIdx]!.t)}</span>
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          style={ctrlBtn(playing)}
          onClick={() => {
            if (cIdx >= last) setCursor(sIdx); // restart if parked at the end
            setPlaying((p) => !p);
          }}
        >
          {playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <button style={ctrlBtn(false)} onClick={() => { setCursor(sIdx); setPlaying(false); }}>↺ Reset</button>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginLeft: '0.25rem' }}>Speed</span>
        {SPEEDS.map((s) => (
          <button key={s} style={ctrlBtn(s === speed)} onClick={() => setSpeed(s)}>{s}×</button>
        ))}
      </div>

      <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-dim)' }}>
        A single-coin replay over the loaded candles — pick a start, press play, and watch the position
        ride the price. For day/week figures use a daily timeframe (1M/1Y). Ignores fees &amp; taxes.
      </p>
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
      void window.kokincrypto.getDcaPlan(coinId, amt, days).then((p) => {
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
