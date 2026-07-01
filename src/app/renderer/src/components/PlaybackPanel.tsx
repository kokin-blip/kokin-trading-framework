import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { InfoHint } from './InfoHint';
import type { PlaybackData, CoinMeta } from '../../../ipc-types';

function fmtUsd(n: number): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}
function signed(n: number): string {
  return `${n >= 0 ? '+' : '−'}${fmtUsd(n)}`;
}
function pnlColor(n: number): string {
  return n >= 0 ? 'var(--tier-low)' : 'var(--tier-high)';
}
function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
}

const DCA_CADENCES = [7, 14, 30];

// ── Series line chart with a moving cursor ────────────────────────────────────

const W = 1000;
const H = 240;
const PAD = 10;

interface Line {
  values: number[];
  color: string;
  width: number;
}

function Chart({ lines, cursor, days }: { lines: Line[]; cursor: number; days: number }) {
  const { lo, hi } = useMemo(() => {
    const all = lines.flatMap((l) => l.values);
    return { lo: all.length ? Math.min(...all) : 0, hi: all.length ? Math.max(...all) : 1 };
  }, [lines]);
  const span = hi - lo || 1;
  const x = (i: number) => PAD + (days > 1 ? (i / (days - 1)) * (W - 2 * PAD) : 0);
  const y = (v: number) => PAD + (1 - (v - lo) / span) * (H - 2 * PAD);
  const path = (vals: number[], upTo: number) =>
    vals.slice(0, upTo + 1).map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
      {lines.map((l, li) => (
        <g key={li}>
          {/* faint full path, bright traveled segment */}
          <path d={path(l.values, days - 1)} fill="none" stroke={l.color} strokeWidth={l.width} strokeLinejoin="round" opacity={0.25} />
          <path d={path(l.values, cursor)} fill="none" stroke={l.color} strokeWidth={l.width} strokeLinejoin="round" />
        </g>
      ))}
      <line x1={x(cursor)} x2={x(cursor)} y1={PAD} y2={H - PAD} stroke="var(--accent)" strokeWidth={1.5} />
    </svg>
  );
}

function Metric({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
      <span className="eyebrow" style={{ fontSize: '0.6rem' }}>{label}</span>
      <span style={{ fontSize: '1.05rem', fontWeight: 700, color: color ?? 'var(--text)' }}>{value}</span>
      {note && <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{note}</span>}
    </div>
  );
}

const ctrlBtn = (active: boolean): CSSProperties => ({
  padding: '0.3rem 0.7rem',
  borderRadius: '0.5rem',
  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
  background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
  color: active ? 'var(--accent)' : 'var(--text-muted)',
  cursor: 'pointer',
  fontSize: '0.72rem',
  fontWeight: 700,
  fontFamily: 'inherit',
});

const HOLD_COLOR = 'var(--accent)';
const DCA_COLOR = '#fbbf24';
const SIGNAL_COLOR = '#60a5fa';

