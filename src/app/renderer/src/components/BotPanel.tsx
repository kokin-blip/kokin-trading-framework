import { useEffect, useMemo, useRef, useState } from 'react';
import { InfoHint } from './InfoHint';
import { TargetSetupModal } from './TargetSetupModal';
import { BotBuddy, type BotMood } from './BotBuddy';
import type { BotView } from '../../../ipc-types';

/** Auto-offer the target setup once per app session (no nagging). */
let offeredSetupThisSession = false;

const STRAT_LABEL: Record<string, string> = {
  passive: 'Passive',
  signal: 'Signal',
  momentum: 'Momentum',
  voltarget: 'Vol-target',
  trendvol: 'Trend+Vol',
};

function usd(n: number): string {
  return `$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function countdown(ms: number): string {
  if (ms <= 0) return 'due now';
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

/** One stage of the bot's decision pipeline. */
function Stage({ n, title, active, children }: { n: number; title: string; active: boolean; children: React.ReactNode }) {
  return (
    <div
      style={{
        flex: '1 1 170px',
        minWidth: 170,
        padding: '0.7rem 0.8rem',
        borderRadius: '0.6rem',
        background: active ? 'var(--surface-2)' : 'transparent',
        border: `1px solid ${active ? 'var(--border-bright)' : 'var(--border)'}`,
        opacity: active ? 1 : 0.55,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.35rem' }}>
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
            color: active ? 'var(--accent)' : 'var(--text-dim)',
            fontSize: '0.58rem',
            fontWeight: 800,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {n}
        </span>
        <span style={{ fontSize: '0.62rem', fontWeight: 750, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
          {title}
        </span>
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text)', lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

function EquitySpark({ view }: { view: BotView }) {
  const pts = view.equity.filter((p) => p.totalUsd > 0);
  if (pts.length < 2) return null;
  const W = 720;
  const H = 70;
  const PAD = 4;
  const lo = Math.min(...pts.map((p) => p.totalUsd));
  const hi = Math.max(...pts.map((p) => p.totalUsd));
  const span = hi - lo || 1;
  const x = (i: number) => PAD + (i / (pts.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - PAD * 2);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.totalUsd).toFixed(1)}`).join(' ');
  const up = pts[pts.length - 1]!.totalUsd >= pts[0]!.totalUsd;
  return (
    <div style={{ marginTop: '0.6rem' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block' }}>
        <path d={d} fill="none" stroke={up ? 'var(--tier-low)' : 'var(--tier-high)'} strokeWidth={1.8} strokeLinejoin="round" />
      </svg>
      <p style={{ margin: '0.15rem 0 0', fontSize: '0.6rem', color: 'var(--text-dim)' }}>
        paper equity · {pts.length} recorded points · now {usd(pts[pts.length - 1]!.totalUsd)}
      </p>
    </div>
  );
}

const EVENT_ICON: Record<string, string> = {
  paper_trade: '⇄',
  paper_guardrail: '⛨',
  paper_profit: '▲',
  paper_run: '·',
};

/**
 * Bot tab — watch the paper automation think and act: status, the live decision
 * pipeline (read → pick → size → guardrails → act), the dry-run of its next
 * move, the cooldown clock, and the activity trail. Pure observability; the
 * bot itself never gains abilities here, and LIVE stays hard-disabled.
 */
export function BotPanel() {
  const [view, setView] = useState<BotView | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [setupOpen, setSetupOpen] = useState(false);
  const offeredRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      void window.kokincrypto.getBotView().then((v) => {
        if (!alive) return;
        setView(v);
        // First visit with a book but no targets → offer the setup once.
        if (!offeredSetupThisSession && !offeredRef.current && v.planSource && !v.exposure) {
          offeredSetupThisSession = true;
          offeredRef.current = true;
          setSetupOpen(true);
        }
      });
    };
    tick();
    const poll = setInterval(tick, 30_000);
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, []);

  const refresh = () => void window.kokincrypto.getBotView().then(setView);

  const status = useMemo(() => {
    if (!view) return { label: 'LOADING…', color: 'var(--text-dim)' };
    if (view.state.killed) return { label: '■ HALTED — kill switch', color: 'var(--tier-high)' };
    if (view.armed && view.monitorEnabled) return { label: '◆ RUNNING · PAPER', color: 'var(--tier-medium)' };
    if (view.armed) return { label: '◆ ARMED · monitor off', color: 'var(--tier-medium)' };
    return { label: '○ TRACKING ONLY', color: 'var(--text-dim)' };
  }, [view]);

  const running = view?.state.resolvedStrategy ?? null;
  const runningLabel = running ? STRAT_LABEL[running] ?? running : '—';

  const { mood, line } = useMemo((): { mood: BotMood; line: string } => {
    if (!view) return { mood: 'sleeping', line: 'Booting up…' };
    if (view.state.killed) return { mood: 'halted', line: 'Kill switch is on — I touch nothing until you say so.' };
    if (!view.armed) return { mood: 'sleeping', line: 'Zzz… arm Auto · Paper up top and I’ll get to work. (Paper money only, promise.)' };
    if (view.planSource && !view.exposure)
      return { mood: 'watching', line: 'I’m awake but I have no target mix to manage — give me targets and watch me go.' };
    if (view.plan?.wouldTrade)
      return { mood: 'working', line: `Trades queued! ${view.plan.legs.length} simulated move${view.plan.legs.length === 1 ? '' : 's'} lined up for the next cycle.` };
    return { mood: 'watching', line: `All quiet — the book is on target, so the smart move is no move. Running ${runningLabel}.` };
  }, [view, runningLabel]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <span className="eyebrow">BOT</span>
        <h1 style={{ margin: '0.2rem 0 0' }}>Watch the bot work.</h1>
      </div>

      {/* Status hero */}
      <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
        <div style={{ marginBottom: '0.8rem' }}>
          <BotBuddy mood={mood} line={line} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 800, letterSpacing: '0.04em', color: status.color }}>{status.label}</span>
          <InfoHint id="botTab" />
          {view && (
            <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {view.nextRunAt !== null
                ? `next run ${countdown(view.nextRunAt - nowMs)}`
                : 'no runs scheduled — arm Auto · Paper (top bar) and enable paper notices'}
            </span>
          )}
        </div>
        {view && (
          <p style={{ margin: '0.55rem 0 0', fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Strategy: <strong style={{ color: 'var(--accent)' }}>{view.state.strategy === 'auto' ? `✦ Auto → ${runningLabel}` : runningLabel}</strong>
            {view.state.pickReason ? ` — ${view.state.pickReason}` : ''}
          </p>
        )}
        <p style={{ margin: '0.45rem 0 0', fontSize: '0.62rem', color: 'var(--text-dim)' }}>
          Everything below is SIMULATED — paper money, no real orders. LIVE execution does not exist in this build.
        </p>
      </div>

      {/* Decision pipeline */}
      {view && (
        <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
          <span className="eyebrow">Decision loop · every {Math.round(view.cooldownMs / 60_000)} min when armed</span>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', marginTop: '0.7rem', alignItems: 'stretch' }}>
            <Stage n={1} title="Read market" active={running !== null}>
              {view.planSource
                ? `Pricing the ${view.planSource === 'paper' ? 'paper wallet' : 'real portfolio (what-if)'} live.`
                : 'Waiting for holdings to price.'}
            </Stage>
            <Stage n={2} title="Pick strategy" active={running !== null}>
              {view.state.strategy === 'auto' ? `Auto picked ${runningLabel} from the scoreboard.` : `${runningLabel} (your manual pick).`}
            </Stage>
            <Stage n={3} title="Size targets" active={view.exposure !== null}>
              {!view.exposure && view.planSource ? (
                <>
                  No allocation targets saved.{' '}
                  <button
                    onClick={() => setSetupOpen(true)}
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--border-bright)', borderRadius: '0.4rem', padding: '0.15rem 0.5rem', fontSize: '0.66rem', fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    Let the bot choose →
                  </button>
                </>
              ) : view.exposure ? (
                <>
                  <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', border: '1px solid var(--border)', margin: '0.15rem 0 0.35rem' }}>
                    <span style={{ width: `${view.exposure.investedPct}%`, background: 'var(--accent)' }} />
                    <span style={{ flex: 1, background: 'var(--surface-2)' }} />
                  </div>
                  {view.exposure.investedPct.toFixed(0)}% invested · {view.exposure.cashPct.toFixed(0)}% cash
                  {view.targets.length > 0 && (
                    <div style={{ marginTop: '0.3rem', fontSize: '0.62rem', color: 'var(--text-muted)' }}>
                      {view.targets.map((t) => `${t.symbol} ${t.weightPct.toFixed(0)}%`).join(' · ')}
                    </div>
                  )}
                </>
              ) : (
                'Waiting for data.'
              )}
            </Stage>
            <Stage n={4} title="Guardrails" active={view.plan !== null}>
              {view.plan ? (
                view.plan.skipped.length > 0 || view.plan.warnings.length > 0 ? (
                  <>
                    {view.plan.skipped.length} trade{view.plan.skipped.length === 1 ? '' : 's'} blocked
                    {view.plan.warnings[0] ? ` — ${view.plan.warnings[0]}` : ''}
                  </>
                ) : (
                  'All checks pass (min size, cost cap, turnover cap, trade cap).'
                )
              ) : (
                'Nothing to check yet.'
              )}
            </Stage>
            <Stage n={5} title="Act (paper)" active={view.plan?.wouldTrade ?? false}>
              {view.plan?.wouldTrade
                ? `${view.plan.legs.length} simulated trade${view.plan.legs.length === 1 ? '' : 's'} queued · ~${usd(view.plan.estCostUsd)} est. cost`
                : 'On target — the bot would hold.'}
            </Stage>
          </div>

          {view.plan && view.plan.legs.length > 0 && (
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.7rem' }}>
              {view.plan.legs.map((leg, i) => (
                <span
                  key={i}
                  style={{
                    fontSize: '0.68rem',
                    fontVariantNumeric: 'tabular-nums',
                    padding: '0.25rem 0.5rem',
                    borderRadius: '0.45rem',
                    background: 'var(--surface-2)',
                    border: `1px solid ${leg.side === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)'}`,
                    color: 'var(--text)',
                  }}
                >
                  {leg.side.toUpperCase()} {usd(leg.amountUsd)} {leg.symbol}
                </span>
              ))}
            </div>
          )}
          <p style={{ margin: '0.6rem 0 0', fontSize: '0.6rem', color: 'var(--text-dim)' }}>
            This is a live dry-run of the bot’s next decision — recomputed as prices move; nothing shown here has been executed.
          </p>
        </div>
      )}

      <TargetSetupModal open={setupOpen} onClose={() => setSetupOpen(false)} onSaved={refresh} />

      {/* Equity + activity */}
      {view && (
        <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
          <span className="eyebrow">What it has done</span>
          <EquitySpark view={view} />
          {view.events.length === 0 ? (
            <p style={{ margin: '0.7rem 0 0', fontSize: '0.74rem', color: 'var(--text-dim)' }}>
              No recorded activity yet — arm Auto · Paper and give it a cycle or two.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.7rem' }}>
              {view.events.map((e) => (
                <div key={e.id} style={{ display: 'flex', gap: '0.55rem', alignItems: 'baseline' }}>
                  <span style={{ width: 14, flexShrink: 0, color: 'var(--text-dim)', fontSize: '0.75rem' }}>{EVENT_ICON[e.kind] ?? '·'}</span>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 650 }}>{e.title}</span>
                    <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)', marginLeft: '0.5rem' }}>
                      {new Date(e.at).toLocaleString()}
                    </span>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{e.body}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
