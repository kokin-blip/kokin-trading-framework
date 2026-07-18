import { useEffect, useState } from 'react';
import type {
  SimulationLabView,
  SimulationLabCostShock,
  SimulationLabAccountSize,
  SimulationLabScenario,
  SimulationCheckStatus,
  KokibotCrewReport,
  KokibotSubBotReport,
  KokibotWorkerProposal,
  ResearchInboxView,
  ResearchHypothesis,
  ResearchTestResult,
  ResearchSource,
  CoinGeckoConnectionStatus,
  ResearchRunView,
  ResearchMatrixResult,
  ResearchJobView,
} from '../../../ipc-types';

type LabPanelView = 'checks' | 'proposals' | 'research' | 'multi_cycle' | 'simulation';
type ProposalFilter = 'all' | 'auto' | 'manual' | 'watch' | 'low' | 'applied';
type CrewPendingState = {
  refreshingCrew: boolean;
  runningWorkers: boolean;
  applyingProposals: boolean;
  togglingController: boolean;
  togglingWorkers: boolean;
  togglingAutoApply: boolean;
};

const LAB_TABS: Array<{ id: LabPanelView; label: string }> = [
  { id: 'checks', label: 'Lab Checks' },
  { id: 'proposals', label: 'Worker Proposals' },
  { id: 'research', label: 'Research Inbox' },
  { id: 'multi_cycle', label: 'Multi-cycle' },
  { id: 'simulation', label: 'Simulation Details' },
];

const PROPOSAL_FILTERS: Array<{ id: ProposalFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'auto', label: 'Auto-eligible' },
  { id: 'manual', label: 'Manual eligible' },
  { id: 'watch', label: 'Watch-only' },
  { id: 'low', label: 'Low confidence' },
  { id: 'applied', label: 'Applied' },
];

const WORKER_LABEL: Record<KokibotWorkerProposal['workerId'], string> = {
  cost: 'Cost Bot',
  tax: 'Tax Bot',
  risk: 'Risk Bot',
  regime: 'Regime Bot',
  mistake: 'Mistake Bot',
  simulation: 'Simulation Bot',
  controller: 'Controller',
};

function pct(n: number | null | undefined, dp = 1): string {
  if (n === null || n === undefined) return '-';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}