export function PlaybackPanel() {
  const [coins, setCoins] = useState<CoinMeta[]>([]);
  const [coinId, setCoinId] = useState<string>(''); // '' = my mix
  const [dca, setDca] = useState(30);
  const [data, setData] = useState<PlaybackData | null>(null);
  const [loading, setLoading] = useState(true);

  const [investStr, setInvestStr] = useState('1000');
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [showDca, setShowDca] = useState(true);
  const [showSignal, setShowSignal] = useState(true);

  useEffect(() => {
    void window.kokintrader.getCoins().then((c) => setCoins(c.tracked));
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setPlaying(false);
    void window.kokintrader.getPlaybackData(coinId || undefined, dca).then((d) => {
      if (!alive) return;
      setData(d);
      setCursor(0);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [coinId, dca]);

  const days = data?.days ?? 0;
  const last = days - 1;

  useEffect(() => {
    if (!playing || days < 2) return;
    const id = setInterval(() => {
      setCursor((c) => {
        if (c >= last) {
          setPlaying(false);
          return c;
        }
        return c + 1;
      });
    }, 500 / speed);
    return () => clearInterval(id);
  }, [playing, speed, days, last]);

  const invest = Math.max(0, Number(investStr) || 0);
  const hasData = data !== null && days >= 2;

  const lines: Line[] = [];
  if (hasData) {
    lines.push({ values: data!.hold.map((v) => v * invest), color: HOLD_COLOR, width: 2.5 });
    if (showDca) lines.push({ values: data!.dca.map((v) => v * invest), color: DCA_COLOR, width: 1.8 });
    if (showSignal) lines.push({ values: data!.signal.map((v) => v * invest), color: SIGNAL_COLOR, width: 1.8 });
  }

  const cIdx = Math.max(0, Math.min(cursor, last));
  const holdVal = hasData ? invest * data!.hold[cIdx]! : 0;
  const dcaVal = hasData ? invest * data!.dca[cIdx]! : 0;
  const dcaIn = hasData ? invest * data!.dcaDeployed[cIdx]! : 0;
  const sigVal = hasData ? invest * data!.signal[cIdx]! : 0;
  const dateAt = hasData ? data!.startMs + cIdx * data!.dayMs : Date.now();

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
    >
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Playback · Simulation
          <InfoHint id="playback" />
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Invest, press play, ride the market.
        </h1>
      </div>

      {/* Controls: what + how much + DCA cadence */}
      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', gap: '1.25rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <span className="eyebrow" style={{ fontSize: '0.6rem' }}>What</span>
          <select value={coinId} onChange={(e) => setCoinId(e.target.value)} style={{ minWidth: 160 }}>
            <option value="">My mix</option>
            {coins.map((c) => (
              <option key={c.id} value={c.id}>{c.symbol} — {c.name}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <span className="eyebrow" style={{ fontSize: '0.6rem' }}>Invest</span>
          <input type="number" value={investStr} onChange={(e) => setInvestStr(e.target.value)} style={{ width: 120, fontWeight: 700 }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <span className="eyebrow" style={{ fontSize: '0.6rem' }}>DCA every<InfoHint id="playbackDca" /></span>
          <div style={{ display: 'flex', gap: 4 }}>
            {DCA_CADENCES.map((d) => (
              <button key={d} onClick={() => setDca(d)} style={ctrlBtn(dca === d)}>{d}d</button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', marginLeft: 'auto' }}>
          <button onClick={() => setShowDca((v) => !v)} style={ctrlBtn(showDca)}>DCA</button>
          <button onClick={() => setShowSignal((v) => !v)} style={ctrlBtn(showSignal)}>Signal<InfoHint id="playbackStrategy" /></button>
        </div>
      </div>

      {loading ? (
        <div className="glass-card" style={{ padding: '1.5rem' }}>
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.85rem' }}>Loading history… (first run fetches closes — a few seconds.)</p>
        </div>
      ) : !hasData ? (
        <div className="glass-card" style={{ padding: '1.5rem' }}>
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.85rem' }}>
            Not enough daily history to play back (need ~200 days past the trend warmup). Try another coin.
          </p>
        </div>
      ) : (
        <div className="glass-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3 className="section-title" style={{ margin: 0 }}>Playback · {data!.label}</h3>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
              {fmtDate(data!.startMs)} → {fmtDate(dateAt)} · day {cIdx + 1}/{days}
            </span>
          </div>

          <Chart lines={lines} cursor={cIdx} days={days} />

          {/* legend */}
          <div style={{ display: 'flex', gap: '1.2rem', fontSize: '0.66rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><span style={{ width: 14, height: 3, background: HOLD_COLOR }} /> Buy &amp; hold</span>
            {showDca && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><span style={{ width: 14, height: 3, background: DCA_COLOR }} /> DCA</span>}
            {showSignal && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}><span style={{ width: 14, height: 3, background: SIGNAL_COLOR }} /> Signal strategy</span>}
          </div>

          {/* metrics at the cursor */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.85rem' }}>
            <Metric label="Buy & hold" value={fmtUsd(holdVal)} note={`${signed(holdVal - invest)} · ${invest > 0 ? (((holdVal - invest) / invest) * 100).toFixed(1) : '0'}%`} color={pnlColor(holdVal - invest)} />
            {showDca && <Metric label="DCA" value={fmtUsd(dcaVal)} note={`${fmtUsd(dcaIn)} in so far`} color={pnlColor(dcaVal - dcaIn)} />}
            {showSignal && <Metric label="Signal" value={fmtUsd(sigVal)} note={signed(sigVal - invest)} color={pnlColor(sigVal - invest)} />}
          </div>

          {/* transport */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button onClick={() => { if (cIdx >= last) setCursor(0); setPlaying((p) => !p); }} style={ctrlBtn(playing)}>
              {playing ? '❚❚ Pause' : cIdx >= last ? '↻ Replay' : '▶ Play'}
            </button>
            <button onClick={() => { setCursor(0); setPlaying(false); }} style={ctrlBtn(false)}>Reset</button>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 4, 8].map((s) => (
                <button key={s} onClick={() => setSpeed(s)} style={ctrlBtn(speed === s)}>{s}×</button>
              ))}
            </div>
            <input
              type="range" min={0} max={last} value={cIdx}
              onChange={(e) => { setCursor(Number(e.target.value)); setPlaying(false); }}
              style={{ flex: 1, minWidth: 160 }}
            />
          </div>

          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Simulated over the last ~{days} tradeable days, based on {data!.label}. DCA drips your money in every {data!.dcaEveryDays} days; Signal is the tunable strategy from the Paper tab. Past results don’t predict the future.
          </p>
        </div>
      )}
    </motion.div>
  );
}
