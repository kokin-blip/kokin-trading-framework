import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import type {
  AlertsView,
  AutoTradeState,
  PaperActivityView,
  PaperWalletView,
  PaperMonitorView,
  AssetRef,
  PaperBacktest,
  PaperAutoAllocateResult,
  PaperBudgetSeedResult,
  PaperBudgetSeedSource,
} from '../../../ipc-types';
import { actionNotice, reasonLabel, type AlgorithmAction } from '../../../../core/execution';
import { InfoHint } from './InfoHint';
import { PaperAutoCard } from './PaperAutoCard';
import { RealityCheckCard } from './RealityCheckCard';
import { StrategyBacktestCard } from './StrategyBacktestCard';
import { EvidenceTrackerCard } from './EvidenceTrackerCard';
import { MetaLabelCard } from './MetaLabelCard';

function fmtUsd(n: number | null, dp = 2): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(6);
  return `${n < 0 ? '−' : ''}$${s}`;
}
function fmtQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
}
function fmtPct(n: number): string {
  return `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`;
}
function signedUsd(n: number | null): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

/**
 * Profit attribution — splits the paper wallet's total P&L into what buy-and-hold
 * of the starting bag would have made (natural market movement) vs what the
 * algorithm's trades added or subtracted on top (alpha). market + algo = total.
 */
