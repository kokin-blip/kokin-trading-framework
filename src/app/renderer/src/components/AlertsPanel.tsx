import { useEffect, useRef, useState } from 'react';
import type { AlertsView, Alert, AlertKind, AssetRef, PriceTarget } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

const KIND_COLOR: Record<AlertKind, string> = {
  allocation_drift: '#fbbf24',
  regime_change: '#60a5fa',
  big_move: 'var(--accent)',
  price_target: '#f472b6',
  paper_trade: 'var(--tier-medium)',
  paper_profit: 'var(--tier-low)',
  algo_alpha: '#a78bfa',
  policy_event: '#818cf8',
  evidence_change: '#2dd4bf',
};

const KIND_LABEL: Record<AlertKind, string> = {
  allocation_drift: 'Drift',
  regime_change: 'Regime',
  big_move: 'Big move',
  price_target: 'Price target',
  paper_trade: 'Paper trade',
  paper_profit: 'Paper profit',
  algo_alpha: 'Algo alpha',
  policy_event: 'Policy',
  evidence_change: 'Evidence',
};
const PAPER_ALERT_KINDS = new Set<AlertKind>(['paper_trade', 'paper_profit', 'algo_alpha']);

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function fmtUsd(n: number): string {
  const dp = Math.abs(n) >= 1 ? 2 : 6;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: dp })}`;
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: 'var(--text-muted)',
        fontSize: '0.76rem',
        fontFamily: 'inherit',
        padding: 0,
        textAlign: 'left',
      }}
    >
      <span
        style={{
          width: 28,
          height: 16,
          borderRadius: 8,
          background: on ? 'var(--accent)' : 'var(--surface-3, #2a3a32)',
          border: '1px solid var(--border)',
          position: 'relative',
          transition: 'background 160ms',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 1,
            left: on ? 13 : 1,
            width: 12,
            height: 12,
            borderRadius: '50%',
            background: '#fff',
            transition: 'left 160ms',
          }}
        />
      </span>
      {label}
    </button>
  );
}

/** Add-a-price-target form: pick a coin, choose ≥/≤, set the USD price + optional note. */
function AddPriceTarget({ onChanged }: { onChanged: (v: AlertsView) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AssetRef[]>([]);
  const [picked, setPicked] = useState<AssetRef | null>(null);
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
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
    return () => clearTimeout(t);
  }, [query, picked]);

  async function submit() {
    if (!picked || !(Number(price) > 0)) return;
    const v = await window.kokincrypto.addPriceTarget({
      asset: picked,
      direction,
      price: Number(price),
      note: note.trim() || null,
    });
    onChanged(v);
    setQuery('');
    setPicked(null);
    setPrice('');
    setNote('');
    setResults([]);
  }

  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <span className="eyebrow">
        New price alert
        <InfoHint id="priceTarget" />
      </span>
      {picked ? (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: '0.6rem',
              padding: '0.3rem 0.6rem',
            }}
          >
            <strong>{picked.symbol}</strong>
            <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>{picked.name}</span>
            <button
              aria-label="Clear selected coin"
              title="Clear selection"
              onClick={() => setPicked(null)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '0.9rem' }}
            >
              ×
            </button>
          </span>
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value === 'below' ? 'below' : 'above')}
            title="Fire when price rises to / falls to"
            style={{ width: 130 }}
          >
            <option value="above">rises to ≥</option>
            <option value="below">falls to ≤</option>
          </select>
          <input
            type="number"
            placeholder="Price (USD)"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            style={{ width: 130 }}
          />
          <input
            type="text"
            placeholder="Note (optional)"
            value={note}
            maxLength={80}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ width: 170 }}
          />
          <button className="btn-primary" disabled={!(Number(price) > 0)} onClick={() => void submit()}>
            Add alert
          </button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            placeholder="Search a coin (e.g. Bitcoin, SOL, Aave)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: '100%' }}
          />
          {results.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.4rem' }}>
              {results.slice(0, 8).map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    setPicked(r);
                    setResults([]);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.4rem 0.6rem',
                    borderRadius: '0.6rem',
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    color: 'var(--text)',
                  }}
                >
                  <strong style={{ fontSize: '0.78rem' }}>{r.symbol}</strong>
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: '0.74rem',
                      color: 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PriceTargetRow({ t, onChanged }: { t: PriceTarget; onChanged: (v: AlertsView) => void }) {
  const triggered = !t.enabled && t.triggeredAt !== null;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.6rem',
        padding: '0.55rem 0.7rem',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: KIND_COLOR.price_target, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text)' }}>
          <strong>{t.asset.symbol}</strong> {t.direction === 'above' ? '≥' : '≤'} {fmtUsd(t.price)}
          {t.note && <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}> — {t.note}</span>}
        </div>
        <div style={{ fontSize: '0.66rem', color: triggered ? 'var(--tier-low)' : 'var(--text-dim)' }}>
          {triggered ? `Triggered ${timeAgo(t.triggeredAt!)}` : t.enabled ? 'Armed' : 'Paused'}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void window.kokincrypto.setPriceTargetEnabled(t.id, !t.enabled).then(onChanged)}
        style={{
          background: 'transparent',
          border: '1px solid var(--border)',
          borderRadius: '0.5rem',
          padding: '0.2rem 0.5rem',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          fontSize: '0.68rem',
          fontFamily: 'inherit',
        }}
      >
        {t.enabled ? 'Pause' : triggered ? 'Re-arm' : 'Arm'}
      </button>
      <button
        type="button"
        aria-label="Delete price alert"
        title="Delete"
        onClick={() => void window.kokincrypto.removePriceTarget(t.id).then(onChanged)}
        style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '1rem' }}
      >
        ×
      </button>
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const ALERT_FILTER_KEY = 'alerts_history_filter_v1';
const ALERT_SEARCH_KEY = 'alerts_history_search_v1';

function loadFilter(): AlertKind | 'all' {
  const v = localStorage.getItem(ALERT_FILTER_KEY);
  return v && v in KIND_LABEL && !PAPER_ALERT_KINDS.has(v as AlertKind) ? (v as AlertKind) : 'all';
}

/**
 * Alerts tab — the header bell's full-page home. Manage per-coin price alerts,
 * browse the alert history with per-kind filters, and configure rules + quiet
 * hours. Polls getAlerts; every mutation returns the fresh view.
 */
export function AlertsPanel() {
  const [view, setView] = useState<AlertsView | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilterState] = useState<AlertKind | 'all'>(() => loadFilter());
  const [search, setSearchState] = useState(() => localStorage.getItem(ALERT_SEARCH_KEY) ?? '');

  async function loadAlerts(markRead = false) {
    setLoading(true);
    const v = markRead ? await window.kokincrypto.markAlertsRead() : await window.kokincrypto.getAlerts();
    setView(v);
    setLoading(false);
  }

  useEffect(() => {
    void loadAlerts(true);
    const t = setInterval(() => void loadAlerts(), 20_000);
    return () => {
      clearInterval(t);
    };
  }, []);

  const cfg = view?.config;
  const alerts = view?.alerts ?? [];
  const targets = view?.priceTargets ?? [];
  const q = search.trim().toLowerCase();
  const shown = (filter === 'all' ? alerts : alerts.filter((a) => a.kind === filter)).filter(
    (a) => !q || a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q),
  );
  const kinds = [...new Set(alerts.map((a) => a.kind))];

  function setRule(patch: Partial<NonNullable<AlertsView['config']>>) {
    void window.kokincrypto.setAlertRules(patch).then(setView);
  }
  function setFilter(next: AlertKind | 'all') {
    setFilterState(next);
    localStorage.setItem(ALERT_FILTER_KEY, next);
  }
  function setSearch(next: string) {
    setSearchState(next);
    localStorage.setItem(ALERT_SEARCH_KEY, next);
  }
  async function sendTestNotification() {
    const r = await window.kokincrypto.testNotification();
    setMsg(r.ok ? 'Test notification sent.' : r.error ?? 'Could not send a test notification.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem', maxWidth: 860 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Alerts</h1>
          <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Price alerts and portfolio nudges. Paper-trade activity stays isolated on the Paper tab.
          </p>
          {msg && <p style={{ margin: '0.3rem 0 0', color: 'var(--accent)', fontSize: '0.76rem' }}>{msg}</p>}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" disabled={loading} onClick={() => void loadAlerts(true)}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button className="btn-ghost" onClick={() => void sendTestNotification()}>
            Test notification
          </button>
        </div>
      </div>

      <AddPriceTarget onChanged={setView} />

      {/* Price targets list */}
      <div className="glass-card" style={{ padding: '0.4rem 0.6rem 0.2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.4rem' }}>
          <span className="eyebrow" style={{ margin: 0 }}>Your price alerts</span>
          {cfg && (
            <Toggle on={cfg.priceTargetEnabled} label="Enabled" onClick={() => setRule({ priceTargetEnabled: !cfg.priceTargetEnabled })} />
          )}
        </div>
        {targets.length === 0 ? (
          <p style={{ margin: 0, padding: '0.8rem 0.4rem 1rem', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
            No price alerts yet. Add one above — we’ll notify you once and then pause it (re-arm anytime).
          </p>
        ) : (
          targets.map((t) => <PriceTargetRow key={t.id} t={t} onChanged={setView} />)
        )}
      </div>

      {/* History */}
      <div className="glass-card" style={{ padding: '0.6rem 0.6rem 0.2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.3rem 0.4rem 0.6rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span className="eyebrow" style={{ margin: 0 }}>History</span>
          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              aria-label="Search alert history"
              style={{
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: '0.5rem',
                color: 'var(--text)',
                padding: '0.22rem 0.5rem',
                fontSize: '0.68rem',
                fontFamily: 'inherit',
                width: 120,
              }}
            />
            {(['all', ...kinds.filter((k) => !PAPER_ALERT_KINDS.has(k))] as (AlertKind | 'all')[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                style={{
                  background: filter === k ? 'var(--accent-soft)' : 'transparent',
                  border: `1px solid ${filter === k ? 'var(--border-bright)' : 'var(--border)'}`,
                  borderRadius: '0.5rem',
                  padding: '0.2rem 0.5rem',
                  color: filter === k ? 'var(--accent)' : 'var(--text-muted)',
                  cursor: 'pointer',
                  fontSize: '0.68rem',
                  fontFamily: 'inherit',
                }}
              >
                {k === 'all' ? 'All' : KIND_LABEL[k]}
              </button>
            ))}
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={() => void window.kokincrypto.clearAlerts().then(setView)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '0.7rem', fontFamily: 'inherit' }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
        {shown.length === 0 ? (
          <p style={{ margin: 0, padding: '0.8rem 0.4rem 1rem', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
            {alerts.length === 0
              ? 'No alerts yet — we’ll ping you when something needs attention.'
              : q
                ? 'No alerts match that search.'
                : 'No alerts of this kind.'}
          </p>
        ) : (
          shown.map((a: Alert, i) => (
            <div key={`${a.key}:${a.at}:${i}`} style={{ display: 'flex', gap: '0.55rem', padding: '0.55rem 0.4rem', borderBottom: '1px solid var(--border)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: KIND_COLOR[a.kind], marginTop: 5, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.8rem', color: 'var(--text)' }}>{a.title}</strong>
                  <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)', flexShrink: 0 }}>{timeAgo(a.at)}</span>
                </div>
                <p style={{ margin: '0.15rem 0 0', fontSize: '0.74rem', lineHeight: 1.4, color: 'var(--text-muted)' }}>{a.body}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Rules + quiet hours */}
      {cfg && (
        <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <span className="eyebrow" style={{ margin: 0 }}>Notify me about</span>
          <Toggle on={cfg.driftEnabled} label="Allocation drift past my band" onClick={() => setRule({ driftEnabled: !cfg.driftEnabled })} />
          <Toggle on={cfg.regimeEnabled} label="A major changing its long-term regime" onClick={() => setRule({ regimeEnabled: !cfg.regimeEnabled })} />
          <Toggle on={cfg.bigMoveEnabled} label={`Held coin moves ≥ ${cfg.bigMovePct}% in 24h`} onClick={() => setRule({ bigMoveEnabled: !cfg.bigMoveEnabled })} />
          <Toggle on={cfg.priceTargetEnabled} label="My per-coin price alerts" onClick={() => setRule({ priceTargetEnabled: !cfg.priceTargetEnabled })} />

          <div style={{ height: 1, background: 'var(--border)', margin: '0.2rem 0' }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Toggle
              on={cfg.quietHoursEnabled}
              label="Quiet hours (mute pop-ups; still logged)"
              onClick={() => setRule({ quietHoursEnabled: !cfg.quietHoursEnabled })}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', opacity: cfg.quietHoursEnabled ? 1 : 0.45 }}>
              <select
                value={cfg.quietStartHour}
                disabled={!cfg.quietHoursEnabled}
                onChange={(e) => setRule({ quietStartHour: Number(e.target.value) })}
                aria-label="Quiet hours start"
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                ))}
              </select>
              <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>to</span>
              <select
                value={cfg.quietEndHour}
                disabled={!cfg.quietHoursEnabled}
                onChange={(e) => setRule({ quietEndHour: Number(e.target.value) })}
                aria-label="Quiet hours end"
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
                ))}
              </select>
            </div>
          </div>
          <Toggle on={cfg.soundEnabled} label="Play a sound with notifications" onClick={() => setRule({ soundEnabled: !cfg.soundEnabled })} />
        </div>
      )}
    </div>
  );
}
