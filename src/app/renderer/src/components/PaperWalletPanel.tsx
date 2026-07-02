import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import type { AlertsView, AutoTradeState, PaperActivityView, PaperWalletView, PaperMonitorView, AssetRef, PaperBacktest } from '../../../ipc-types';
import { InfoHint } from './InfoHint';
import { PaperAutoCard } from './PaperAutoCard';
import { StrategyBacktestCard } from './StrategyBacktestCard';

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
function fmtTime(ms: number | null): string {
  if (ms === null) return '—';
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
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
      void window.kokintrader.searchCatalog(q).then((r) => {
        if (id === seq.current) setResults(r);
      });
    }, 300);
    return () => {
      clearTimeout(t);
    };
  }, [query, picked]);

  async function submit() {
    if (!picked || !(Number(quantity) > 0)) return;
    const v = await window.kokintrader.setPaperPosition({ asset: picked, quantity: Number(quantity) });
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
    void window.kokintrader.getPaperWallet().then(setWallet);
    void window.kokintrader.getPaperMonitor().then(setMonitor);
    void window.kokintrader.getPaperActivity().then(setActivity);
    void window.kokintrader.getAlerts().then(setAlerts);
    void window.kokintrader.getAutoTrade().then(setAutoTrade);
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
    const v = await window.kokintrader.setPaperPosition({ asset: pos.asset, quantity: 0 });
    setWallet(v);
    setMonitor(await window.kokintrader.getPaperMonitor());
    setActivity(await window.kokintrader.getPaperActivity());
    setBt(null);
    void symbol;
  }

  async function clearAll() {
    setWallet(await window.kokintrader.clearPaperWallet());
    setMonitor(await window.kokintrader.getPaperMonitor());
    setActivity(await window.kokintrader.getPaperActivity());
    setBt(null);
  }

  async function seedFromPortfolio() {
    const v = await window.kokintrader.seedPaperWalletFromPortfolio();
    setWallet(v);
    setMonitor(await window.kokintrader.getPaperMonitor());
    setActivity(await window.kokintrader.getPaperActivity());
    setBt(null);
  }

  async function toggleMonitor() {
    setMonitor(await window.kokintrader.setPaperMonitor(!(monitor?.enabled ?? false)));
    setActivity(await window.kokintrader.getPaperActivity());
  }

  async function clearActivity() {
    setActivity(await window.kokintrader.clearPaperActivity());
  }

  async function setAlertPatch(patch: Partial<NonNullable<AlertsView['config']>>) {
    setAlerts(await window.kokintrader.setAlertRules(patch));
  }

  async function run() {
    setRunning(true);
    setRanEmpty(false);
    setBt(null);
    try {
      const r = await window.kokintrader.runPaperBacktest({ days, rebalanceEveryDays: cadence, useAllocationTargets: useTargets });
      setBt(r);
      setRanEmpty(r === null);
    } finally {
      setRunning(false);
    }
  }

  const hasPositions = (wallet?.positions.length ?? 0) > 0;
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

      <AddCoin onAdded={(v) => { setWallet(v); void window.kokintrader.getPaperMonitor().then(setMonitor); void window.kokintrader.getPaperActivity().then(setActivity); setBt(null); }} />

      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 240, flex: '1 1 360px' }}>
          <span className="eyebrow">Paper from real holdings</span>
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            Copy the current portfolio into paper mode as a snapshot. It includes Coinbase-imported lots when synced, but it never sends orders.
          </p>
          {monitor && (
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
              Monitor {monitor.enabled ? 'on' : 'off'}
              {monitor.baselineUsd !== null
                ? ` · baseline ${fmtUsd(monitor.baselineUsd, 0)} · ${monitor.returnPct !== null ? fmtPct(monitor.returnPct) : '+0.0%'}`
                : ' · no baseline yet'}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn-ghost" onClick={() => void seedFromPortfolio()}>
            Copy current portfolio
          </button>
          <button className={monitor?.enabled ? 'btn-primary' : 'btn-ghost'} onClick={() => void toggleMonitor()}>
            {monitor?.enabled ? 'Paper notifications on' : 'Enable paper notifications'}
          </button>
        </div>
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <span className="eyebrow">Trading activity</span>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {autoTrade?.mode === 'paper' && !autoTrade.killed
                ? 'Paper mode is armed. Rows are simulated and never real Coinbase orders.'
                : autoTrade?.killed
                  ? 'Halted. Paper/live notices are paused until the kill switch is off.'
                  : 'Tracking only. Paper/live notices appear here once Auto · Paper is armed.'}
            </p>
          </div>
          {(activity?.events.length || activity?.trades.length || activity?.equity.length) ? (
            <button className="btn-ghost" style={{ padding: '0.25rem 0.6rem', fontSize: '0.7rem' }} onClick={() => void clearActivity()}>
              Clear paper history
            </button>
          ) : null}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem' }}>
          <Stat label="Paper value" value={fmtUsd(activity?.summary.currentValueUsd ?? monitor?.currentValueUsd ?? 0, 0)} sub={activity?.summary.returnPct !== null && activity?.summary.returnPct !== undefined ? fmtPct(activity.summary.returnPct) : 'No baseline'} pos={(activity?.summary.returnPct ?? 0) >= 0} />
          <Stat label="Paper max drawdown" value={activity?.summary.maxDrawdownPct !== null && activity?.summary.maxDrawdownPct !== undefined ? fmtPct(activity.summary.maxDrawdownPct) : '—'} sub={`${activity?.equity.length ?? 0} snapshots`} pos={(activity?.summary.maxDrawdownPct ?? 0) >= 0} />
          <Stat label="Paper fills" value={`${activity?.summary.tradeCount ?? 0}`} sub="simulated only" pos />
          <Stat label="Mode" value={autoTrade?.killed ? 'Halted' : autoTrade?.mode === 'paper' ? 'Paper' : 'Tracking'} sub="live disabled" pos={autoTrade?.mode === 'paper' && !autoTrade?.killed} />
        </div>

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
            No paper activity yet. Copy the portfolio or enable paper monitoring to start a simulated record.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {activity!.events.slice(0, 6).map((e) => (
              <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '4.5rem 1fr auto', gap: '0.65rem', alignItems: 'start', padding: '0.45rem 0', borderTop: '1px solid var(--border)' }}>
                <strong style={{ fontSize: '0.66rem', color: 'var(--tier-medium)' }}>PAPER</strong>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '0.78rem' }}>{e.title}</strong>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem', lineHeight: 1.4 }}>{e.body}</span>
                </span>
                <span style={{ color: 'var(--text-dim)', fontSize: '0.66rem', textAlign: 'right' }}>{fmtTime(e.at)}</span>
              </div>
            ))}
            {activity!.trades.slice(0, 5).map((t) => (
              <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '4.5rem 1fr auto', gap: '0.65rem', alignItems: 'start', padding: '0.45rem 0', borderTop: '1px solid var(--border)' }}>
                <strong style={{ fontSize: '0.66rem', color: t.side === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)' }}>PAPER {t.side.toUpperCase()}</strong>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '0.78rem' }}>{t.symbol} · {fmtUsd(t.amountUsd, 0)}</strong>
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>{t.strategy} strategy · est. cost {fmtUsd(t.estimatedCostUsd, 2)} · no real order placed</span>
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
      <StrategyBacktestCard />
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
