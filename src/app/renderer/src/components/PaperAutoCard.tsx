import { useState, useEffect } from 'react';
import type { AutoTradeState, PaperResult } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/**
 * Dashboard card that makes automation status obvious and, when armed in Paper,
 * shows the simulated rebalance it would do — with a loud "no real funds" banner.
 */
export function PaperAutoCard() {
  const [state, setState] = useState<AutoTradeState | null>(null);
  const [result, setResult] = useState<PaperResult | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.kokintrader.getAutoTrade().then((s) => {
        if (!alive) return;
        setState(s);
        if (s.mode === 'paper' && !s.killed) {
          void window.kokintrader.runAutoTrade().then((r) => {
            if (alive) setResult(r);
          });
        } else {
          setResult(null);
        }
      });
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const armed = state?.mode === 'paper' && !state.killed;

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <span className="eyebrow">Automation</span>
        <InfoHint id="autoTrade" />
      </div>

      {!armed ? (
        <p style={{ margin: '0.7rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          {state?.killed ? (
            <>
              <strong style={{ color: 'var(--tier-high)' }}>Halted</strong> — the kill switch is on.
            </>
          ) : (
            <>
              <strong style={{ color: 'var(--tier-low)' }}>Tracking only.</strong> kokintrader isn’t
              trading — it tracks your portfolio and shows estimates. Arm{' '}
              <em>Auto · Paper</em> from the top bar to simulate automated rebalancing.
            </>
          )}
        </p>
      ) : (
        <div style={{ marginTop: '0.7rem' }}>
          <div
            style={{
              fontSize: '0.62rem',
              fontWeight: 700,
              letterSpacing: '0.05em',
              color: 'var(--tier-medium)',
              marginBottom: '0.5rem',
            }}
          >
            ◆ SIMULATED — no real funds, no real orders
          </div>
          {result && result.trades.length > 0 ? (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {result.trades.slice(0, 5).map((t) => (
                  <div
                    key={t.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '3rem 1fr auto',
                      gap: '0.5rem',
                      alignItems: 'center',
                      fontSize: '0.78rem',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '0.6rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: t.side === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)',
                      }}
                    >
                      {t.side}
                    </span>
                    <strong>{t.symbol}</strong>
                    <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                      {fmtUsd(t.amountUsd)}
                    </span>
                  </div>
                ))}
              </div>
              <div
                style={{
                  marginTop: '0.5rem',
                  fontSize: '0.7rem',
                  color: 'var(--text-dim)',
                }}
              >
                Would move {fmtUsd(result.turnoverUsd)} to hit your targets.
              </div>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)' }}>
              On target — nothing to rebalance right now. (Set targets on the Allocation tab.)
            </p>
          )}
        </div>
      )}
    </div>
  );
}
