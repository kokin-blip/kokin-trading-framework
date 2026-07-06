import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { AlertsView, Alert, AlertKind } from '../../../ipc-types';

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

const PANEL_WIDTH = 340;

function sameAlertsView(a: AlertsView | null, b: AlertsView): boolean {
  return (
    a?.unread === b.unread &&
    a.notificationsSupported === b.notificationsSupported &&
    a.alerts.length === b.alerts.length &&
    a.alerts[0]?.key === b.alerts[0]?.key &&
    JSON.stringify(a.config) === JSON.stringify(b.config)
  );
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.45rem',
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: 'var(--text-muted)',
        fontSize: '0.72rem',
        fontFamily: 'inherit',
        padding: 0,
      }}
    >
      <span
        style={{
          width: 26,
          height: 15,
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
            left: on ? 12 : 1,
            width: 11,
            height: 11,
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

/**
 * Header bell that surfaces recent alerts (allocation drift, regime changes, big
 * moves). Polls getAlerts for the unread badge; opening it marks all read. The
 * dropdown is portaled to <body> with fixed positioning (InfoHint pattern) so it
 * sits above tab content. Rule toggles live in the footer.
 */
export function AlertsBell() {
  const [view, setView] = useState<AlertsView | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void window.kokincrypto.getAlerts().then((v) => {
        if (alive) setView((prev) => (sameAlertsView(prev, v) ? prev : v));
      });
    load();
    const t = setInterval(load, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  function place() {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 8, left: Math.max(8, r.right - PANEL_WIDTH) });
  }

  function toggleOpen() {
    if (!open) {
      place();
      setOpen(true);
      // Opening marks everything read.
      void window.kokincrypto.markAlertsRead().then(setView);
    } else {
      setOpen(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const unread = view?.unread ?? 0;
  const alerts = view?.alerts ?? [];
  const cfg = view?.config;

  function setRule(patch: Partial<NonNullable<AlertsView['config']>>) {
    void window.kokincrypto.setAlertRules(patch).then(setView);
  }

  const panelStyle: CSSProperties = {
    position: 'fixed',
    top: pos.top,
    left: pos.left,
    width: PANEL_WIDTH,
    maxHeight: '70vh',
    zIndex: 1000,
    background: 'var(--surface-2)',
    border: '1px solid var(--border-bright)',
    borderRadius: '0.75rem',
    boxShadow: '0 18px 44px -10px rgba(0,0,0,0.6)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    WebkitAppRegion: 'no-drag' as never,
  };

  return (
    <span style={{ display: 'inline-flex', WebkitAppRegion: 'no-drag' as never }}>
      <button
        ref={btnRef}
        type="button"
        aria-label={`Alerts${unread > 0 ? ` (${unread} unread)` : ''}`}
        onClick={toggleOpen}
        style={{
          position: 'relative',
          width: 32,
          height: 32,
          display: 'grid',
          placeItems: 'center',
          borderRadius: '0.625rem',
          background: open ? 'var(--accent-soft)' : 'var(--surface-2)',
          border: `1px solid ${open ? 'var(--border-bright)' : 'var(--border)'}`,
          color: open ? 'var(--accent)' : 'var(--text-muted)',
          cursor: 'pointer',
          transition: 'all 200ms var(--ease-spring)',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unread > 0 && (
          <span
            style={{
              position: 'absolute',
              top: -3,
              right: -3,
              minWidth: 15,
              height: 15,
              padding: '0 3px',
              borderRadius: 8,
              background: 'var(--tier-high)',
              color: '#fff',
              fontSize: '0.58rem',
              fontWeight: 700,
              display: 'grid',
              placeItems: 'center',
              border: '1.5px solid var(--surface)',
            }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div ref={panelRef} role="dialog" aria-label="Alerts" style={panelStyle}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.7rem 0.85rem',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <strong style={{ fontSize: '0.82rem', color: 'var(--text)' }}>Alerts</strong>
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

            <div style={{ overflowY: 'auto', flex: 1 }}>
              {alerts.length === 0 ? (
                <p style={{ margin: 0, padding: '1.4rem 0.85rem', textAlign: 'center', fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                  {view?.notificationsSupported === false
                    ? 'No alerts yet. (Native notifications aren’t supported here.)'
                    : 'No alerts yet. We’ll ping you when something needs attention.'}
                </p>
              ) : (
                alerts.map((a: Alert, i) => (
                  <div
                    key={`${a.key}:${a.at}:${i}`}
                    style={{
                      display: 'flex',
                      gap: '0.55rem',
                      padding: '0.6rem 0.85rem',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: KIND_COLOR[a.kind], marginTop: 5, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.76rem', color: 'var(--text)' }}>{a.title}</strong>
                        <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)', flexShrink: 0 }}>{timeAgo(a.at)}</span>
                      </div>
                      <p style={{ margin: '0.15rem 0 0', fontSize: '0.7rem', lineHeight: 1.4, color: 'var(--text-muted)' }}>{a.body}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            {cfg && (
              <div style={{ padding: '0.7rem 0.85rem', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span className="eyebrow" style={{ fontSize: '0.6rem' }}>Notify me about</span>
                <Toggle on={cfg.driftEnabled} label="Allocation drift past my band" onClick={() => setRule({ driftEnabled: !cfg.driftEnabled })} />
                <Toggle on={cfg.regimeEnabled} label="A major changing its long-term regime" onClick={() => setRule({ regimeEnabled: !cfg.regimeEnabled })} />
                <Toggle on={cfg.bigMoveEnabled} label={`Held coin moves ≥ ${cfg.bigMovePct}% in 24h`} onClick={() => setRule({ bigMoveEnabled: !cfg.bigMoveEnabled })} />
                <Toggle on={cfg.paperEnabled} label="Paper wallet profit and simulated trades" onClick={() => setRule({ paperEnabled: !cfg.paperEnabled })} />
              </div>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}
