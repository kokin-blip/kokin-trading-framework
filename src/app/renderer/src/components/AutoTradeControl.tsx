import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { AutoTradeState } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

const PANEL_WIDTH = 280;

function sameAutoTradeState(a: AutoTradeState | null, b: AutoTradeState): boolean {
  return (
    a?.mode === b.mode &&
    a.killed === b.killed &&
    a.strategy === b.strategy &&
    a.safetyStop?.active === b.safetyStop?.active &&
    a.safetyStop?.reason === b.safetyStop?.reason
  );
}

/**
 * Header control that makes the app's automation state unmistakable and lets the
 * user arm/disarm it. Default is "Tracking only" — kokincrypto never trades
 * unless armed in Paper (a simulation). Live is shown but disabled (reserved).
 */
export function AutoTradeControl() {
  const [state, setState] = useState<AutoTradeState | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  // Anchor the panel to the button's right edge, measured in viewport coords so
  // the portaled (position:fixed) panel lines up under the pill.
  function place() {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 8, left: Math.max(8, r.right - PANEL_WIDTH) });
  }

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokincrypto.getAutoTrade().then((s) => {
        if (alive) setState((prev) => (sameAutoTradeState(prev, s) ? prev : s));
      });
    };
    load();
    const t = setInterval(load, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      // The panel is portaled to <body>, so it's not inside `ref` — check both.
      if (ref.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    const close = () => {
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    // Position is fixed; close rather than chase the anchor on scroll/resize.
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const killed = state?.killed ?? false;
  const mode = state?.mode ?? 'off';
  const armed = mode === 'paper' && !killed;

  // Pill appearance reflects the live state.
  const dot = killed ? 'var(--tier-high)' : armed ? 'var(--tier-medium)' : 'var(--tier-low)';
  const label = killed ? 'Halted' : armed ? 'Auto · Paper' : 'Tracking only';

  function setMode(m: 'off' | 'paper') {
    void window.kokincrypto.setAutoTradeMode(m).then(setState);
  }
  function toggleKill() {
    if (!killed) {
      void window.kokincrypto.setKillSwitch(true).then(setState);
      return;
    }
    const reason = window.prompt(
      'Why is it safe to resume paper automation? This acknowledgement is recorded in the wallet audit.',
    );
    if (!reason) return;
    void window.kokincrypto.acknowledgeSafetyStop({ reason }).then(setState);
  }

  const optionBtn: CSSProperties = {
    textAlign: 'left',
    padding: '0.5rem 0.6rem',
    borderRadius: '0.5rem',
    border: '1px solid var(--border)',
    background: 'var(--surface-2)',
    color: 'var(--text)',
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontSize: '0.78rem',
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => {
          if (!open) place();
          setOpen((o) => !o);
        }}
        aria-label="Auto-trade status"
        aria-expanded={open}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.4rem',
          height: 32,
          padding: '0 0.6rem',
          borderRadius: '0.625rem',
          background: 'var(--surface-2)',
          border: `1px solid ${armed ? 'var(--tier-medium)' : 'var(--border)'}`,
          color: 'var(--text-muted)',
          cursor: 'pointer',
          fontSize: '0.74rem',
          fontWeight: 600,
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: dot,
            animation: armed ? 'pulse-soft 2s ease-in-out infinite' : 'none',
          }}
        />
        <span className="auto-trade-label">{label}</span>
      </button>

      {open &&
        createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label="Auto-trade controls"
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: PANEL_WIDTH,
            zIndex: 1000,
            background: 'var(--surface-2)',
            border: '1px solid var(--border-bright)',
            borderRadius: '0.7rem',
            padding: '0.85rem',
            boxShadow: '0 16px 40px -10px rgba(0,0,0,0.6)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text)' }}>
              Auto-trade
            </span>
            <InfoHint id="autoTrade" align="right" />
          </div>

          <button
            style={{
              ...optionBtn,
              borderColor: mode === 'off' && !killed ? 'var(--border-bright)' : 'var(--border)',
            }}
            onClick={() => {
              setMode('off');
            }}
          >
            <strong>● Tracking only</strong>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem', marginTop: '0.15rem' }}>
              Default. Tracks + estimates. Never places trades.
            </div>
          </button>

          <button
            style={{
              ...optionBtn,
              borderColor: armed ? 'var(--tier-medium)' : 'var(--border)',
            }}
            onClick={() => {
              setMode('paper');
            }}
          >
            <strong style={{ color: 'var(--tier-medium)' }}>◆ Auto · Paper</strong>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem', marginTop: '0.15rem' }}>
              Simulates automated rebalancing. No real funds, no real orders.
            </div>
          </button>

          <button
            disabled
            style={{
              ...optionBtn,
              opacity: 0.55,
              cursor: 'not-allowed',
            }}
          >
            <strong>Auto · Live</strong>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem', marginTop: '0.15rem' }}>
              Not available yet — reserved for a verified strategy.
            </div>
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              marginTop: '0.1rem',
            }}
          >
            <button
              onClick={toggleKill}
              style={{
                ...optionBtn,
                flex: 1,
                borderColor: killed ? 'var(--tier-high)' : 'var(--border)',
                color: killed ? 'var(--tier-high)' : 'var(--text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <strong>Kill switch</strong>
              <span style={{ fontWeight: 700 }}>{killed ? 'ON — halted' : 'off'}</span>
            </button>
            <InfoHint id="killSwitch" align="right" />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