function ProfitAttribution({ monitor }: { monitor: PaperMonitorView | null }) {
  if (
    !monitor ||
    monitor.totalPnlUsd === null ||
    monitor.marketPnlUsd === null ||
    monitor.algoPnlUsd === null
  ) {
    return null;
  }
  const { totalPnlUsd, marketPnlUsd, algoPnlUsd } = monitor;
  const denom = Math.abs(marketPnlUsd) + Math.abs(algoPnlUsd);
  const marketShare = denom > 0 ? (Math.abs(marketPnlUsd) / denom) * 100 : 50;
  const algoShare = 100 - marketShare;
  const algoPos = algoPnlUsd >= 0;
  return (
    <div className="glass-card" style={{ padding: '0.9rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span className="eyebrow" style={{ margin: 0 }}>Where the profit came from<InfoHint id="profitAttribution" /></span>
        <strong style={{ fontSize: '0.9rem', color: totalPnlUsd >= 0 ? 'var(--tier-low)' : 'var(--tier-high)' }}>
          {signedUsd(totalPnlUsd)} total
        </strong>
      </div>
      {/* split bar */}
      <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)' }}>
        <span style={{ width: `${marketShare}%`, background: '#38bdf8' }} title="Natural market movement" />
        <span style={{ width: `${algoShare}%`, background: algoPos ? '#a78bfa' : 'var(--tier-high)' }} title="Algorithm alpha" />
      </div>
      <div style={{ display: 'flex', gap: '1.2rem', flexWrap: 'wrap', fontSize: '0.74rem' }}>
        <span style={{ color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#38bdf8', marginRight: 5 }} />
          Market (buy &amp; hold): <strong style={{ color: 'var(--text)' }}>{signedUsd(marketPnlUsd)}</strong>
        </span>
        <span style={{ color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: algoPos ? '#a78bfa' : 'var(--tier-high)', marginRight: 5 }} />
          Algorithm ({algoPos ? 'alpha' : 'drag'}): <strong style={{ color: algoPos ? 'var(--tier-low)' : 'var(--tier-high)' }}>{signedUsd(algoPnlUsd)}</strong>
        </span>
      </div>
      <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-dim)' }}>
        {algoPos
          ? 'The algorithm is adding value on top of just holding — paper only.'
          : 'The algorithm is trailing a plain buy-and-hold of the starting bag — paper only.'}
      </p>
    </div>
  );
}

function fmtTime(ms: number | null): string {
  if (ms === null) return '—';
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function fmtDuration(ms: number | null): string {
  if (ms === null || ms < 0) return '—';
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours < 24) return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}
function paperEventLabel(kind: PaperActivityView['events'][number]['kind']): string {
  if (kind === 'paper_run') return 'RUN';
  if (kind === 'paper_guardrail') return 'GUARD';
  if (kind === 'paper_profit') return 'P/L';
  return 'PAPER';
}
function dayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function monthLabel(d: Date): string {
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}
function actionColor(action: AlgorithmAction): string {
  if (action === 'BUY') return 'var(--tier-low)';
  if (action === 'SELL') return 'var(--tier-high)';
  return 'var(--tier-medium)';
}
function actionFromSide(side: 'buy' | 'sell'): AlgorithmAction {
  return side === 'buy' ? 'BUY' : 'SELL';
}
function actionSummary(action: AlgorithmAction, reasonCode?: string | null): string {
  return `${action} — ${reasonLabel(reasonCode)}`;
}

/** Search the Coinbase universe, pick a coin, enter a quantity → add to the sim wallet. */
function AddCoin({ onAdded }: { onAdded: (v: PaperWalletView) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AssetRef[]>([]);
  const [picked, setPicked] = useState<AssetRef | null>(null);
  const [quantity, setQuantity] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1 || picked) {
      setResults([]);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(() => {
      void window.kokincrypto.searchCatalog(q).then((r) => {
        if (id === seq.current) setResults(r);
      });
    }, 300);
    return () => {
      clearTimeout(t);
    };
  }, [query, picked]);

  async function submit() {
    if (!picked || !(Number(quantity) > 0)) return;
    const v = await window.kokincrypto.setPaperPosition({ asset: picked, quantity: Number(quantity) });
    onAdded(v);
    setQuery('');
    setPicked(null);
    setQuantity('');
    setResults([]);
  }

  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <span className="eyebrow">Add a pretend coin</span>
      {picked ? (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.6rem', padding: '0.3rem 0.6rem' }}>
            <strong>{picked.symbol}</strong>
            <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>{picked.name}</span>
            <button aria-label="Clear selected coin" title="Clear selection" onClick={() => setPicked(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '0.9rem' }}>
              ×
            </button>
          </span>
          <input type="number" placeholder="Quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} style={{ width: 130 }} />
          <button className="btn-primary" disabled={!(Number(quantity) > 0)} onClick={() => void submit()}>
            Add
          </button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input type="text" placeholder="Search a coin (BTC, ETH, SOL…)" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: '100%' }} />
          {results.length > 0 && (
            <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 20, maxHeight: 260, overflowY: 'auto', background: 'var(--surface-2)', border: '1px solid var(--border-bright)', borderRadius: '0.6rem', boxShadow: '0 12px 32px -8px rgba(0,0,0,0.55)' }}>
              {results.map((r) => (
                <button key={r.id} onClick={() => { setPicked(r); setQuery(''); setResults([]); }} style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', width: '100%', textAlign: 'left', padding: '0.5rem 0.7rem', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
                  <strong style={{ fontSize: '0.82rem' }}>{r.symbol}</strong>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.74rem' }}>{r.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BudgetSeeder({
  onSeed,
}: {
  onSeed: (result: PaperBudgetSeedResult) => void | Promise<void>;
}) {
  const [budget, setBudget] = useState('1000');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const effectiveSource: PaperBudgetSeedSource = 'tracked';

  async function submit() {
    const budgetUsd = Number(budget);
    if (!Number.isFinite(budgetUsd) || budgetUsd <= 0 || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await window.kokincrypto.seedPaperWalletEvenBudget({ budgetUsd, source: effectiveSource });
      await onSeed(result);
      if (result.usedSymbols.length === 0) {
        setMessage('No live prices were available for that coin set, so the paper wallet was left unchanged.');
      } else {
        const skipped = result.skippedSymbols.length > 0
          ? ` Skipped ${result.skippedSymbols.slice(0, 5).join(', ')}${result.skippedSymbols.length > 5 ? '…' : ''}.`
          : '';
        setMessage(`Spread ${fmtUsd(result.budgetUsd, 0)} across ${result.usedSymbols.length} coin${result.usedSymbols.length === 1 ? '' : 's'} at ${fmtUsd(result.perCoinUsd, 0)} each.${skipped}`);
      }
    } finally {
      setBusy(false);
    }
  }

  const chip: CSSProperties = { padding: '0.3rem 0.6rem', borderRadius: '0.5rem', border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.74rem' };
  const chipOn: CSSProperties = { ...chip, border: '1px solid var(--accent)', color: 'var(--accent)' };

  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 240, flex: '1 1 360px' }}>
          <span className="eyebrow">Budget spread<InfoHint id="paperBudgetSeed" /></span>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            Pick a pretend dollar budget and let the algorithm split it evenly across your coins. This overwrites the paper wallet only; real holdings stay untouched.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button style={chipOn} disabled={busy}>
            Tracked coins
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="number"
          min="1"
          step="50"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
          aria-label="Paper budget in dollars"
          style={{ width: 150 }}
        />
        <button className="btn-primary" disabled={busy || !(Number(budget) > 0)} onClick={() => void submit()}>
          {busy ? 'Spreading…' : 'Spread budget'}
        </button>
        <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>
          Uses the tracked coin list
        </span>
      </div>
      {message && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.74rem', lineHeight: 1.45 }}>
          {message}
        </p>
      )}
    </div>
  );
}

