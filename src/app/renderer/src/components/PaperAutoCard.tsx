import { useState, useEffect } from 'react';
import type { AutoTradeState, AutoStrategy, StrategyComparison, PaperResult, TiltDetail } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number, dp = 0): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: dp })}`;
}

const ACTION_COLOR: Record<TiltDetail['action'], string> = {
  accumulate: 'var(--tier-low)',
  hold: 'var(--text-muted)',
  trim: 'var(--tier-medium)',
  exit: 'var(--tier-high)',
};

/** A compact summary of one strategy's simulated rebalance. */
function TrackColumn({ label, result, active }: { label: string; result: PaperResult | null; active: boolean }) {
  return (
    <div
      style={{
        flex: '1 1 160px',
        border: `1px solid ${active ? 'var(--border-bright)' : 'var(--border)'}`,
        background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
        borderRadius: '0.6rem',
        padding: '0.7rem 0.8rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <strong style={{ fontSize: '0.78rem', color: active ? 'var(--accent)' : 'var(--text)' }}>{label}</strong>
        {active && <span style={{ fontSize: '0.56rem', fontWeight: 700, color: 'var(--accent)' }}>ACTIVE</span>}
      </div>
      {result === null ? (
        <p style={{ margin: '0.4rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)' }}>—</p>
      ) : result.trades.length === 0 ? (
        <p style={{ margin: '0.4rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
          {result.skippedTrades.length > 0 ? 'Guardrails skipped all moves.' : 'On target — no moves.'}
        </p>
      ) : (
        <>
          <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', marginTop: '0.35rem' }}>
            {result.trades.length} move{result.trades.length === 1 ? '' : 's'} · {fmtUsd(result.turnoverUsd)} turnover
          </div>
          <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', marginTop: '0.15rem' }}>
            est. cost{' '}
            <strong style={{ color: 'var(--text-muted)' }}>
              {fmtUsd(result.costEstimate.totalCostUsd, 2)}
            </strong>{' '}
            ({result.costEstimate.costPctOfTurnover.toFixed(2)}%)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginTop: '0.35rem' }}>
            {result.trades.slice(0, 4).map((t) => (
              <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '2.4rem 1fr auto', gap: '0.4rem', fontSize: '0.72rem', alignItems: 'center' }}>
                <span style={{ fontSize: '0.56rem', fontWeight: 700, textTransform: 'uppercase', color: t.side === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)' }}>
                  {t.side}
                </span>
                <strong>{t.symbol}</strong>
                <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{fmtUsd(t.amountUsd)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {result !== null && result.warnings.length > 0 && (
        <p style={{ margin: '0.45rem 0 0', fontSize: '0.66rem', color: 'var(--tier-medium)', lineHeight: 1.35 }}>
          {result.warnings[0]}
        </p>
      )}
    </div>
  );
}

/** Per-asset tilt: action chip + base→tilted weight + conviction. */
function TiltRows({ tilt, cashWeight }: { tilt: TiltDetail[]; cashWeight: number }) {
  const tilted = tilt.filter((d) => Math.abs(d.conviction) > 0.001);
  if (tilted.length === 0) return null;
  return (
    <div style={{ marginTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      <span className="eyebrow" style={{ fontSize: '0.6rem' }}>
        Signal tilt
        <InfoHint id="signalConviction" />
      </span>
      {tilted.map((d) => (
        <div key={d.assetId} style={{ display: 'grid', gridTemplateColumns: '2.6rem 4.2rem 1fr 3rem', gap: '0.4rem', alignItems: 'center', fontSize: '0.72rem' }}>
          <strong>{d.assetId}</strong>
          <span style={{ fontSize: '0.58rem', fontWeight: 700, textTransform: 'uppercase', color: ACTION_COLOR[d.action] }}>{d.action}</span>
          <span style={{ color: 'var(--text-dim)' }}>
            {(d.baseWeight * 100).toFixed(0)}% → {(d.tiltedWeight * 100).toFixed(0)}%
          </span>
          <span style={{ textAlign: 'right', fontWeight: 700, color: d.conviction >= 0 ? 'var(--tier-low)' : 'var(--tier-high)' }}>
            {d.conviction >= 0 ? '+' : '−'}{Math.abs(d.conviction * 100).toFixed(0)}%
          </span>
        </div>
      ))}
      {cashWeight > 0.005 && (
        <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
          Raises <strong style={{ color: 'var(--text-muted)' }}>{(cashWeight * 100).toFixed(0)}% cash</strong> (defensive tilt).
        </div>
      )}
    </div>
  );
}

/**
 * Dashboard card: makes automation status obvious AND compares the two paper
 * strategies (passive rebalance vs signal-tilted) side by side, with a toggle to
 * pick which one the armed paper auto-trader runs. All SIMULATED — no real funds.
 */
export function PaperAutoCard() {
  const [state, setState] = useState<AutoTradeState | null>(null);
  const [cmp, setCmp] = useState<StrategyComparison | null>(null);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.kokincrypto.getAutoTrade().then((s) => {
        if (alive) setState(s);
      });
      void window.kokincrypto.getStrategyComparison().then((c) => {
        if (alive) setCmp(c);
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
  const strategy: AutoStrategy = state?.strategy ?? 'auto';
  // What auto is actually running right now (equals strategy when manual).
  const running = state?.resolvedStrategy ?? (strategy === 'auto' ? null : strategy);

  function pick(s: AutoStrategy) {
    void window.kokincrypto.setAutoStrategy(s).then(setState);
  }

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          <span className="eyebrow">Automation · strategy</span>
          <InfoHint id="signalStrategy" />
        </div>
        {/* Auto | Passive | Signal | Momentum | Vol-target | Trend+Vol segmented toggle */}
        <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: '0.55rem', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          {(['auto', 'passive', 'signal', 'momentum', 'voltarget', 'trendvol'] as AutoStrategy[]).map((s) => (
            <button
              key={s}
              onClick={() => pick(s)}
              style={{
                background: strategy === s ? 'var(--accent-soft)' : 'transparent',
                color: strategy === s ? 'var(--accent)' : 'var(--text-muted)',
                border: `1px solid ${strategy === s ? 'var(--border-bright)' : 'transparent'}`,
                borderRadius: '0.45rem',
                padding: '0.2rem 0.6rem',
                fontSize: '0.7rem',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
                textTransform: 'capitalize',
              }}
            >
              {s === 'voltarget' ? 'Vol-target' : s === 'trendvol' ? 'Trend+Vol' : s === 'auto' ? '✦ Auto' : s}
            </button>
          ))}
        </div>
      </div>

      <div style={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: armed ? 'var(--tier-medium)' : 'var(--text-dim)', margin: '0.55rem 0 0.6rem' }}>
        {state?.killed
          ? '■ HALTED — kill switch on'
          : armed
            ? '◆ SIMULATED — no real funds, no real orders'
            : '○ TRACKING ONLY — arm Auto · Paper (top bar) to run this; numbers below are what-if'}
      </div>

      {strategy === 'auto' && (
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {running ? (
            <>
              <strong style={{ color: 'var(--accent)' }}>
                Auto is running {running === 'voltarget' ? 'Vol-target' : running === 'trendvol' ? 'Trend+Vol' : running.charAt(0).toUpperCase() + running.slice(1)}
              </strong>
              {state?.pickReason ? ` — ${state.pickReason}` : ''}
            </>
          ) : (
            'Auto is warming up — it backtests every strategy on your own mix, then runs the one with the best risk-adjusted growth (defense in all-bear stretches). Passive until then.'
          )}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        <TrackColumn label="Passive" result={cmp?.passive ?? null} active={running === 'passive'} />
        <TrackColumn label="Signal" result={cmp?.signal ?? null} active={running === 'signal'} />
        <TrackColumn label="Momentum" result={cmp?.momentum ?? null} active={running === 'momentum'} />
        <TrackColumn label="Vol-target" result={cmp?.voltarget ?? null} active={running === 'voltarget'} />
        <TrackColumn label="Trend+Vol" result={cmp?.trendvol ?? null} active={running === 'trendvol'} />
      </div>

      {cmp && running === 'trendvol' && !cmp.haveTrendVol ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          Trend+Vol needs warm daily closes for every target (it combines Momentum’s picks with Vol-target’s sizing) — it mirrors Passive until they load. Set targets on the Allocation tab to give it a base mix.
        </p>
      ) : cmp && running === 'voltarget' && !cmp.haveVolTarget ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          Vol-target needs warm daily closes for every target — it mirrors Passive until they load (open the Performance tab once to warm them). Set targets on the Allocation tab to give it a base mix to size.
        </p>
      ) : cmp && running === 'momentum' && !cmp.haveMomentum ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          Momentum needs warm daily closes for every target — it mirrors Passive until they load (open the Performance tab once to warm them). Set targets on the Allocation tab to give it something to reweight.
        </p>
      ) : cmp && cmp.haveSignals ? (
        <TiltRows tilt={cmp.tilt} cashWeight={cmp.cashWeight} />
      ) : cmp ? (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          Long-term signals warming up — Signal mirrors Passive until the majors’ reads load. Set targets on the Allocation tab to give it something to tilt.
        </p>
      ) : null}
    </div>
  );
}
