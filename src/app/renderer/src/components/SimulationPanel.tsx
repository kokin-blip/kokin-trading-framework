import { useState, useEffect, useCallback } from 'react';
import { Spinner, LoadingState } from './Loading';
import type { LongTermSim, LongTermSignal } from '../../../ipc-types';

const WINDOWS: { label: string; days: number }[] = [
  { label: '1W', days: 7 },
  { label: '1M', days: 30 },
  { label: '3M', days: 90 },
  { label: '6M', days: 180 },
  { label: '1Y', days: 365 },
];

function pctStr(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

/** Dual-line equity chart: strategy vs buy-and-hold (both normalized to start=1). */
function EquityChart({ strat, hold, marks }: { strat: number[]; hold: number[]; marks: { i: number; kind: 'buy' | 'sell' }[] }) {
  const W = 640;
  const H = 220;
  const PAD = 8;
  const n = Math.min(strat.length, hold.length);
  if (n < 2) return <p style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Not enough data in this window.</p>;
  const all = [...strat.slice(0, n), ...hold.slice(0, n)];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (i: number) => PAD + (i / (n - 1)) * (W - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - min) / span) * (H - 2 * PAD);
  const line = (arr: number[]) => arr.slice(0, n).map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const baselineY = y(1); // the "started here" line

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: 220, display: 'block' }}>
      {/* start baseline */}
      <line x1={PAD} y1={baselineY} x2={W - PAD} y2={baselineY} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 4" />
      {/* buy-and-hold */}
      <polyline points={line(hold)} fill="none" stroke="var(--text-dim)" strokeWidth="1.6" strokeLinejoin="round" />
      {/* strategy */}
      <polyline points={line(strat)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      {/* trade markers on the strategy line */}
      {marks.map((m, k) =>
        m.i < n ? (
          <circle
            key={k}
            cx={x(m.i)}
            cy={y(strat[m.i]!)}
            r="3"
            fill={m.kind === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)'}
            stroke="var(--bg)"
            strokeWidth="1"
          />
        ) : null,
      )}
    </svg>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
      <span style={{ fontSize: '0.62rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)' }}>{label}</span>
      <span style={{ fontSize: '1.05rem', fontWeight: 700, color: color ?? 'var(--text)', lineHeight: 1 }}>{value}</span>
    </div>
  );
}

function PillRow<T extends string | number>({
  options,
  selected,
  onSelect,
}: {
  options: { label: string; value: T }[];
  selected: T;
  onSelect: (v: T) => void;
}) {
  return (
    <div style={{ display: 'inline-flex', gap: '0.125rem', padding: '0.25rem', borderRadius: '0.75rem', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
      {options.map((o) => {
        const active = o.value === selected;
        return (
          <button
            key={String(o.value)}
            onClick={() => { onSelect(o.value); }}
            style={{
              border: active ? '1px solid var(--border-bright)' : '1px solid transparent',
              background: active ? 'var(--accent-soft)' : 'transparent',
              color: active ? 'var(--accent)' : 'var(--text-muted)',
              borderRadius: '0.5rem',
              padding: '0.35rem 0.8rem',
              fontSize: '0.78rem',
              fontWeight: active ? 600 : 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SimulationPanel() {
  const [coins, setCoins] = useState<{ label: string; value: string }[]>([]);
  const [coinId, setCoinId] = useState<string>('bitcoin');
  const [windowDays, setWindowDays] = useState<number>(365);
  const [sim, setSim] = useState<LongTermSim | null>(null);
  const [loading, setLoading] = useState(false);

  // Populate the coin picker from the signals. They may not be cached yet on a
  // fresh launch (CoinGecko is rate-limited), so poll until they arrive, then stop.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const load = async () => {
      const s: LongTermSignal[] = await window.pumpdeck.getLongTermSignals();
      if (!alive || s.length === 0) return;
      setCoins(s.map((c) => ({ label: c.symbol, value: c.id })));
      if (timer) { clearInterval(timer); timer = null; }
    };
    void load();
    timer = setInterval(() => void load(), 4000);
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, []);

  const run = useCallback((id: string, days: number) => {
    setLoading(true);
    void window.pumpdeck.runLongTermSim(id, days).then((r) => { setSim(r); setLoading(false); });
  }, []);

  useEffect(() => { run(coinId, windowDays); }, [coinId, windowDays, run]);

  const bt = sim?.backtest ?? null;
  const beat = bt ? bt.totalReturnPct >= bt.buyHoldReturnPct : false;

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Simulation · What-if</p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          How would the algo have done?
        </h1>
        <p style={{ margin: '0.6rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: 620, lineHeight: 1.55 }}>
          Replays the trend + buy-the-dip strategy over real past prices and compares it to simply buying and
          holding — pick a coin and a window. Look-ahead free; the 200-day trend is warmed from history before the
          window starts.
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
        {coins.length > 0 ? (
          <PillRow options={coins} selected={coinId} onSelect={setCoinId} />
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
            <Spinner size={12} /> loading coins…
          </span>
        )}
        <PillRow options={WINDOWS.map((w) => ({ label: w.label, value: w.days }))} selected={windowDays} onSelect={setWindowDays} />
        {loading && bt && <Spinner size={14} />}
      </div>

      <div className="glass-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {loading && !bt ? (
          <LoadingState message="Running the backtest…" hint="Fetching daily history if it isn't cached yet — a few seconds." />
        ) : !bt ? (
          <p style={{ color: 'var(--text-dim)', fontSize: '0.85rem' }}>
            Not enough price history yet for {sim?.symbol ?? 'this coin'} — it&apos;ll fill in shortly (free data is rate-limited).
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', fontSize: '0.7rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ width: 14, height: 2, background: 'var(--accent)', display: 'inline-block' }} /> Strategy
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ width: 14, height: 2, background: 'var(--text-dim)', display: 'inline-block' }} /> Buy &amp; hold
                </span>
              </div>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: beat ? 'var(--tier-low)' : 'var(--text-muted)' }}>
                {beat ? 'beat hold' : 'lagged hold'} · {bt.days}d
              </span>
            </div>

            <EquityChart strat={bt.equityCurve} hold={bt.holdCurve} marks={bt.marks} />

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))', gap: '0.9rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
              <Stat label="Strategy" value={pctStr(bt.totalReturnPct)} color={bt.totalReturnPct >= 0 ? 'var(--tier-low)' : 'var(--tier-high)'} />
              <Stat label="Buy & hold" value={pctStr(bt.buyHoldReturnPct)} color={bt.buyHoldReturnPct >= 0 ? 'var(--tier-low)' : 'var(--tier-high)'} />
              <Stat label="Max drawdown" value={`−${bt.maxDrawdownPct.toFixed(0)}%`} />
              <Stat label="Trades" value={String(bt.trades)} />
              <Stat label="Win rate" value={`${bt.winRatePct.toFixed(0)}%`} />
              <Stat label="Invested" value={`${bt.exposurePct.toFixed(0)}%`} />
            </div>
          </>
        )}
      </div>

      <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Paper backtest on free daily data — commissions modeled, no slippage (majors are deep). Past performance is
        not predictive; this measures the rules, not the future.
      </p>
    </div>
  );
}
