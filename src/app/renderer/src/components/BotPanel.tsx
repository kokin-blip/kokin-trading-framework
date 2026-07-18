import { useEffect, useMemo, useRef, useState } from 'react';
import { InfoHint } from './InfoHint';
import { TargetSetupModal } from './TargetSetupModal';
import { BotBuddy, botMoodFor, type BotMood } from './BotBuddy';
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

function signedPct(n: number | null, dp = 1): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}

function readinessLabel(status: string | null | undefined): string {
  if (status === 'clears_paper_gate') return 'Clears paper gate';
  if (status === 'watching') return 'Watching';
  return 'Not ready';
}

function readinessColor(status: string | null | undefined): string {
  if (status === 'clears_paper_gate') return 'var(--tier-low)';
  if (status === 'watching') return 'var(--tier-medium)';
  return 'var(--tier-high)';
}

function riskStageLabel(stage: string | null | undefined): string {
  if (stage === 'hard_stop') return 'Hard stop';
  if (stage === 'defense') return 'Defense';
  if (stage === 'caution') return 'Caution';
  return 'Normal';
}

function countdown(ms: number): string {
  if (ms <= 0) return 'due now';
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (m >= 60 * 24) return `${Math.floor(m / (60 * 24))}d ${Math.floor((m % (60 * 24)) / 60)}h`;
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
  const [budgetInput, setBudgetInput] = useState(100);
  const [fundingSource, setFundingSource] = useState<'usdc_balance' | 'debit_card'>('usdc_balance');
  const [granting, setGranting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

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

  async function copySummary() {
    if (!view) return;
    const lines = [
      `kokincrypto bot summary (${new Date(view.asOf).toLocaleString()})`,
      `status: ${status.label}`,
      `strategy: ${view.state.strategy === 'auto' ? `Auto -> ${runningLabel}` : runningLabel}`,
      `reason: ${view.state.pickReason ?? 'none'}`,
      `monitor: ${view.monitorEnabled ? 'on' : 'off'}`,
      `armed: ${view.armed ? 'yes' : 'no'}`,
      `killSwitch: ${view.state.killed ? 'on' : 'off'}`,
      `managedBudget: ${view.managedBudget ? usd(view.managedBudget.amountUsd) : 'none'}`,
      `dryPowder: ${usd(view.dryPowderUsd)}`,
      `realReadiness: ${readinessLabel(view.realReadiness?.status)}`,
      `netEdgeAfterCosts: ${signedPct(view.realReadiness?.netEdgeAfterCostsPct ?? null)}`,
      `annualCostDrag: ${signedPct(view.realReadiness?.annualCostDragPct ?? null)}`,
      `blockedByProfitability: ${view.plan?.blockedByProfitability ?? 0}`,
      `liveTrading: disabled`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setMsg('Bot summary copied.');
    } catch {
      setMsg(lines);
    }
  }

  const status = useMemo(() => {
    if (!view) return { label: 'LOADING…', color: 'var(--text-dim)' };
    if (view.state.killed) return { label: '■ HALTED — kill switch', color: 'var(--tier-high)' };
    if (view.armed && view.monitorEnabled) return { label: '◆ RUNNING · PAPER', color: 'var(--tier-medium)' };
    if (view.armed) return { label: '◆ ARMED · monitor off', color: 'var(--tier-medium)' };
    return { label: '○ TRACKING ONLY', color: 'var(--text-dim)' };
  }, [view]);

  const running = view?.state.resolvedStrategy ?? null;
  const runningLabel = running ? STRAT_LABEL[running] ?? running : '—';

  const { mood, line } = useMemo((): { mood: BotMood; line: string } => botMoodFor(view, runningLabel), [view, runningLabel]);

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
          <button className="btn-ghost" disabled={!view} onClick={() => void copySummary()}>
            Copy summary
          </button>
          <button className="btn-ghost" onClick={refresh}>
            Refresh
          </button>
          {view && (
            <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {view.nextRunAt !== null
                ? `next trade window ${countdown(view.nextRunAt - nowMs)}`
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
        {msg && <p style={{ margin: '0.35rem 0 0', fontSize: '0.7rem', color: 'var(--accent)', whiteSpace: 'pre-wrap' }}>{msg}</p>}
      </div>

      {view && (
        <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
          <span className="eyebrow">Real-readiness · paper only</span>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
            <div style={{ flex: '1 1 160px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Status</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: readinessColor(view.realReadiness?.status) }}>
                {readinessLabel(view.realReadiness?.status)}
              </div>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Net edge after costs</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{signedPct(view.realReadiness?.netEdgeAfterCostsPct ?? null)}</div>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Annual cost drag</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{signedPct(view.realReadiness?.annualCostDragPct ?? null)}</div>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Forward paper days</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{view.realReadiness?.forwardPaperDays ?? 0}</div>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Eligible decisions</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{view.realReadiness?.forwardPaperDecisions ?? 0}</div>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Paper fills</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{view.realReadiness?.forwardPaperFills ?? 0}</div>
            </div>
            <div style={{ flex: '1 1 170px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Trades blocked by edge &lt; costs</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{view.plan?.blockedByProfitability ?? 0}</div>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Expected shortfall</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{view.realReadiness ? signedPct(-view.realReadiness.expectedShortfallPct) : '—'}</div>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Drawdown state</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 750 }}>{riskStageLabel(view.realReadiness?.drawdownState)}</div>
            </div>
          </div>
          <p style={{ margin: '0.55rem 0 0', fontSize: '0.62rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Readiness requires forward paper days, eligible decisions, and actual paper fills recorded after this gate starts; retuned historical backtests can only move it to watching.
          </p>
          {view.realReadiness?.summary && (
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.68rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {view.realReadiness.summary}
            </p>
          )}
        </div>
      )}

      {/* Managed budget — explicit consent, paper only */}
      {view && (
        <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
            <span className="eyebrow">Managed budget · explicit grant</span>
            <InfoHint id="managedBudget" />
          </div>
          {view.managedBudget ? (
            <div style={{ marginTop: '0.6rem' }}>
              <p style={{ margin: 0, fontSize: '0.78rem' }}>
                You granted <strong>{usd(view.managedBudget.amountUsd)}</strong> · funding preference:{' '}
                <strong>{view.managedBudget.fundingSource === 'debit_card' ? 'debit card (~3–4%/purchase)' : 'USDC balance (~0.6%/trade)'}</strong>{' '}
                · <span style={{ color: 'var(--tier-medium)' }}>PAPER</span> · {new Date(view.managedBudget.grantedAt).toLocaleDateString()}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                <a
                  href="https://www.coinbase.com/price"
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: '0.68rem', color: 'var(--accent)', border: '1px solid var(--border-bright)', borderRadius: '0.45rem', padding: '0.25rem 0.6rem', textDecoration: 'none' }}
                >
                  Fund on Coinbase ↗
                </a>
                <button
                  onClick={() => void window.kokincrypto.setManagedBudget(null).then(setView)}
                  style={{ background: 'transparent', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.25rem 0.6rem', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.68rem' }}
                >
                  Revoke
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: '0.6rem' }}>
              {view.recommendedBudgetUsd !== null && (
                <div style={{ marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--accent)', fontWeight: 650 }}>
                    ✦ Recommended: {usd(view.recommendedBudgetUsd)}
                  </span>
                  <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>
                    — the profit your bot's latest froth-trim locked in (paper). Granting only house money keeps principal untouched.
                  </span>
                  <button
                    onClick={() => setBudgetInput(Math.max(1, Math.round(view.recommendedBudgetUsd!)))}
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--border-bright)', borderRadius: '0.4rem', padding: '0.15rem 0.5rem', fontSize: '0.64rem', fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    Use
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Let the bot manage</span>
                <input
                  type="number"
                  min={10}
                  step={25}
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(Math.max(0, Number(e.target.value) || 0))}
                  style={{ width: 90, textAlign: 'right', background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.3rem 0.5rem', fontFamily: 'inherit', fontSize: '0.78rem' }}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>USD, funded from</span>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                {(
                  [
                    { key: 'usdc_balance' as const, label: 'USDC balance', fee: 0.006, note: 'recommended · ~0.6%/trade' },
                    { key: 'debit_card' as const, label: 'Debit card', fee: 0.035, note: '~3–4% fee per purchase' },
                  ]
                ).map((o) => (
                  <button
                    key={o.key}
                    onClick={() => setFundingSource(o.key)}
                    style={{
                      textAlign: 'left',
                      background: fundingSource === o.key ? 'var(--surface-2)' : 'transparent',
                      border: `1px solid ${fundingSource === o.key ? 'var(--accent)' : 'var(--border)'}`,
                      borderRadius: '0.55rem',
                      padding: '0.45rem 0.7rem',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      color: 'var(--text)',
                    }}
                  >
                    <div style={{ fontSize: '0.74rem', fontWeight: 700 }}>{o.label}</div>
                    <div style={{ fontSize: '0.62rem', color: o.key === 'debit_card' ? 'var(--tier-high)' : 'var(--text-dim)' }}>
                      {o.note} · ≈ {usd(budgetInput * o.fee)} on {usd(budgetInput)}
                    </div>
                  </button>
                ))}
                <button
                  className="btn-primary"
                  disabled={granting || budgetInput <= 0}
                  onClick={() => {
                    setGranting(true);
                    void window.kokincrypto
                      .setManagedBudget({ amountUsd: budgetInput, fundingSource })
                      .then(setView)
                      .finally(() => setGranting(false));
                  }}
                >
                  {granting ? 'Granting…' : 'Grant (paper)'}
                </button>
              </div>
            </div>
          )}
          <p style={{ margin: '0.55rem 0 0', fontSize: '0.6rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Granting records a paper-only budget consent — it does not fund, seed, or resize the isolated Paper wallet. Use the Paper tab allocator
            when you want Paper capital. No real money moves, ever, and live stays disabled until the evidence gate is fully met.
          </p>
        </div>
      )}

      {/* Decision pipeline */}
      {view && (
        <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
          <span className="eyebrow">
            Decision loop · trades every {Math.round(view.cooldownMs / 86_400_000)} days (the tested cadence) · monitors every few minutes
          </span>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', marginTop: '0.7rem', alignItems: 'stretch' }}>
            <Stage n={1} title="Read market" active={running !== null}>
              {view.planSource
                ? 'Pricing the isolated paper wallet live.'
                : 'Waiting for paper wallet funding.'}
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
                  {view.dryPowderUsd > 0 && (
                    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      + {usd(view.dryPowderUsd)} USDC dry powder — redeployed on the tested re-entry (trend resuming / vol normalizing), not dip guesses.
                    </div>
                  )}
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
                    {view.plan.blockedByProfitability > 0 ? ` · ${view.plan.blockedByProfitability} edge/cost` : ''}
                    {view.plan.riskState.stage !== 'normal' ? ` · risk ${riskStageLabel(view.plan.riskState.stage).toLowerCase()}` : ''}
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

          {view.plan && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '0.55rem', marginTop: '0.7rem', fontSize: '0.68rem' }}>
              <div style={{ padding: '0.45rem 0.55rem', border: '1px solid var(--border)', borderRadius: '0.5rem' }}>
                <div style={{ color: 'var(--text-dim)' }}>Risk stage</div>
                <strong>{riskStageLabel(view.plan.riskState.stage)}</strong>
              </div>
              <div style={{ padding: '0.45rem 0.55rem', border: '1px solid var(--border)', borderRadius: '0.5rem' }}>
                <div style={{ color: 'var(--text-dim)' }}>Max gross exposure</div>
                <strong>{view.plan.riskState.maxGrossExposurePct.toFixed(0)}%</strong>
              </div>
              <div style={{ padding: '0.45rem 0.55rem', border: '1px solid var(--border)', borderRadius: '0.5rem' }}>
                <div style={{ color: 'var(--text-dim)' }}>Expected shortfall</div>
                <strong>{signedPct(-view.plan.riskState.expectedShortfallPct)}</strong>
              </div>
              <div style={{ padding: '0.45rem 0.55rem', border: '1px solid var(--border)', borderRadius: '0.5rem' }}>
                <div style={{ color: 'var(--text-dim)' }}>Market quality</div>
                <strong>{view.plan.marketQuality.stale ? 'Stale' : `${(view.plan.marketQuality.liquidityScore * 100).toFixed(0)}%`}</strong>
              </div>
              <div style={{ padding: '0.45rem 0.55rem', border: '1px solid var(--border)', borderRadius: '0.5rem' }}>
                <div style={{ color: 'var(--text-dim)' }}>Spread + slippage</div>
                <strong>{(view.plan.marketQuality.spreadBps + view.plan.marketQuality.slippageBps + view.plan.marketQuality.impactBps).toFixed(0)} bps</strong>
              </div>
            </div>
          )}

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
          {view.plan && view.plan.skipped.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.65rem' }}>
              {view.plan.skipped.slice(0, 5).map((s, i) => (
                <div key={`${s.symbol}-${s.side}-${i}`} style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                  {s.side.toUpperCase()} {s.symbol}: {s.reason}
                </div>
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