function AutoAllocator({
  onAllocate,
}: {
  onAllocate: (result: PaperAutoAllocateResult) => void | Promise<void>;
}) {
  const [amount, setAmount] = useState('250');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit() {
    const amountUsd = Number(amount);
    if (!Number.isFinite(amountUsd) || amountUsd <= 0 || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await window.kokincrypto.autoAllocatePaperWallet({ amountUsd });
      await onAllocate(result);
      if (result.usedSymbols.length === 0 || result.investedUsd <= 0) {
        setMessage('No priced target coins were available, so the paper wallet was left unchanged.');
      } else {
        const skipped = result.skippedSymbols.length > 0
          ? ` Skipped ${result.skippedSymbols.slice(0, 5).join(', ')}${result.skippedSymbols.length > 5 ? '…' : ''}.`
          : '';
        setMessage(
          `Added ${fmtUsd(result.investedUsd, 0)} across ${result.usedSymbols.length} coin${result.usedSymbols.length === 1 ? '' : 's'} from ${result.source === 'targets' ? 'saved targets' : 'tracked coins'}.${result.activeRunAdjusted ? ' Active run baseline adjusted.' : ''}${skipped}`,
        );
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Auto allocation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 240, flex: '1 1 360px' }}>
          <span className="eyebrow">Auto allocator</span>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            Add a new paper-only amount using saved allocation targets. If no targets are saved, it falls back to tracked coins. This does not change Bot budget.
          </p>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="number"
          min="1"
          step="25"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
          aria-label="Paper auto allocation amount in dollars"
          style={{ width: 150 }}
        />
        <button className="btn-primary" disabled={busy || !(Number(amount) > 0)} onClick={() => void submit()}>
          {busy ? 'Allocating…' : 'Auto allocate'}
        </button>
        <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>
          Adds to the current paper wallet
        </span>
      </div>
      {message && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.74rem', lineHeight: 1.45 }}>
          {message}
        </p>
      )}
    </div>
  );
}