function usd(n: number, dp = 0): string {
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: dp })}`;
}

function statusLabel(status: string): string {
  if (status === 'passes') return 'Passes';
  if (status === 'passes_with_warnings') return 'Passes with warnings';
  if (status === 'pass') return 'Pass';
  if (status === 'warn') return 'Warn';
  if (status === 'fail' || status === 'fails') return 'Fails';
  return 'Skipped';
}

function statusColor(status: string): string {
  if (status === 'passes' || status === 'pass') return 'var(--tier-low)';
  if (status === 'passes_with_warnings' || status === 'warn') return 'var(--tier-medium)';
  if (status === 'skipped') return 'var(--text-dim)';
  return 'var(--tier-high)';
}

function proposalStatusColor(status: KokibotWorkerProposal['status']): string {
  if (status === 'applied') return 'var(--tier-low)';
  if (status === 'queued') return 'var(--tier-medium)';
  if (status === 'blocked' || status === 'expired') return 'var(--tier-high)';
  return 'var(--text-dim)';
}

function timeText(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function patchRows(proposal: KokibotWorkerProposal): Array<{ label: string; value: string }> {
  const patch = proposal.suggestedPatch;
  if (!patch) return [];
  const rows: Array<{ label: string; value: string }> = [];
  if (patch.minTradeUsd !== undefined) rows.push({ label: 'minTradeUsd', value: usd(patch.minTradeUsd, 2) });
  if (patch.maxTurnoverPct !== undefined) rows.push({ label: 'maxTurnoverPct', value: pct(patch.maxTurnoverPct, 2) });
  if (patch.maxTrades !== undefined) rows.push({ label: 'maxTrades', value: String(patch.maxTrades) });
  if (patch.strategy !== undefined) rows.push({ label: 'strategy', value: patch.strategy });
  if (patch.note !== undefined) rows.push({ label: 'note', value: patch.note });
  return rows;
}

function filterProposals(proposals: KokibotWorkerProposal[], filter: ProposalFilter): KokibotWorkerProposal[] {
  if (filter === 'auto') return proposals.filter((proposal) => proposal.eligibility === 'auto_eligible');
  if (filter === 'manual') return proposals.filter((proposal) => proposal.eligibility === 'auto_eligible' || proposal.eligibility === 'manual_eligible' || proposal.eligibility === 'low_confidence');
  if (filter === 'watch') return proposals.filter((proposal) => proposal.eligibility === 'watch_only');
  if (filter === 'low') return proposals.filter((proposal) => proposal.eligibility === 'low_confidence');
  if (filter === 'applied') return proposals.filter((proposal) => proposal.eligibility === 'applied');
  return proposals;
}

function crewProposalSummary(crew: KokibotCrewReport): KokibotCrewReport['proposalSummary'] {
  const existing = (crew as KokibotCrewReport & { proposalSummary?: KokibotCrewReport['proposalSummary'] }).proposalSummary;
  if (existing) return existing;
  const queued = crew.proposals.filter((proposal) => proposal.status === 'queued');
  return {
    openTotal: crew.openProposalCount,
    autoEligibleQueued: queued.filter((proposal) => proposal.eligibility === 'auto_eligible').length,
    manualEligibleQueued: queued.filter((proposal) => proposal.suggestedPatch).length,
    watchOnlyQueued: queued.filter((proposal) => !proposal.suggestedPatch).length,
    lowConfidenceQueued: queued.filter((proposal) => proposal.eligibility === 'low_confidence').length,
    safetyBlockedQueued: queued.filter((proposal) => proposal.eligibility === 'safety_blocked').length,
    appliedTotal: crew.proposals.filter((proposal) => proposal.status === 'applied').length,
  };
}

function safeApplyStateText(crew: KokibotCrewReport | null): string | null {
  if (!crew) return null;
  const summary = crewProposalSummary(crew);
  if (!crew.experimental) return 'Safe proposal application is available only in kokincrypto Lab.';
  if (!crew.autonomyEnabled) return 'Enable controller before applying or auto-applying proposals.';
  if (summary.openTotal === 0) return 'No open worker proposals are queued.';
  if (!crew.canApplySafeProposals) return 'Apply requires paper mode, kill switch off, and at least one queued paper-safe patch.';
  return crew.controllerAutoApplyEnabled
    ? `Auto-apply can approve ${summary.autoEligibleQueued} proposal${summary.autoEligibleQueued === 1 ? '' : 's'}. ${summary.watchOnlyQueued} are watch-only and ${summary.lowConfidenceQueued} are below confidence threshold.`
    : `Manual apply can approve ${summary.manualEligibleQueued} safe paper patch${summary.manualEligibleQueued === 1 ? '' : 'es'}. ${summary.watchOnlyQueued} are watch-only.`;
}

function proposalReason(proposal: KokibotWorkerProposal): string {
  return proposal.eligibilityReason ?? (proposal.suggestedPatch ? 'Manual apply only' : 'Watch-only, no guardrail change');
}

function proposalActionMessage(report: KokibotCrewReport, previousApplied = 0): string {
  const summary = crewProposalSummary(report);
  const appliedNow = Math.max(0, summary.appliedTotal - previousApplied);
  return `Applied ${appliedNow} safe paper patch${appliedNow === 1 ? '' : 'es'}. Skipped ${summary.watchOnlyQueued} watch-only and ${summary.lowConfidenceQueued} low-confidence proposal${summary.lowConfidenceQueued === 1 ? '' : 's'}.`;
}

function Pill({ status }: { status: SimulationCheckStatus | SimulationLabView['status'] }) {
  return (
    <span
      style={{
        color: statusColor(status),
        border: `1px solid ${statusColor(status)}`,
        borderRadius: '0.45rem',
        padding: '0.12rem 0.42rem',
        fontSize: '0.62rem',
        fontWeight: 750,
        textTransform: 'uppercase',
      }}
    >
      {statusLabel(status)}
    </span>
  );
}

function Row({ left, right, note, status }: { left: string; right: string; note: string; status: SimulationCheckStatus }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 0.8fr) minmax(120px, 1fr) auto', gap: '0.75rem', alignItems: 'baseline', padding: '0.55rem 0', borderTop: '1px solid var(--border)' }}>
      <div style={{ fontSize: '0.74rem', fontWeight: 700 }}>{left}</div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{right}</div>
      <Pill status={status} />
      <div style={{ gridColumn: '1 / -1', fontSize: '0.66rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>{note}</div>
    </div>
  );
}

function CostShockRow({ shock }: { shock: SimulationLabCostShock }) {
  return (
    <Row
      left={`${shock.multiplier}x costs`}
      right={`${pct(shock.candidateReturnPct)} net / ${pct(shock.candidateEdgeVsPassivePct)} vs passive / ${pct(shock.annualCostDragPct)} drag`}
      note={shock.note}
      status={shock.status}
    />
  );
}

function AccountRow({ account }: { account: SimulationLabAccountSize }) {
  return (
    <Row
      left={usd(account.accountUsd)}
      right={`${usd(account.averageTradeUsd, 2)} avg move / ${usd(account.minUsefulTradeUsd)} floor`}
      note={account.note}
      status={account.status}
    />
  );
}

function ScenarioRow({ scenario }: { scenario: SimulationLabScenario }) {
  return (
    <Row
      left={scenario.kind}
      right={`${pct(scenario.candidateReturnPct)} candidate / ${pct(scenario.holdReturnPct)} hold / ${pct(scenario.passiveReturnPct)} passive`}
      note={`${scenario.note} Day ${scenario.startDay} to ${scenario.endDay}; candidate max drawdown ${pct(scenario.candidateMaxDrawdownPct)}.`}
      status={scenario.status}
    />
  );
}

function LabSegmentedControl({
  active,
  crew,
  inbox,
  onChange,
}: {
  active: LabPanelView;
  crew: KokibotCrewReport | null;
  inbox: ResearchInboxView | null;
  onChange: (view: LabPanelView) => void;
}) {
  const countFor = (id: LabPanelView) => {
    if (id === 'proposals') return crew?.openProposalCount ?? 0;
    if (id === 'research') return inbox?.hypotheses.length ?? 0;
    return null;
  };
  return (
    <div
      role="tablist"
      aria-label="Simulation Lab views"
      style={{
        display: 'flex',
        gap: '0.45rem',
        flexWrap: 'wrap',
        borderBottom: '1px solid var(--border)',
        paddingBottom: '0.7rem',
      }}
    >
      {LAB_TABS.map((tab) => {
        const selected = active === tab.id;
        const count = countFor(tab.id);
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={selected ? 'btn-primary' : 'btn-ghost'}
            onClick={() => onChange(tab.id)}
            style={{
              minHeight: 36,
              whiteSpace: 'nowrap',
            }}
          >
            {tab.label}{count !== null ? ` (${count})` : ''}
          </button>
        );
      })}
    </div>
  );
}

function CrewBotCard({ bot }: { bot: KokibotSubBotReport }) {
  const color =
    bot.status === 'ready'
      ? 'var(--tier-low)'
      : bot.status === 'actionable'
        ? 'var(--tier-medium)'
      : bot.status === 'warning'
        ? 'var(--tier-medium)'
        : bot.status === 'blocked'
          ? 'var(--tier-high)'
          : 'var(--text-muted)';
  return (
    <div className="glass-card" style={{ padding: '0.9rem 1rem', minHeight: 150 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>{bot.label}</div>
        <span style={{ fontSize: '0.62rem', color, fontWeight: 800, textTransform: 'uppercase' }}>{bot.status}</span>
      </div>
      <p style={{ margin: '0.65rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {bot.verdict}
      </p>
      <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap', marginTop: '0.8rem', fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        <span>Confidence {(bot.confidence * 100).toFixed(0)}%</span>
        <span>{bot.autonomousWorker ? 'Worker on' : 'Worker off'}</span>
        <span>{bot.proposalCount} proposal{bot.proposalCount === 1 ? '' : 's'}</span>
      </div>
      <div style={{ marginTop: '0.65rem', fontSize: '0.66rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
        Next: {bot.nextAction}
      </div>
      {bot.lastCheckedAt && (
        <div style={{ marginTop: '0.35rem', fontSize: '0.62rem', color: 'var(--text-dim)' }}>
          Checked {new Date(bot.lastCheckedAt).toLocaleTimeString()}
        </div>
      )}
      {bot.activeProposal && (
        <div style={{ marginTop: '0.55rem', fontSize: '0.62rem', color: bot.activeProposal.status === 'applied' ? 'var(--tier-low)' : 'var(--accent)', lineHeight: 1.4 }}>
          {bot.activeProposal.status}: {bot.activeProposal.title}
        </div>
      )}
      {bot.latestLesson && (
        <div style={{ marginTop: '0.65rem', fontSize: '0.64rem', color: 'var(--text-dim)', lineHeight: 1.4 }}>
          {bot.latestLesson}
        </div>
      )}
    </div>
  );
}

function ProposalTag({ children, color }: { children: string; color?: string | undefined }) {
  return (
    <span
      style={{
        border: `1px solid ${color ?? 'var(--border)'}`,
        color: color ?? 'var(--text-dim)',
        borderRadius: '0.45rem',
        padding: '0.12rem 0.4rem',
        fontSize: '0.62rem',
        fontWeight: 750,
        textTransform: 'uppercase',
      }}
    >
      {children}
    </span>
  );
}

function WorkerProposalRow({ proposal }: { proposal: KokibotWorkerProposal }) {
  const rows = patchRows(proposal);
  const statusColorValue = proposalStatusColor(proposal.status);
  const isPatch = rows.length > 0;
  return (
    <div style={{ borderTop: '1px solid var(--border)', padding: '0.85rem 0', display: 'grid', gap: '0.55rem' }}>
      <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 800 }}>
              {WORKER_LABEL[proposal.workerId]}
            </span>
            <ProposalTag color={statusColorValue}>{proposal.status}</ProposalTag>
            <ProposalTag>{isPatch ? 'paper-safe patch' : 'watch-only'}</ProposalTag>
            <ProposalTag color={proposal.eligibility === 'auto_eligible' || proposal.eligibility === 'applied' ? 'var(--tier-low)' : proposal.eligibility === 'low_confidence' ? 'var(--tier-medium)' : undefined}>
              {proposalReason(proposal)}
            </ProposalTag>
          </div>
          <h3 style={{ margin: '0.35rem 0 0', fontSize: '0.9rem', lineHeight: 1.25 }}>{proposal.title}</h3>
        </div>
        <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textAlign: 'right', lineHeight: 1.45 }}>
          <div>Confidence {(proposal.confidence * 100).toFixed(0)}%</div>
          {proposal.autoApplyScore !== undefined && <div>Auto score {(proposal.autoApplyScore * 100).toFixed(0)}%</div>}
          <div>Expires {timeText(proposal.expiresAt)}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        <ProposalTag>{proposal.type.replaceAll('_', ' ')}</ProposalTag>
        <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)', alignSelf: 'center' }}>
          Created {timeText(proposal.createdAt)}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {proposal.rationale}
      </p>
      {isPatch ? (
        <div style={{ display: 'grid', gap: '0.45rem' }}>
          <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
            Proposed values only. The Controller may apply these to paper guardrails when Lab autonomy is enabled, paper mode is active, and the kill switch is off.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.45rem' }}>
            {rows.map((row) => (
              <div key={row.label} style={{ border: '1px solid var(--border)', borderRadius: '0.55rem', padding: '0.5rem 0.6rem' }}>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-dim)', textTransform: 'uppercase', fontWeight: 800 }}>{row.label}</div>
                <div style={{ marginTop: '0.2rem', fontSize: '0.75rem', color: 'var(--text)', lineHeight: 1.35, overflowWrap: 'anywhere' }}>
                  {row.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
          Watch-only proposal. It can request observation, validation, or more forward paper days, but it does not alter paper guardrails, readiness, or live trading.
        </div>
      )}
    </div>
  );
}

function WorkerProposalsPanel({
  crew,
  pending,
  message,
  workerCheckSlow,
  onRefresh,
  onRunWorkers,
  onApplyProposals,
  onControllerAutoApply,
}: {
  crew: KokibotCrewReport | null;
  pending: CrewPendingState;
  message: string | null;
  workerCheckSlow: boolean;
  onRefresh: () => void;
  onRunWorkers: () => void;
  onApplyProposals: () => void;
  onControllerAutoApply: (enabled: boolean) => void;
}) {
  const [filter, setFilter] = useState<ProposalFilter>('all');
  const proposals = crew?.proposals ?? [];
  const visible = filterProposals(proposals, filter);
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Worker Proposals</span>
          <h2 style={{ margin: '0.2rem 0 0', fontSize: '1rem' }}>Queued Kokibot recommendations</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" onClick={onRefresh} disabled={pending.refreshingCrew}>
            {pending.refreshingCrew ? 'Refreshing...' : 'Refresh crew'}
          </button>
          <button className="btn-ghost" onClick={onRunWorkers} disabled={!crew?.experimental || pending.runningWorkers}>
            {pending.runningWorkers ? 'Checking...' : 'Run worker checks'}
          </button>
          <button
            className="btn-ghost"
            onClick={onApplyProposals}
            disabled={!crew?.experimental || !crew.canApplySafeProposals || crew.openProposalCount === 0 || pending.applyingProposals}
            title={crew?.canApplySafeProposals ? 'Apply defensive paper-only proposals' : 'Requires Lab autonomy, paper mode, and kill switch off'}
          >
            {pending.applyingProposals ? 'Applying...' : 'Apply safe proposals'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => onControllerAutoApply(!(crew?.controllerAutoApplyEnabled ?? false))}
            disabled={!crew?.experimental || !crew.autonomyEnabled || pending.togglingAutoApply}
            title={crew?.autonomyEnabled ? 'Let the Controller auto-apply high-confidence safe paper proposals' : 'Requires Lab autonomy first'}
          >
            {pending.togglingAutoApply ? (crew?.controllerAutoApplyEnabled ? 'Disabling...' : 'Enabling...') : crew?.controllerAutoApplyEnabled ? 'Disable auto-apply' : 'Enable auto-apply'}
          </button>
        </div>
      </div>
      <p style={{ margin: '0.65rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Workers recommend and queue actions. Only the Controller can apply conservative paper-only guardrail reductions through the safe proposal path or high-confidence auto-apply.
      </p>
      {safeApplyStateText(crew) && (
        <p style={{ margin: '0.45rem 0 0', fontSize: '0.68rem', color: crew?.canApplySafeProposals || crew?.controllerAutoApplyEnabled ? 'var(--accent)' : 'var(--text-dim)', lineHeight: 1.45 }}>
          {safeApplyStateText(crew)}
        </p>
      )}
      {workerCheckSlow && (
        <p style={{ margin: '0.45rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
          Still checking worker telemetry. Other Lab controls stay available.
        </p>
      )}
      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.85rem' }}>
        {PROPOSAL_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? 'btn-primary' : 'btn-ghost'}
            onClick={() => setFilter(item.id)}
            style={{ minHeight: 34 }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {message && <p style={{ margin: '0.65rem 0 0', color: 'var(--tier-high)', fontSize: '0.72rem' }}>{message}</p>}
      {!crew ? (
        <p style={{ margin: '0.9rem 0 0', color: message ? 'var(--tier-high)' : 'var(--text-dim)', fontSize: '0.74rem' }}>
          {message ?? 'Crew report is loading.'}
        </p>
      ) : proposals.length === 0 ? (
        <p style={{ margin: '0.9rem 0 0', color: 'var(--text-dim)', fontSize: '0.74rem' }}>
          No proposals yet. Run worker checks.
        </p>
      ) : visible.length === 0 ? (
        <p style={{ margin: '0.9rem 0 0', color: 'var(--text-dim)', fontSize: '0.74rem' }}>
          No proposals match this filter.
        </p>
      ) : (
        <div style={{ marginTop: '0.85rem' }}>
          {visible.map((proposal) => <WorkerProposalRow key={proposal.id} proposal={proposal} />)}
        </div>
      )}
    </div>
  );
}

function CrewDashboard({
  crew,
  pending,
  message,
  workerCheckSlow,
  onRefresh,
  onRunWorkers,
  onApplyProposals,
  onAutonomy,
  onWorkers,
  onControllerAutoApply,
  onOpenProposals,
}: {
  crew: KokibotCrewReport | null;
  pending: CrewPendingState;
  message: string | null;
  workerCheckSlow: boolean;
  onRefresh: () => void;
  onRunWorkers: () => void;
  onApplyProposals: () => void;
  onAutonomy: (enabled: boolean) => void;
  onWorkers: (enabled: boolean) => void;
  onControllerAutoApply: (enabled: boolean) => void;
  onOpenProposals: () => void;
}) {
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Kokibot Crew</span>
          <h2 style={{ margin: '0.2rem 0 0', fontSize: '1rem' }}>Adaptive research workers</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" onClick={onRefresh} disabled={pending.refreshingCrew}>
            {pending.refreshingCrew ? 'Refreshing...' : 'Refresh crew'}
          </button>
          <button className="btn-ghost" onClick={onRunWorkers} disabled={!crew?.experimental || pending.runningWorkers}>
            {pending.runningWorkers ? 'Checking...' : 'Run worker checks'}
          </button>
          <button
            className="btn-ghost"
            onClick={onApplyProposals}
            disabled={!crew?.experimental || !crew.canApplySafeProposals || crew.openProposalCount === 0 || pending.applyingProposals}
            title={crew?.canApplySafeProposals ? 'Apply defensive paper-only proposals' : 'Requires Lab autonomy, paper mode, and kill switch off'}
          >
            {pending.applyingProposals ? 'Applying...' : 'Apply safe proposals'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => onAutonomy(!(crew?.autonomyEnabled ?? false))}
            disabled={!crew?.experimental || pending.togglingController}
            title={crew?.experimental ? 'Toggle paper-only adaptive controller' : 'Requires kokincrypto Lab build'}
          >
            {pending.togglingController ? (crew?.autonomyEnabled ? 'Disabling...' : 'Enabling...') : crew?.autonomyEnabled ? 'Disable controller' : 'Enable controller'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => onWorkers(!(crew?.autonomousWorkersEnabled ?? false))}
            disabled={!crew?.experimental || !crew.autonomyEnabled || pending.togglingWorkers}
            title={crew?.experimental ? 'Toggle autonomous worker proposals' : 'Requires kokincrypto Lab build'}
          >
            {pending.togglingWorkers ? (crew?.autonomousWorkersEnabled ? 'Disabling...' : 'Enabling...') : crew?.autonomousWorkersEnabled ? 'Disable workers' : 'Enable workers'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => onControllerAutoApply(!(crew?.controllerAutoApplyEnabled ?? false))}
            disabled={!crew?.experimental || !crew.autonomyEnabled || pending.togglingAutoApply}
            title={crew?.autonomyEnabled ? 'Let the Controller auto-apply high-confidence safe paper proposals' : 'Requires Lab autonomy first'}
          >
            {pending.togglingAutoApply ? (crew?.controllerAutoApplyEnabled ? 'Disabling...' : 'Enabling...') : crew?.controllerAutoApplyEnabled ? 'Disable auto-apply' : 'Enable auto-apply'}
          </button>
        </div>
      </div>
      {crew ? (
        <>
          <p style={{ margin: '0.65rem 0 0', fontSize: '0.78rem', color: 'var(--text)', lineHeight: 1.5 }}>
            {crew.summary}
          </p>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.8rem' }}>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Build channel</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crew.buildChannel}</div>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Decisions tracked</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crew.decisionsTracked}</div>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Outcomes reviewed</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crew.outcomesReviewed}</div>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Active lessons</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crew.lessons.length}</div>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={onOpenProposals}
              style={{
                flex: '1 1 150px',
                textAlign: 'left',
                padding: '0.45rem 0.6rem',
                minHeight: 58,
              }}
              title="Open Worker Proposals"
            >
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Auto-eligible</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crewProposalSummary(crew).autoEligibleQueued}</div>
            </button>
            <button type="button" className="btn-ghost" onClick={onOpenProposals} style={{ flex: '1 1 150px', textAlign: 'left', padding: '0.45rem 0.6rem', minHeight: 58 }} title="Open Worker Proposals">
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Watch-only</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crewProposalSummary(crew).watchOnlyQueued}</div>
            </button>
            <button type="button" className="btn-ghost" onClick={onOpenProposals} style={{ flex: '1 1 150px', textAlign: 'left', padding: '0.45rem 0.6rem', minHeight: 58 }} title="Open Worker Proposals">
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Low confidence</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crewProposalSummary(crew).lowConfidenceQueued}</div>
            </button>
            <button type="button" className="btn-ghost" onClick={onOpenProposals} style={{ flex: '1 1 150px', textAlign: 'left', padding: '0.45rem 0.6rem', minHeight: 58 }} title="Open Worker Proposals">
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Applied</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crewProposalSummary(crew).appliedTotal}</div>
            </button>
            <div style={{ flex: '1 1 150px' }}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Controller auto-apply</div>
              <div style={{ fontSize: '1rem', fontWeight: 800 }}>{crew.controllerAutoApplyEnabled ? 'On' : 'Off'}</div>
            </div>
          </div>
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.64rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Adaptive changes are bounded, paper-only, and cannot advance real-readiness from simulations alone.
          </p>
          {safeApplyStateText(crew) && (
            <p style={{ margin: '0.45rem 0 0', fontSize: '0.68rem', color: crew.canApplySafeProposals || crew.controllerAutoApplyEnabled ? 'var(--accent)' : 'var(--text-dim)', lineHeight: 1.45 }}>
              {safeApplyStateText(crew)}
            </p>
          )}
          {workerCheckSlow && (
            <p style={{ margin: '0.45rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
              Still checking worker telemetry. Other Lab controls stay available.
            </p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.8rem', marginTop: '1rem' }}>
            {crew.subBots.map((bot) => <CrewBotCard key={bot.id} bot={bot} />)}
          </div>
        </>
      ) : (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.78rem', color: message ? 'var(--tier-high)' : 'var(--text-dim)' }}>
          {message ?? 'Crew report is loading.'}
        </p>
      )}
    </div>
  );
}

function resultFor(inbox: ResearchInboxView | null, hypothesisId: string): ResearchTestResult | null {
  return inbox?.results.find((r) => r.hypothesisId === hypothesisId) ?? null;
}

function HypothesisCard({
  hypothesis,
  result,
  loading,
  onValidate,
}: {
  hypothesis: ResearchHypothesis;
  result: ResearchTestResult | null;
  loading: boolean;
  onValidate: (id: string) => void;
}) {
  const supported = hypothesis.tags.includes('vol-filter');
  const color =
    hypothesis.status === 'validated'
      ? 'var(--tier-low)'
      : hypothesis.status === 'rejected_overfit'
        ? 'var(--tier-high)'
        : hypothesis.status === 'ready_to_test'
          ? 'var(--tier-medium)'
          : 'var(--text-muted)';
  return (
    <div className="glass-card" style={{ padding: '0.9rem 1rem', display: 'grid', gap: '0.65rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'start' }}>
        <div>
          <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>{hypothesis.title}</div>
          <div style={{ marginTop: '0.2rem', fontSize: '0.62rem', color, fontWeight: 800, textTransform: 'uppercase' }}>
            {hypothesis.status.replaceAll('_', ' ')}
          </div>
        </div>
        <button className="btn-ghost" onClick={() => onValidate(hypothesis.id)} disabled={!supported || loading}>
          {supported ? 'Run validation' : 'Queued'}
        </button>
      </div>
      <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.72rem', lineHeight: 1.45 }}>{hypothesis.excerpt}</p>
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        {hypothesis.tags.length === 0 ? (
          <span style={{ color: 'var(--text-dim)', fontSize: '0.64rem' }}>manual-review</span>
        ) : (
          hypothesis.tags.map((tag) => (
            <span key={tag} style={{ border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.12rem 0.38rem', fontSize: '0.62rem', color: 'var(--text-dim)' }}>
              {tag}
            </span>
          ))
        )}
      </div>
      {result && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.65rem', display: 'grid', gap: '0.35rem' }}>
          <div style={{ fontSize: '0.68rem', fontWeight: 800, color: result.outOfSampleVerdict === 'passed' ? 'var(--tier-low)' : result.outOfSampleVerdict === 'rejected_overfit' ? 'var(--tier-high)' : 'var(--tier-medium)' }}>
            {result.outOfSampleVerdict.replaceAll('_', ' ')}
          </div>
          <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
            Tuned {pct(result.tunedPeriod.edgePct)} edge / untouched {pct(result.untouchedPeriod.edgePct)} / cross-asset {pct(result.crossAsset.edgePct)} / 3x cost {pct(result.costShock.edgePct)}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{result.recommendation}</div>
        </div>
      )}
    </div>
  );
}

function ResearchInboxPanel({
  inbox,
  loading,
  message,
  onRefresh,
  onAdd,
  onValidate,
}: {
  inbox: ResearchInboxView | null;
  loading: boolean;
  message: string | null;
  onRefresh: () => void;
  onAdd: (source: ResearchSource, note: string, link: string) => void;
  onValidate: (id: string) => void;
}) {
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [source, setSource] = useState<ResearchSource>('screenshot');
  if (inbox && !inbox.labAvailable) return null;
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Research Inbox</span>
          <h2 style={{ margin: '0.2rem 0 0', fontSize: '1rem' }}>Turn Reddit/friend ideas into tests</h2>
        </div>
        <button className="btn-ghost" onClick={onRefresh} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh inbox'}</button>
      </div>
      <p style={{ margin: '0.65rem 0 0', fontSize: '0.72rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Manual intake is active. Reddit API ingestion stays disabled until approved credentials exist; research notes never trade or advance real-readiness.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '0.55rem', marginTop: '0.9rem', alignItems: 'start' }}>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Paste the takeaway, not usernames. Example: Vol filter improved signal, but test out-of-sample to avoid overfit."
          style={{
            minHeight: 82,
            resize: 'vertical',
            borderRadius: '0.6rem',
            border: '1px solid var(--border)',
            background: 'rgba(255,255,255,0.04)',
            color: 'var(--text)',
            padding: '0.65rem 0.75rem',
            font: 'inherit',
            fontSize: '0.76rem',
          }}
        />
        <div style={{ display: 'grid', gap: '0.45rem', minWidth: 170 }}>
          <select value={source} onChange={(e) => setSource(e.target.value as ResearchSource)} style={{ borderRadius: '0.55rem', border: '1px solid var(--border)', background: 'rgba(255,255,255,0.04)', color: 'var(--text)', padding: '0.55rem', font: 'inherit', fontSize: '0.72rem' }}>
            <option value="screenshot">Screenshot</option>
            <option value="manual_note">Manual note</option>
          </select>
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Optional link"
            style={{ borderRadius: '0.55rem', border: '1px solid var(--border)', background: 'rgba(255,255,255,0.04)', color: 'var(--text)', padding: '0.55rem', font: 'inherit', fontSize: '0.72rem' }}
          />
          <button
            className="btn-primary"
            disabled={loading || note.trim().length === 0 || !inbox?.labAvailable}
            onClick={() => {
              onAdd(source, note, link);
              setNote('');
              setLink('');
            }}
          >
            Generate hypothesis
          </button>
        </div>
      </div>
      {message && <p style={{ margin: '0.65rem 0 0', color: 'var(--tier-high)', fontSize: '0.72rem' }}>{message}</p>}
      <div style={{ display: 'grid', gap: '0.75rem', marginTop: '1rem' }}>
        {inbox && inbox.hypotheses.length > 0 ? (
          inbox.hypotheses.map((hypothesis) => (
            <HypothesisCard
              key={hypothesis.id}
              hypothesis={hypothesis}
              result={resultFor(inbox, hypothesis.id)}
              loading={loading}
              onValidate={onValidate}
            />
          ))
        ) : (
          <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.74rem' }}>No research hypotheses yet.</p>
        )}
      </div>
    </div>
  );
}

function MultiCycleResearchPanel() {
  const [status, setStatus] = useState<CoinGeckoConnectionStatus | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [runs, setRuns] = useState<ResearchRunView[]>([]);
  const [jobs, setJobs] = useState<ResearchJobView[]>([]);
  const [pending, setPending] = useState<'connect' | 'sync' | 'run' | 'stress' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = () => {
    void Promise.all([
      window.kokincrypto.getCoinGeckoStatus(),
      window.kokincrypto.getResearchRuns(),
      window.kokincrypto.listResearchJobs(),
    ])
      .then(([nextStatus, nextRuns, nextJobs]) => {
        setStatus(nextStatus);
        setRuns(nextRuns);
        setJobs(nextJobs);
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : String(error)));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 2_000);
    return () => clearInterval(timer);
  }, []);

  async function connect() {
    setPending('connect');
    setMessage(null);
    try {
      const result = await window.kokincrypto.connectCoinGecko(apiKey);
      setStatus(result.status);
      if (result.error) setMessage(result.error);
      else {
        setApiKey('');
        setMessage(`Connected to CoinGecko ${result.status.plan ?? 'Pro'}.`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(null);
    }
  }

  async function disconnect() {
    setPending('connect');
    setMessage(null);
    try {
      setStatus(await window.kokincrypto.disconnectCoinGecko());
      setMessage('CoinGecko disconnected. Cached research history was kept.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(null);
    }
  }

  async function sync() {
    setPending('sync');
    setMessage(null);
    try {
      const result = await window.kokincrypto.syncCoinGeckoResearch();
      setStatus(result.status);
      setMessage(
        result.error ??
          `Synced ${result.pointsImported.toLocaleString()} asset points and ${result.globalPointsImported.toLocaleString()} global points across ${result.assetsSynced.length} assets.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(null);
      load();
    }
  }

  async function run() {
    setPending('run');
    setMessage(
      'Preparing an immutable local snapshot. The CoinGecko API is not called by research workers.',
    );
    try {
      const job = await window.kokincrypto.startResearchJob({
        label: 'Multi-cycle baseline and feature ablations',
        config: {
          cohort: 'both',
          rebalanceEveryDays: 14,
          warmupDays: 200,
          holdoutFraction: 0.2,
          seed: 1,
        },
      });
      setMessage(`Research job ${job.id.slice(0, 8)} queued. You can queue another configuration.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(null);
      load();
    }
  }

  async function cancel(id: string) {
    const accepted = await window.kokincrypto.cancelResearchJob(id);
    setMessage(
      accepted
        ? 'Cancellation requested; cached datasets remain intact.'
        : 'That research job is no longer cancellable.',
    );
    load();
  }

  async function runStress() {
    setPending('stress');
    setMessage('Queueing a disposable synthetic-only multi-wallet stress matrix.');
    try {
      const job = await window.kokincrypto.startResearchStress({
        seed: 1,
        repetitions: 1,
        walletCounts: [1, 3, 10],
        monitorTickSeconds: [15, 30, 60, 180],
        decisionCadenceDays: [1, 3, 7, 14, 30],
        strategies: ['passive', 'signal', 'momentum', 'voltarget', 'trendvol'],
        historyDays: 1_095,
        providerDelayMs: 250,
        simulateDatabaseContention: true,
        simulateWorkerCrash: true,
      });
      setMessage(`Synthetic stress job ${job.id.slice(0, 8)} queued. It cannot access family profiles.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(null);
      load();
    }
  }

  const latestJobResult = jobs.find(
    (job) => job.kind === 'matrix' && job.result && 'cohorts' in job.result,
  )?.result;
  const latest =
    latestJobResult && 'cohorts' in latestJobResult
      ? latestJobResult
      : (runs.find((run) => run.result)?.result ?? null);

  async function copyEvidence(result: ResearchMatrixResult) {
    const lines = [
      `kokincrypto multi-cycle evidence ${result.id}`,
      `status: ${result.status}`,
      `cutoff: ${new Date(result.manifest.datasetCutoffDayS * 1000).toISOString().slice(0, 10)}`,
      `revision: ${result.manifest.appRevision}`,
      `summary: ${result.summary}`,
      'evidence only: yes (does not advance forward-paper days or enable live orders)',
      ...result.cohorts.flatMap((cohort) => [
        `\n${cohort.label}: ${cohort.alignedDays} aligned days / ${cohort.holdoutDays} holdout days`,
        ...cohort.experiments.map(
          (experiment) =>
            `- ${experiment.featureSet}: holdout ${pct(experiment.holdout.netReturnPct)}, edge vs passive ${pct(experiment.holdout.excessVsPassivePct)}, improvement ${pct(experiment.improvementVsBaselinePct)}, DSR ${pct(experiment.holdout.dsr === null ? null : experiment.holdout.dsr * 100)}`,
        ),
        ...cohort.experiments
          .filter((experiment) => experiment.featureSet === 'combined')
          .flatMap((experiment) =>
            experiment.regimes.map(
              (regime) => `- combined ${regime.regime}: ${regime.days}d / ${pct(regime.returnPct)}`,
            ),
          ),
        `- combined promotable: ${cohort.combinedPromotable ? 'yes' : 'no'}`,
      ]),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setMessage('Multi-cycle evidence copied.');
    } catch {
      setMessage(lines.join('\n'));
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '0.8rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <span className="eyebrow">CoinGecko research data</span>
            <p
              style={{
                margin: '0.45rem 0 0',
                fontSize: '0.74rem',
                color: 'var(--text-muted)',
                lineHeight: 1.5,
              }}
            >
              The credential is app-wide and read only after Connect or Sync. Status comes from
              SQLite, so opening the app cannot trigger Keychain.
            </p>
          </div>
          <strong style={{ color: status?.connected ? 'var(--tier-low)' : 'var(--text-dim)' }}>
            {status?.connected ? `Connected · ${status.plan ?? 'Pro'}` : 'Disconnected'}
          </strong>
        </div>
        {status?.connected ? (
          <>
            <div
              style={{
                display: 'flex',
                gap: '1rem',
                flexWrap: 'wrap',
                marginTop: '0.75rem',
                fontSize: '0.7rem',
                color: 'var(--text-muted)',
              }}
            >
              <span>
                History:{' '}
                {status.maximumHistoryYears !== null && status.maximumHistoryYears >= 10
                  ? 'from 2013'
                  : `${status.maximumHistoryYears ?? '?'} year(s)`}
              </span>
              <span>Rate: {status.rateLimitPerMinute ?? '?'} / min</span>
              <span>Credits remaining: {status.remainingCredits?.toLocaleString() ?? '?'}</span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.8rem' }}>
              <button
                className="btn-primary"
                onClick={() => void sync()}
                disabled={pending !== null}
              >
                {pending === 'sync' ? 'Syncing history...' : 'Sync history'}
              </button>
              <button
                className="btn-ghost"
                onClick={() => void disconnect()}
                disabled={pending !== null}
              >
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.8rem' }}>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="CoinGecko Pro API key"
              autoComplete="off"
              style={{ flex: '1 1 280px' }}
            />
            <button
              className="btn-primary"
              onClick={() => void connect()}
              disabled={!apiKey.trim() || pending !== null}
            >
              {pending === 'connect' ? 'Validating...' : 'Connect'}
            </button>
          </div>
        )}
        {message && (
          <p
            style={{
              margin: '0.65rem 0 0',
              fontSize: '0.7rem',
              color: 'var(--accent)',
              whiteSpace: 'pre-wrap',
            }}
          >
            {message}
          </p>
        )}
        <p style={{ margin: '0.65rem 0 0', fontSize: '0.62rem', color: 'var(--text-dim)' }}>
          Data provided by{' '}
          <a
            href="https://www.coingecko.com/en/api"
            onClick={(event) => {
              event.preventDefault();
              void window.kokincrypto.openExternalUrl('https://www.coingecko.com/en/api');
            }}
          >
            CoinGecko
          </a>
          . Aggregated research prices are not executable Coinbase quotes.
        </p>
      </div>

      <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          <span className="eyebrow">Ablation matrix</span>
          <button
            className="btn-primary"
            onClick={() => void run()}
            disabled={pending === 'run' || pending === 'sync'}
          >
            {pending === 'run' ? 'Queueing...' : 'Queue multi-cycle research'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => void runStress()}
            disabled={pending === 'stress' || pending === 'sync'}
          >
            {pending === 'stress' ? 'Queueing stress…' : 'Run synthetic stress'}
          </button>
          <button
            className="btn-ghost"
            onClick={() => latest && void copyEvidence(latest)}
            disabled={!latest}
          >
            Copy evidence
          </button>
        </div>
        <p
          style={{
            margin: '0.6rem 0 0',
            fontSize: '0.7rem',
            color: 'var(--text-muted)',
            lineHeight: 1.5,
          }}
        >
          Runs close-only, liquidity, global-regime, OHLC-stress, and combined variants over BTC
          full-cycle, BTC/ETH common history, and the current portfolio. The final 20% is locked
          holdout evidence.
        </p>
        {jobs.length > 0 && (
          <div style={{ display: 'grid', gap: '0.45rem', marginTop: '0.75rem' }}>
            {jobs.slice(0, 8).map((job) => (
              <div
                key={job.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  padding: '0.45rem 0.55rem',
                  border: '1px solid var(--border)',
                  borderRadius: '0.5rem',
                  fontSize: '0.64rem',
                }}
              >
                <strong>{job.kind === 'matrix' ? 'Research' : 'Synthetic stress'}</strong>
                <span style={{ color: 'var(--text-muted)' }}>
                  {job.status} · {job.progress.percent}% · {job.progress.message}
                </span>
                {(job.status === 'queued' || job.status === 'running') && (
                  <button
                    className="btn-ghost"
                    style={{ marginLeft: 'auto', padding: '0.2rem 0.45rem' }}
                    onClick={() => void cancel(job.id)}
                  >
                    Cancel
                  </button>
                )}
                {job.error && <span style={{ color: 'var(--tier-high)' }}>{job.error}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      {latest?.cohorts.map((cohort) => (
        <div key={cohort.id} className="glass-card" style={{ padding: '1rem 1.15rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '0.7rem',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <span className="eyebrow">{cohort.label}</span>
              <div
                style={{ marginTop: '0.35rem', fontSize: '0.68rem', color: 'var(--text-muted)' }}
              >
                {cohort.alignedDays.toLocaleString()} aligned days ·{' '}
                {cohort.holdoutDays.toLocaleString()} holdout · {cohort.assets.join(', ')}
              </div>
            </div>
            <strong
              style={{
                color: cohort.combinedPromotable ? 'var(--tier-low)' : 'var(--tier-medium)',
              }}
            >
              {cohort.combinedPromotable
                ? 'Combined clears research rule'
                : 'Baseline remains production default'}
            </strong>
          </div>
          <div style={{ overflowX: 'auto', marginTop: '0.7rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.68rem' }}>
              <thead>
                <tr style={{ color: 'var(--text-dim)', textAlign: 'left' }}>
                  <th>Feature</th>
                  <th>Holdout net</th>
                  <th>Vs passive</th>
                  <th>Vs baseline</th>
                  <th>DSR</th>
                  <th>Walk-forward</th>
                </tr>
              </thead>
              <tbody>
                {cohort.experiments.map((experiment) => (
                  <tr key={experiment.featureSet} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '0.45rem 0.35rem 0.45rem 0' }}>
                      {experiment.featureSet.replace('_', ' ')}
                    </td>
                    <td>{pct(experiment.holdout.netReturnPct)}</td>
                    <td>{pct(experiment.holdout.excessVsPassivePct)}</td>
                    <td>{pct(experiment.improvementVsBaselinePct)}</td>
                    <td>
                      {experiment.holdout.dsr === null ? '-' : pct(experiment.holdout.dsr * 100)}
                    </td>
                    <td>{experiment.holdout.walkForwardVerdict.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: '0.65rem', fontSize: '0.64rem', color: 'var(--text-dim)' }}>
            Coverage:{' '}
            {cohort.coverage
              .map(
                (item) =>
                  `${item.assetId} ${item.observedDays.toLocaleString()}d (${item.missingDays} missing, ${item.volumeDays} volume, ${item.ohlcDays} OHLC)`,
              )
              .join(' · ')}
          </div>
          <div style={{ marginTop: '0.35rem', fontSize: '0.64rem', color: 'var(--text-dim)' }}>
            Combined regimes:{' '}
            {cohort.experiments
              .find((experiment) => experiment.featureSet === 'combined')
              ?.regimes.map(
                (regime) => `${regime.regime} ${regime.days}d / ${pct(regime.returnPct)}`,
              )
              .join(' · ') || 'global history unavailable'}
          </div>
          {cohort.warnings.map((warning) => (
            <p
              key={warning}
              style={{ margin: '0.35rem 0 0', fontSize: '0.65rem', color: 'var(--tier-medium)' }}
            >
              {warning}
            </p>
          ))}
        </div>
      ))}

      <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Evidence only. Historical runs and synthetic simulations never add forward-paper days,
        enable live mode, or submit an order.
      </p>
    </div>
  );
}

function reportText(view: SimulationLabView): string {
  return [
    `kokincrypto simulation lab (${new Date(view.asOf).toLocaleString()})`,
    `status: ${statusLabel(view.status)}`,
    `candidate: ${view.candidate ?? 'none'}`,
    `summary: ${view.summary}`,
    `days: ${view.days}`,
    `assets: ${view.assets.join(', ')}`,
    `frothcut: ${pct(view.frothCut.metric.netReturnPct)} net / ${pct(view.frothCut.metric.excessVsHoldPct)} vs hold / trimmed ${usd(view.frothCut.trimmedUsd)} / redeployed ${usd(view.frothCut.redeployedUsd)}`,
    `natural-market audit: ${view.naturalMarketAudit.status} / ES ${pct(view.naturalMarketAudit.risk.expectedShortfallPct)} / DD ${pct(view.naturalMarketAudit.risk.maxDrawdownPct)}`,
    `vol forecast: ${view.volatilityForecast.status} / realized ${pct(view.volatilityForecast.realizedVolatilityPct)} / forecast ${pct(view.volatilityForecast.forecastVolatilityPct)} / missed shocks ${view.volatilityForecast.missedVolShockCount}`,
    `lookahead: ${statusLabel(view.lookahead.status)} - ${view.lookahead.note}`,
    `warnings: ${view.warnings.length}`,
    ...view.warnings.map((w) => `- ${w}`),
  ].join('\n');
}

const BASED_ON_LABEL: Record<SimulationLabView['basedOn'], string> = {
  targets: 'allocation targets',
  holdings: 'current holdings',
  majors: 'major coins fallback',
};

export function SimulationLabPanel() {
  const [view, setView] = useState<SimulationLabView | null>(null);
  const [crew, setCrew] = useState<KokibotCrewReport | null>(null);
  const [inbox, setInbox] = useState<ResearchInboxView | null>(null);
  const [labView, setLabView] = useState<LabPanelView>('checks');
  const [loading, setLoading] = useState(true);
  const [crewPending, setCrewPending] = useState<CrewPendingState>({
    refreshingCrew: true,
    runningWorkers: false,
    applyingProposals: false,
    togglingController: false,
    togglingWorkers: false,
    togglingAutoApply: false,
  });
  const [inboxLoading, setInboxLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [crewMessage, setCrewMessage] = useState<string | null>(null);
  const [inboxMessage, setInboxMessage] = useState<string | null>(null);
  const [workerCheckSlow, setWorkerCheckSlow] = useState(false);

  const load = () => {
    setLoading(true);
    setMessage(null);
    void window.kokincrypto
      .getSimulationLab()
      .then(setView)
      .catch((err) => setMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  };

  const loadCrew = () => {
    setCrewPending((pending) => ({ ...pending, refreshingCrew: true }));
    setCrewMessage(null);
    void window.kokincrypto
      .getKokibotCrew()
      .then(setCrew)
      .catch((err) => setCrewMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setCrewPending((pending) => ({ ...pending, refreshingCrew: false })));
  };

  const loadInbox = () => {
    setInboxLoading(true);
    setInboxMessage(null);
    void window.kokincrypto
      .getResearchInbox()
      .then(setInbox)
      .catch((err) => setInboxMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setInboxLoading(false));
  };

  useEffect(() => {
    load();
    loadCrew();
    loadInbox();
  }, []);

  function setAutonomy(enabled: boolean) {
    setCrewPending((pending) => ({ ...pending, togglingController: true }));
    void window.kokincrypto
      .setKokibotAutonomy(enabled)
      .then(setCrew)
      .catch((err) => setCrewMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setCrewPending((pending) => ({ ...pending, togglingController: false })));
  }

  function runWorkers() {
    setCrewPending((pending) => ({ ...pending, runningWorkers: true }));
    setCrewMessage(null);
    setWorkerCheckSlow(false);
    const slowTimer = window.setTimeout(() => setWorkerCheckSlow(true), 2000);
    void window.kokincrypto
      .runKokibotWorkerChecks()
      .then(setCrew)
      .catch((err) => setCrewMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => {
        window.clearTimeout(slowTimer);
        setWorkerCheckSlow(false);
        setCrewPending((pending) => ({ ...pending, runningWorkers: false }));
      });
  }

  function applyProposals() {
    const previousApplied = crew ? crewProposalSummary(crew).appliedTotal : 0;
    setCrewPending((pending) => ({ ...pending, applyingProposals: true }));
    setCrewMessage(null);
    void window.kokincrypto
      .applyKokibotSafeProposals()
      .then((next) => {
        setCrew(next);
        setCrewMessage(proposalActionMessage(next, previousApplied));
      })
      .catch((err) => setCrewMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setCrewPending((pending) => ({ ...pending, applyingProposals: false })));
  }

  function setWorkers(enabled: boolean) {
    setCrewPending((pending) => ({ ...pending, togglingWorkers: true }));
    void window.kokincrypto
      .setKokibotWorkersEnabled(enabled)
      .then(setCrew)
      .catch((err) => setCrewMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setCrewPending((pending) => ({ ...pending, togglingWorkers: false })));
  }

  function setControllerAutoApply(enabled: boolean) {
    const previous = crew;
    const previousApplied = crew ? crewProposalSummary(crew).appliedTotal : 0;
    setCrewPending((pending) => ({ ...pending, togglingAutoApply: true }));
    setCrewMessage(null);
    setCrew((current) => current ? { ...current, controllerAutoApplyEnabled: enabled } : current);
    void window.kokincrypto
      .setKokibotControllerAutoApply(enabled)
      .then((next) => {
        setCrew(next);
        if (enabled) setCrewMessage(proposalActionMessage(next, previousApplied));
      })
      .catch((err) => {
        setCrew(previous);
        setCrewMessage(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setCrewPending((pending) => ({ ...pending, togglingAutoApply: false })));
  }

  function addHypothesis(source: ResearchSource, note: string, link: string) {
    setInboxLoading(true);
    setInboxMessage(null);
    void window.kokincrypto
      .addResearchHypothesis({ source, note, link: link.trim() || null })
      .then(setInbox)
      .catch((err) => setInboxMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setInboxLoading(false));
  }

  function validateHypothesis(id: string) {
    setInboxLoading(true);
    setInboxMessage(null);
    void window.kokincrypto
      .validateResearchHypothesis(id)
      .then(setInbox)
      .catch((err) => setInboxMessage(err instanceof Error ? err.message : String(err)))
      .finally(() => setInboxLoading(false));
  }

  async function copyReport() {
    if (!view) return;
    const text = reportText(view);
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Simulation report copied.');
    } catch {
      setMessage(text);
    }
  }

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <span className="eyebrow">Simulation Lab</span>
        <h1 style={{ margin: '0.2rem 0 0' }}>Stress-test the bot before forward paper readiness.</h1>
      </div>

      <LabSegmentedControl active={labView} crew={crew} inbox={inbox} onChange={setLabView} />

      {labView === 'checks' && (
        <CrewDashboard
          crew={crew}
          pending={crewPending}
          message={crewMessage}
          workerCheckSlow={workerCheckSlow}
          onRefresh={loadCrew}
          onRunWorkers={runWorkers}
          onApplyProposals={applyProposals}
          onAutonomy={setAutonomy}
          onWorkers={setWorkers}
          onControllerAutoApply={setControllerAutoApply}
          onOpenProposals={() => setLabView('proposals')}
        />
      )}

      {labView === 'proposals' && (
        <WorkerProposalsPanel
          crew={crew}
          pending={crewPending}
          message={crewMessage}
          workerCheckSlow={workerCheckSlow}
          onRefresh={loadCrew}
          onRunWorkers={runWorkers}
          onApplyProposals={applyProposals}
          onControllerAutoApply={setControllerAutoApply}
        />
      )}

      {labView === 'research' && (
        <ResearchInboxPanel
          inbox={inbox}
          loading={inboxLoading}
          message={inboxMessage}
          onRefresh={loadInbox}
          onAdd={addHypothesis}
          onValidate={validateHypothesis}
        />
      )}

      {labView === 'multi_cycle' && <MultiCycleResearchPanel />}

      {labView === 'simulation' && (
        <>
          <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span className="eyebrow">Lab readiness</span>
              {view && <Pill status={view.status} />}
              <button className="btn-ghost" onClick={load} disabled={loading}>
                {loading ? 'Running...' : 'Run lab'}
              </button>
              <button className="btn-ghost" onClick={() => void copyReport()} disabled={!view}>
                Copy report
              </button>
            </div>
            {loading ? (
              <p style={{ margin: '0.8rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                Running historical replays, cost shocks, account-size checks, scenario slices, and prefix consistency...
              </p>
            ) : view ? (
              <>
                <p style={{ margin: '0.65rem 0 0', fontSize: '0.82rem', color: 'var(--text)', lineHeight: 1.5 }}>
                  {view.summary}
                </p>
                <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.85rem' }}>
                  <div style={{ flex: '1 1 150px' }}>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Candidate</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{view.candidate ?? 'None'}</div>
                  </div>
                  <div style={{ flex: '1 1 150px' }}>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Net edge</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{pct(view.candidateReadiness?.netEdgeAfterCostsPct)}</div>
                  </div>
                  <div style={{ flex: '1 1 150px' }}>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Cost drag</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{pct(view.candidateReadiness?.annualCostDragPct)}</div>
                  </div>
                  <div style={{ flex: '1 1 150px' }}>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>History</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{view.days} days</div>
                  </div>
                  <div style={{ flex: '1 1 150px' }}>
                    <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>Based on</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{BASED_ON_LABEL[view.basedOn]}</div>
                  </div>
                </div>
                <p style={{ margin: '0.7rem 0 0', fontSize: '0.62rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
                  This is simulation evidence only. It can support tuning and lab readiness, but it never advances the 30-day forward paper gate.
                </p>
              </>
            ) : (
              <p style={{ margin: '0.8rem 0 0', fontSize: '0.8rem', color: 'var(--tier-high)' }}>
                {message ?? 'Could not run the simulation lab.'}
              </p>
            )}
            {message && view && <p style={{ margin: '0.55rem 0 0', fontSize: '0.72rem', color: 'var(--accent)', whiteSpace: 'pre-wrap' }}>{message}</p>}
          </div>

          {view && view.warnings.length > 0 && (
            <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
              <span className="eyebrow">Warnings</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.6rem' }}>
                {view.warnings.slice(0, 8).map((w, i) => (
                  <div key={i} style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    {w}
                  </div>
                ))}
              </div>
            </div>
          )}

          {view && (
            <>
              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Anti-lookahead smoke check</span>
                <Row
                  left="Prefix replay"
                  right={`${view.lookahead.checkedDays} days / max diff ${view.lookahead.maxDiffPct.toFixed(6)}%`}
                  note={view.lookahead.note}
                  status={view.lookahead.status}
                />
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Cost shocks</span>
                {view.costShocks.length === 0 ? (
                  <p style={{ margin: '0.7rem 0 0', fontSize: '0.74rem', color: 'var(--text-dim)' }}>No active candidate to shock-test.</p>
                ) : (
                  view.costShocks.map((shock) => <CostShockRow key={shock.multiplier} shock={shock} />)
                )}
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Froth-cut simulation</span>
                <p style={{ margin: '0.55rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Simulation-only house-money sleeve. It trims natural market-movement profit during froth and redeploys on drawdowns; it does not change Paper, Bot, readiness, or live trading.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.55rem', marginTop: '0.75rem' }}>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Net return</div><strong>{pct(view.frothCut.metric.netReturnPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Vs hold/passive</div><strong>{pct(view.frothCut.metric.excessVsHoldPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Trimmed</div><strong>{usd(view.frothCut.trimmedUsd)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Redeployed</div><strong>{usd(view.frothCut.redeployedUsd)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Cash reserve</div><strong>{usd(view.frothCut.cashReserveUsd)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Cuts / redeploys</div><strong>{view.frothCut.cutCount} / {view.frothCut.redeployCount}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Missed upside</div><strong>{pct(view.frothCut.missedUpsidePct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>DD reduction</div><strong>{pct(view.frothCut.drawdownReductionPct)}</strong></div>
                </div>
                <p style={{ margin: '0.65rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
                  {view.frothCut.note}
                </p>
                {view.frothCut.costShocks.map((shock) => <CostShockRow key={`froth-${shock.multiplier}`} shock={shock} />)}
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Natural-market loss audit</span>
                <p style={{ margin: '0.55rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Lab evidence only. Decomposes volatility clusters, tail moves, cost drag, stale data, and correlation stress; it cannot change Paper, Bot, readiness, or live trading.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.55rem', marginTop: '0.75rem' }}>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Audit status</div><strong>{view.naturalMarketAudit.status}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Expected shortfall</div><strong>{pct(view.naturalMarketAudit.risk.expectedShortfallPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Max drawdown</div><strong>{pct(view.naturalMarketAudit.risk.maxDrawdownPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Drawdown state</div><strong>{view.naturalMarketAudit.risk.drawdownState}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Cost drag</div><strong>{pct(view.naturalMarketAudit.execution.annualCostDragPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>High-vol chop days</div><strong>{view.naturalMarketAudit.regime.highVolChopDays}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Crash days</div><strong>{view.naturalMarketAudit.regime.crashDays}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Correlation stress</div><strong>{view.naturalMarketAudit.regime.correlationSpikeWindows}</strong></div>
                </div>
                {view.naturalMarketAudit.notes.map((note, i) => (
                  <p key={i} style={{ margin: '0.45rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>{note}</p>
                ))}
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Volatility forecast + stress scenarios</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '0.55rem', marginTop: '0.75rem' }}>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Realized vol</div><strong>{pct(view.volatilityForecast.realizedVolatilityPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>HAR forecast</div><strong>{pct(view.volatilityForecast.forecastVolatilityPct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Realized / forecast</div><strong>{view.volatilityForecast.realizedToForecastRatio.toFixed(2)}x</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>Missed shocks</div><strong>{view.volatilityForecast.missedVolShockCount}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>RMSE</div><strong>{pct(view.volatilityForecast.rmsePct)}</strong></div>
                  <div><div style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>RMSPE</div><strong>{view.volatilityForecast.rmspe.toFixed(2)}</strong></div>
                </div>
                <p style={{ margin: '0.55rem 0 0', fontSize: '0.68rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>{view.volatilityForecast.note}</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.7rem' }}>
                  {view.stressScenarios.map((scenario) => (
                    <div key={scenario.kind} style={{ padding: '0.55rem 0.65rem', border: '1px solid var(--border)', borderRadius: '0.55rem', display: 'grid', gridTemplateColumns: '1.2fr 0.8fr 0.8fr 1.8fr', gap: '0.55rem', alignItems: 'center', fontSize: '0.68rem' }}>
                      <strong>{scenario.kind.replaceAll('_', ' ')}</strong>
                      <span>{pct(scenario.returnShockPct)} return</span>
                      <span>{pct(scenario.drawdownShockPct)} DD</span>
                      <span style={{ color: 'var(--text-muted)' }}>{scenario.status}: {scenario.note}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Small-account viability</span>
                {view.accountSizes.length === 0 ? (
                  <p style={{ margin: '0.7rem 0 0', fontSize: '0.74rem', color: 'var(--text-dim)' }}>No active candidate to size-test.</p>
                ) : (
                  view.accountSizes.map((account) => <AccountRow key={account.accountUsd} account={account} />)
                )}
              </div>

              <div className="glass-card" style={{ padding: '1rem 1.15rem' }}>
                <span className="eyebrow">Market scenario slices</span>
                {view.scenarios.length === 0 ? (
                  <p style={{ margin: '0.7rem 0 0', fontSize: '0.74rem', color: 'var(--text-dim)' }}>Not enough history for scenario slices.</p>
                ) : (
                  view.scenarios.map((scenario) => <ScenarioRow key={scenario.kind} scenario={scenario} />)
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