/** Two-line chart: the rebalanced ("algo") track vs buy-and-hold over the window. */
function BacktestChart({ bt }: { bt: PaperBacktest }) {
  const W = 600;
  const H = 170;
  const pad = 6;
  const vals = bt.series.flatMap((p) => [p.algoValueUsd, p.holdValueUsd]);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const n = bt.series.length;
  const path = (key: 'algoValueUsd' | 'holdValueUsd') =>
    bt.series
      .map((p, i) => {
        const x = pad + (i / (n - 1)) * (W - 2 * pad);
        const y = H - pad - ((p[key] - min) / span) * (H - 2 * pad);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: 170 }}>
      <polyline points={path('holdValueUsd')} fill="none" stroke="var(--text-dim)" strokeWidth="1.5" strokeDasharray="4 3" strokeLinejoin="round" />
      <polyline points={path('algoValueUsd')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function PaperEquityChart({ points }: { points: PaperActivityView['equity'] }) {
  const series = [...points]
    .filter((p) => p.totalUsd > 0)
    .reverse();
  if (series.length === 0) return null;

  const W = 640;
  const H = 180;
  const padX = 10;
  const padY = 14;
  const vals = series.flatMap((p) => [
    p.totalUsd,
    ...(p.holdValueUsd !== null && p.holdValueUsd > 0 ? [p.holdValueUsd] : []),
  ]);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || Math.max(max, 1);
  const xy = (value: number, i: number) => {
    const x = series.length === 1
      ? W / 2
      : padX + (i / (series.length - 1)) * (W - padX * 2);
    const y = H - padY - ((value - min) / span) * (H - padY * 2);
    return { x, y };
  };
  const path = (key: 'totalUsd' | 'holdValueUsd') =>
    series
      .flatMap((p, i) => {
        const v = p[key];
        if (v === null || v <= 0) return [];
        const pt = xy(v, i);
        return [`${pt.x.toFixed(1)},${pt.y.toFixed(1)}`];
      })
      .join(' ');
  const latest = series[series.length - 1]!;
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
        <strong style={{ fontSize: '0.8rem' }}>Equity curve</strong>
        <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
          Latest {fmtUsd(latest.totalUsd, 0)}
          {latest.holdValueUsd !== null ? ` · hold ${fmtUsd(latest.holdValueUsd, 0)}` : ''}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: 180 }}>
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={t} x1={padX} x2={W - padX} y1={padY + t * (H - padY * 2)} y2={padY + t * (H - padY * 2)} stroke="var(--border)" strokeWidth="1" />
        ))}
        {path('holdValueUsd') && (
          <polyline points={path('holdValueUsd')} fill="none" stroke="var(--text-dim)" strokeWidth="1.5" strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />
        )}
        <polyline points={path('totalUsd')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {series.length === 1 && (
          <circle cx={W / 2} cy={xy(series[0]!.totalUsd, 0).y} r="3" fill="var(--accent)" />
        )}
      </svg>
      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.68rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
        <span><span style={{ color: 'var(--accent)' }}>━</span> paper algorithm</span>
        <span><span style={{ color: 'var(--text-dim)' }}>┄</span> hold baseline</span>
        <span>{series.length} snapshot{series.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}

function PaperWinCalendar({ activity }: { activity: PaperActivityView | null }) {
  const [monthCursor, setMonthCursor] = useState(() => new Date());
  if (!activity || (activity.equity.length === 0 && activity.trades.length === 0)) return null;

  const monthStart = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), 1);
  const monthEnd = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 0);
  const latestByDay = new Map<string, PaperActivityView['equity'][number]>();
  for (const p of [...activity.equity].sort((a, b) => a.at - b.at)) latestByDay.set(dayKey(p.at), p);

  const pnlByDay = new Map<string, number | null>();
  let prevTotal: number | null = null;
  for (const key of [...latestByDay.keys()].sort()) {
    const p = latestByDay.get(key)!;
    if (prevTotal !== null) pnlByDay.set(key, p.totalUsd - prevTotal);
    else pnlByDay.set(key, p.baselineUsd !== null ? p.totalUsd - p.baselineUsd : null);
    prevTotal = p.totalUsd;
  }

  const tradesByDay = new Map<string, number>();
  for (const t of activity.trades) {
    const key = dayKey(t.at);
    tradesByDay.set(key, (tradesByDay.get(key) ?? 0) + 1);
  }

  const cells: Array<{ key: string; day: number | null; pnl: number | null; trades: number }> = [];
  for (let i = 0; i < monthStart.getDay(); i++) cells.push({ key: `blank-${i}`, day: null, pnl: null, trades: 0 });
  for (let day = 1; day <= monthEnd.getDate(); day++) {
    const d = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), day);
    const key = dayKey(d.getTime());
    cells.push({ key, day, pnl: pnlByDay.get(key) ?? null, trades: tradesByDay.get(key) ?? 0 });
  }
  while (cells.length % 7 !== 0) cells.push({ key: `blank-end-${cells.length}`, day: null, pnl: null, trades: 0 });

  const monthKeys = cells.filter((c) => c.day !== null).map((c) => c.key);
  const monthPnls = monthKeys.flatMap((key) => {
    const pnl = pnlByDay.get(key);
    return typeof pnl === 'number' ? [pnl] : [];
  });
  const wins = monthPnls.filter((v) => v > 0).length;
  const losses = monthPnls.filter((v) => v < 0).length;
  const net = monthPnls.reduce((sum, v) => sum + v, 0);
  const monthTrades = monthKeys.reduce((sum, key) => sum + (tradesByDay.get(key) ?? 0), 0);

  function moveMonth(delta: number) {
    setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() + delta, 1));
  }

  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <strong style={{ display: 'block', fontSize: '0.8rem' }}>Daily paper P/L</strong>
          <span style={{ display: 'block', marginTop: '0.18rem', color: 'var(--text-dim)', fontSize: '0.68rem' }}>
            {monthTrades} simulated fill{monthTrades === 1 ? '' : 's'} · {wins} up day{wins === 1 ? '' : 's'} · {losses} down day{losses === 1 ? '' : 's'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '0.76rem', color: net >= 0 ? 'var(--tier-low)' : 'var(--tier-high)' }}>{fmtUsd(net, 0)}</strong>
          <button className="btn-ghost" style={{ padding: '0.22rem 0.5rem', fontSize: '0.68rem' }} onClick={() => moveMonth(-1)} aria-label="Previous month">
            ‹
          </button>
          <span style={{ minWidth: 118, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.72rem' }}>{monthLabel(monthStart)}</span>
          <button className="btn-ghost" style={{ padding: '0.22rem 0.5rem', fontSize: '0.68rem' }} onClick={() => moveMonth(1)} aria-label="Next month">
            ›
          </button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '0.35rem' }}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <div key={`${d}-${i}`} style={{ color: 'var(--text-dim)', fontSize: '0.65rem', textAlign: 'center', paddingBottom: '0.1rem' }}>{d}</div>
        ))}
        {cells.map((c) => {
          const active = c.day !== null && (c.pnl !== null || c.trades > 0);
          const positive = (c.pnl ?? 0) > 0;
          const negative = (c.pnl ?? 0) < 0;
          const border = active
            ? positive ? 'rgba(95, 214, 126, 0.42)' : negative ? 'rgba(255, 107, 107, 0.36)' : 'var(--border-bright)'
            : 'var(--border)';
          const bg = active
            ? positive ? 'rgba(95, 214, 126, 0.08)' : negative ? 'rgba(255, 107, 107, 0.07)' : 'var(--surface-2)'
            : 'var(--surface-2)';
          return (
            <div
              key={c.key}
              style={{
                minHeight: 76,
                border: `1px solid ${border}`,
                borderRadius: '0.45rem',
                background: c.day === null ? 'transparent' : bg,
                padding: '0.45rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                opacity: c.day === null ? 0 : 1,
              }}
            >
              <span style={{ color: 'var(--text-dim)', fontSize: '0.68rem' }}>{c.day}</span>
              {active ? (
                <span>
                  <strong style={{ display: 'block', color: positive ? 'var(--tier-low)' : negative ? 'var(--tier-high)' : 'var(--text-muted)', fontSize: '0.82rem' }}>
                    {c.pnl !== null ? fmtUsd(c.pnl, 0) : '—'}
                  </strong>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.64rem' }}>
                    {c.trades} fill{c.trades === 1 ? '' : 's'}
                  </span>
                </span>
              ) : (
                <span style={{ color: 'var(--text-dim)', fontSize: '0.64rem' }}>—</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const DAY_OPTS = [30, 90, 180, 365];
const CADENCE_OPTS: { label: string; days: number }[] = [
  { label: 'Daily', days: 1 },
  { label: 'Weekly', days: 7 },
  { label: 'Monthly', days: 30 },
];

export function PaperWalletPanel() {
  const [wallet, setWallet] = useState<PaperWalletView | null>(null);
  const [monitor, setMonitor] = useState<PaperMonitorView | null>(null);
  const [activity, setActivity] = useState<PaperActivityView | null>(null);
  const [alerts, setAlerts] = useState<AlertsView | null>(null);
  const [autoTrade, setAutoTrade] = useState<AutoTradeState | null>(null);
  const [days, setDays] = useState(90);
  const [cadence, setCadence] = useState(7);
  const [useTargets, setUseTargets] = useState(false);
  const [bt, setBt] = useState<PaperBacktest | null>(null);
  const [running, setRunning] = useState(false);
  const [ranEmpty, setRanEmpty] = useState(false);

  const load = useCallback(() => {
    void window.kokincrypto.getPaperWallet().then(setWallet);
    void window.kokincrypto.getPaperMonitor().then(setMonitor);
    void window.kokincrypto.getPaperActivity().then(setActivity);
    void window.kokincrypto.getAlerts().then(setAlerts);
    void window.kokincrypto.getAutoTrade().then(setAutoTrade);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000); // refresh live values
    return () => clearInterval(t);
  }, [load]);

  async function remove(assetId: string, symbol: string) {
    // setPaperPosition with quantity 0 removes it; we need the AssetRef shape.
    const pos = wallet?.positions.find((p) => p.asset.id === assetId);
    if (!pos) return;
    const v = await window.kokincrypto.setPaperPosition({ asset: pos.asset, quantity: 0 });
    setWallet(v);
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setActivity(await window.kokincrypto.getPaperActivity());
    setBt(null);
    void symbol;
  }

  async function clearAll() {
    setWallet(await window.kokincrypto.clearPaperWallet());
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setActivity(await window.kokincrypto.getPaperActivity());
    setBt(null);
  }

  async function seedFromBudget(result: PaperBudgetSeedResult) {
    setWallet(result.wallet);
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setActivity(await window.kokincrypto.getPaperActivity());
    setBt(null);
  }

  async function autoAllocated(result: PaperAutoAllocateResult) {
    setWallet(result.wallet);
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setActivity(await window.kokincrypto.getPaperActivity());
    setBt(null);
  }

  async function clearActivity() {
    setActivity(await window.kokincrypto.clearPaperActivity());
  }

  async function startRun() {
    setActivity(await window.kokincrypto.startPaperRun());
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setWallet(await window.kokincrypto.getPaperWallet());
  }

  async function endRun() {
    setActivity(await window.kokincrypto.endPaperRun());
    setMonitor(await window.kokincrypto.getPaperMonitor());
    setWallet(await window.kokincrypto.getPaperWallet());
  }

  async function setAlertPatch(patch: Partial<NonNullable<AlertsView['config']>>) {
    setAlerts(await window.kokincrypto.setAlertRules(patch));
  }

  async function run() {
    setRunning(true);
    setRanEmpty(false);
    setBt(null);
    try {
      const r = await window.kokincrypto.runPaperBacktest({ days, rebalanceEveryDays: cadence, useAllocationTargets: useTargets });
      setBt(r);
      setRanEmpty(r === null);
    } finally {
      setRunning(false);
    }
  }

  const hasPositions = (wallet?.positions.length ?? 0) > 0;
  const canStartRun = hasPositions;
  const runSourceLabel = hasPositions ? 'paper wallet' : 'empty paper wallet';
  const runActive = monitor?.enabled ?? false;
  const runStartedAt = monitor?.baselineAt ?? null;
  const runMs = runStartedAt !== null
    ? (runActive ? Date.now() : (activity?.summary.lastEventAt ?? Date.now())) - runStartedAt
    : null;
  const algoVsHold = activity?.summary.algoVsHoldPct ?? monitor?.algoVsHoldPct ?? null;
  const verdict = algoVsHold === null ? 'Waiting for hold baseline' : Math.abs(algoVsHold) < 0.05 ? 'Matched hold' : algoVsHold > 0 ? 'Beating hold' : 'Behind hold';
  const chip: CSSProperties = { padding: '0.3rem 0.6rem', borderRadius: '0.5rem', border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.74rem' };
  const chipOn: CSSProperties = { ...chip, border: '1px solid var(--accent)', color: 'var(--accent)' };

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Paper · Simulation<InfoHint id="paperWallet" /></p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          A pretend wallet, run against the real market.
        </h1>
        <p style={{ margin: '0.6rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: 640, lineHeight: 1.55 }}>
          Stock a make-believe bag of coins, then backtest how it would have fared if the rebalancing
          algorithm had run it against real price history — versus just buying and holding. No real
          funds, no real orders; this never touches your actual portfolio.
        </p>
      </div>

      <AddCoin onAdded={(v) => { setWallet(v); void window.kokincrypto.getPaperMonitor().then(setMonitor); void window.kokincrypto.getPaperActivity().then(setActivity); setBt(null); }} />

      <BudgetSeeder onSeed={seedFromBudget} />

      <AutoAllocator onAllocate={autoAllocated} />

      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Trading activity</span>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {autoTrade?.mode === 'paper' && !autoTrade.killed
                ? 'Paper mode is armed. The hourly paper loop can apply simulated fills to this wallet; no real Coinbase orders.'
                : autoTrade?.killed
                  ? 'Halted. Paper notices are paused until the kill switch is off.'
                  : 'Tracking only. Paper notices appear here once Auto · Paper is armed.'}
            </p>
          </div>
          {(activity?.events.length || activity?.trades.length || activity?.equity.length) ? (
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <button className="btn-ghost" style={{ padding: '0.25rem 0.6rem', fontSize: '0.7rem' }} onClick={() => void clearActivity()}>
                Clear paper history
              </button>
            </div>
          ) : null}
        </div>

        <div style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', padding: '0.75rem 0', display: 'flex', justifyContent: 'space-between', gap: '0.8rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 220, flex: '1 1 320px' }}>
            <strong style={{ display: 'block', fontSize: '0.92rem' }}>
              {runActive ? 'Paper run active' : runStartedAt !== null ? 'Paper run ended' : 'No paper run'}
            </strong>
            <span style={{ display: 'block', marginTop: '0.18rem', color: 'var(--text-dim)', fontSize: '0.72rem', lineHeight: 1.45 }}>
              {runStartedAt !== null ? `${fmtDuration(runMs)} · started ${fmtTime(runStartedAt)}` : 'Start a run to compare paper fills against the hold baseline.'}
              {autoTrade?.killed ? ' · kill switch on' : autoTrade?.mode === 'paper' ? ' · Auto Paper ready' : ' · Auto is tracking only'}
              {` · source: ${runSourceLabel}`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="btn-primary" disabled={!canStartRun} onClick={() => void startRun()}>
              Start new paper run
            </button>
            <button className="btn-ghost" disabled={!runActive} onClick={() => void endRun()}>
              End run
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
          <Stat label="Paper value" value={fmtUsd(activity?.summary.currentValueUsd ?? monitor?.currentValueUsd ?? 0, 0)} sub={activity?.summary.returnPct !== null && activity?.summary.returnPct !== undefined ? fmtPct(activity.summary.returnPct) : 'No baseline'} pos={(activity?.summary.returnPct ?? 0) >= 0} />
          <Stat label="Hold value" value={fmtUsd(activity?.summary.holdValueUsd ?? monitor?.holdValueUsd ?? null, 0)} sub={activity?.summary.holdReturnPct !== null && activity?.summary.holdReturnPct !== undefined ? fmtPct(activity.summary.holdReturnPct) : 'Copied baseline'} pos={(activity?.summary.holdReturnPct ?? 0) >= 0} />
          <Stat label="Algo vs hold" value={algoVsHold !== null ? fmtPct(algoVsHold) : '—'} sub={verdict} pos={(algoVsHold ?? 0) >= 0} accent={(algoVsHold ?? 0) > 0} />
          <Stat label="Paper max drawdown" value={activity?.summary.maxDrawdownPct !== null && activity?.summary.maxDrawdownPct !== undefined ? fmtPct(activity.summary.maxDrawdownPct) : '—'} sub={`${activity?.equity.length ?? 0} snapshots`} pos={(activity?.summary.maxDrawdownPct ?? 0) >= 0} />
          <Stat label="Paper fills" value={`${activity?.summary.tradeCount ?? 0}`} sub="simulated only" pos />
          <Stat label="Est. costs" value={fmtUsd(activity?.summary.estimatedCostUsd ?? 0)} sub="fees + spread model" pos />
        </div>

        <ProfitAttribution monitor={monitor} />

        <PaperEquityChart points={activity?.equity ?? []} />
        <PaperWinCalendar activity={activity} />

        {alerts?.config && (
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button style={alerts.config.paperEnabled ? chipOn : chip} onClick={() => void setAlertPatch({ paperEnabled: !alerts.config.paperEnabled })}>
              Trading notices {alerts.config.paperEnabled ? 'on' : 'off'}
            </button>
            <button style={alerts.config.paperTradeEnabled ? chipOn : chip} onClick={() => void setAlertPatch({ paperTradeEnabled: !alerts.config.paperTradeEnabled })}>
              Sim trades {alerts.config.paperTradeEnabled ? 'on' : 'off'}
            </button>
            <button style={alerts.config.paperProfitEnabled ? chipOn : chip} onClick={() => void setAlertPatch({ paperProfitEnabled: !alerts.config.paperProfitEnabled })}>
              Profit {alerts.config.paperProfitStepPct}% {alerts.config.paperProfitEnabled ? 'on' : 'off'}
            </button>
            <button style={alerts.config.soundEnabled ? chipOn : chip} onClick={() => void setAlertPatch({ soundEnabled: !alerts.config.soundEnabled })}>
              Sound {alerts.config.soundEnabled ? 'on' : 'off'}
            </button>
            {[2.5, 5, 10].map((step) => (
              <button key={step} style={alerts.config.paperProfitStepPct === step ? chipOn : chip} onClick={() => void setAlertPatch({ paperProfitStepPct: step })}>
                {step}% step
              </button>
            ))}
          </div>
        )}

        {(activity?.events.length ?? 0) === 0 && (activity?.trades.length ?? 0) === 0 ? (
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.8rem' }}>
            No paper activity yet. Fund the isolated Paper wallet, then start a paper run to begin the simulated record.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {(activity?.events.length ?? 0) > 0 && (
              <strong style={{ color: 'var(--text-dim)', fontSize: '0.68rem', fontWeight: 700, marginTop: '0.1rem' }}>Events</strong>
            )}
            {activity!.events.slice(0, 6).map((e) => (
              <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '4.5rem 1fr auto', gap: '0.65rem', alignItems: 'start', padding: '0.45rem 0', borderTop: '1px solid var(--border)' }}>
                <strong style={{ fontSize: '0.66rem', color: e.action ? actionColor(e.action) : e.kind === 'paper_guardrail' ? 'var(--tier-high)' : 'var(--tier-medium)' }}>{e.action ?? paperEventLabel(e.kind)}</strong>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '0.78rem' }}>{e.title}</strong>
                  {e.action && (
                    <span style={{ display: 'block', color: actionColor(e.action), fontSize: '0.7rem', lineHeight: 1.35, fontWeight: 700 }}>
                      {actionSummary(e.action, e.reasonCode)}
                    </span>
                  )}
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem', lineHeight: 1.4 }}>{e.body}</span>
                  {e.explanation && (
                    <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.68rem', lineHeight: 1.35, marginTop: '0.14rem' }}>
                      {e.explanation}
                    </span>
                  )}
                  {(e.symbol || e.strategy || e.riskCheckResult) && (
                    <span style={{ display: 'block', color: 'var(--text-dim)', fontSize: '0.66rem', marginTop: '0.14rem' }}>
                      {[e.symbol ? `asset ${e.symbol}` : null, e.strategy ? `${e.strategy} strategy` : null, e.riskCheckResult].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  {e.notice && (
                    <span style={{ display: 'block', color: 'var(--text-dim)', fontSize: '0.65rem', lineHeight: 1.35, marginTop: '0.22rem' }}>
                      {e.notice}
                    </span>
                  )}
                </span>
                <span style={{ color: 'var(--text-dim)', fontSize: '0.66rem', textAlign: 'right' }}>{fmtTime(e.at)}</span>
              </div>
            ))}
            {(activity?.trades.length ?? 0) > 0 && (
              <strong style={{ color: 'var(--text-dim)', fontSize: '0.68rem', fontWeight: 700, marginTop: '0.25rem' }}>Simulated fills</strong>
            )}
            {activity!.trades.slice(0, 5).map((t) => (
              <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '4.5rem 1fr auto', gap: '0.65rem', alignItems: 'start', padding: '0.45rem 0', borderTop: '1px solid var(--border)' }}>
                <strong style={{ fontSize: '0.66rem', color: actionColor(t.action ?? actionFromSide(t.side)) }}>PAPER {t.action ?? t.side.toUpperCase()}</strong>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '0.78rem' }}>{t.symbol} · {fmtUsd(t.amountUsd, 0)}</strong>
                  <span style={{ display: 'block', color: actionColor(t.action ?? actionFromSide(t.side)), fontSize: '0.7rem', lineHeight: 1.35, fontWeight: 700 }}>
                    {actionSummary(t.action ?? actionFromSide(t.side), t.reasonCode)}
                  </span>
                  <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.7rem', lineHeight: 1.35 }}>
                    {t.explanation || t.reason || 'Rebalance intent'}
                  </span>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.68rem' }}>
                    {t.strategy} strategy · {t.riskCheckResult ?? 'risk result unavailable'} · est. cost {fmtUsd(t.estimatedCostUsd, 2)} · no real order placed
                  </span>
                  <span style={{ display: 'block', color: 'var(--text-dim)', fontSize: '0.65rem', lineHeight: 1.35, marginTop: '0.22rem' }}>
                    {t.notice || actionNotice(t.action ?? actionFromSide(t.side))}
                  </span>
                </span>
                <span style={{ color: 'var(--text-dim)', fontSize: '0.66rem', textAlign: 'right' }}>{fmtTime(t.at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Holdings */}
      <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
          <span className="eyebrow">Pretend wallet</span>
          {hasPositions && (
            <button className="btn-ghost" style={{ padding: '0.25rem 0.6rem', fontSize: '0.7rem' }} onClick={() => void clearAll()}>
              Clear all
            </button>
          )}
        </div>
        {!hasPositions ? (
          <p style={{ color: 'var(--text-dim)', fontSize: '0.82rem', margin: 0 }}>
            Empty. Add a coin above to start the simulation.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {wallet!.positions.map((p) => (
              <div key={p.asset.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto auto', gap: '0.75rem', alignItems: 'center', padding: '0.4rem 0', borderBottom: '1px solid var(--border)' }}>
                <span style={{ display: 'flex', gap: '0.4rem', alignItems: 'baseline', minWidth: 0 }}>
                  <strong style={{ fontSize: '0.85rem' }}>{p.asset.symbol}</strong>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.asset.name}</span>
                </span>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{fmtQty(p.quantity)}</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>{fmtUsd(p.priceUsd)}</span>
                <strong style={{ fontSize: '0.82rem' }}>{fmtUsd(p.valueUsd)}</strong>
                <button aria-label={`Remove ${p.asset.symbol}`} title="Remove" onClick={() => void remove(p.asset.id, p.asset.symbol)} style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '0.95rem' }}>
                  ×
                </button>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.5rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                {wallet!.unpriced > 0 ? `${wallet!.unpriced} unpriced` : 'Total value'}
              </span>
              <strong style={{ fontSize: '1.1rem' }}>{fmtUsd(wallet!.totalUsd)}</strong>
            </div>
          </div>
        )}
      </div>

      {/* Backtest */}
      {hasPositions && (
        <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <span className="eyebrow">Backtest</span>
            <InfoHint id="paperBacktest" />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Window</span>
              {DAY_OPTS.map((d) => (
                <button key={d} style={d === days ? chipOn : chip} onClick={() => setDays(d)}>{d}d</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Rebalance<InfoHint id="paperRebalanceCadence" /></span>
              {CADENCE_OPTS.map((c) => (
                <button key={c.days} style={c.days === cadence ? chipOn : chip} onClick={() => setCadence(c.days)}>{c.label}</button>
              ))}
            </div>
            <button style={useTargets ? chipOn : chip} onClick={() => setUseTargets((v) => !v)} title="Use your saved Allocation targets as the mix instead of the wallet's starting weights">
              {useTargets ? '✓ ' : ''}Use Allocation targets
            </button>
            <button className="btn-primary" disabled={running} onClick={() => void run()}>
              {running ? 'Running…' : 'Run backtest'}
            </button>
          </div>

          {ranEmpty && (
            <p style={{ color: 'var(--text-dim)', fontSize: '0.8rem', margin: 0 }}>
              Not enough overlapping price history for these coins yet. Try a shorter window, or remove a coin with little history.
            </p>
          )}

          {bt && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                <Stat label={`Algorithm (${bt.days}d)`} value={fmtUsd(bt.algoEndValueUsd, 0)} sub={fmtPct(bt.algoReturnPct)} pos={bt.algoReturnPct >= 0} accent />
                <Stat label="Buy & hold" value={fmtUsd(bt.holdEndValueUsd, 0)} sub={fmtPct(bt.holdReturnPct)} pos={bt.holdReturnPct >= 0} />
                <Stat
                  label="Algo vs hold"
                  value={fmtPct(bt.algoReturnPct - bt.holdReturnPct)}
                  sub={`${bt.rebalanceCount} rebalances`}
                  pos={bt.algoReturnPct - bt.holdReturnPct >= 0}
                />
                <Stat label="Started at" value={fmtUsd(bt.startValueUsd, 0)} sub={`${bt.includedSymbols.length} coins`} pos />
              </div>
              <BacktestChart bt={bt} />
              <div style={{ display: 'flex', gap: '1rem', fontSize: '0.68rem', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                <span><span style={{ color: 'var(--accent)' }}>━</span> rebalanced</span>
                <span><span style={{ color: 'var(--text-dim)' }}>┄</span> buy &amp; hold</span>
                {bt.skippedSymbols.length > 0 && <span>skipped (no history): {bt.skippedSymbols.join(', ')}</span>}
              </div>
            </>
          )}
        </div>
      )}

      <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Simulation only — past results don&apos;t predict the future, and the backtest ignores fees,
        slippage, and taxes. It&apos;s a feel for how rebalancing would have behaved, not a promise.
      </p>

      {/* Auto-trade strategy — the passive-vs-signal comparison + backtest scoreboard,
          consolidated here so all simulated-trading lives in one place. */}
      <div className="fade-up" style={{ marginTop: '0.75rem' }}>
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Auto-trade strategy</p>
        <h2 className="display" style={{ margin: 0, fontSize: '1.35rem', lineHeight: 1.1 }}>
          Passive vs signal — simulated.
        </h2>
      </div>
      <PaperAutoCard />
      <RealityCheckCard />
      <StrategyBacktestCard />
      <EvidenceTrackerCard />
      <MetaLabelCard />
    </div>
  );
}

function Stat({ label, value, sub, pos, accent }: { label: string; value: string; sub: string; pos: boolean; accent?: boolean }) {
  return (
    <div style={{ background: 'var(--surface-2)', border: `1px solid ${accent ? 'var(--accent)' : 'var(--border)'}`, borderRadius: '0.6rem', padding: '0.7rem 0.85rem' }}>
      <div style={{ fontSize: '0.64rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-dim)' }}>{label}</div>
      <div style={{ fontSize: '1.15rem', fontWeight: 700, color: accent ? 'var(--accent)' : 'var(--text)', marginTop: '0.2rem' }}>{value}</div>
      <div style={{ fontSize: '0.72rem', fontWeight: 600, color: pos ? 'var(--tier-low)' : 'var(--tier-high)', marginTop: '0.1rem' }}>{sub}</div>
    </div>
  );
}
