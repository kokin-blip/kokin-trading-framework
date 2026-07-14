import type { AutoTradeGuardrails } from './autotrade';
import type { AlgorithmAction } from './action-notices';
import type { PaperResult } from './paper-account';

export type BuildChannel = 'stable' | 'lab';
export type AdaptiveAutoStrategy = 'auto' | 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol';
export type LearningDecisionKind = 'trade' | 'blocked_trade' | 'hold';
export type LearningOutcomeVerdict = 'good_decision' | 'mistake' | 'missed_opportunity' | 'neutral';
export type LearningLessonKind = 'overtrade' | 'tax_drag' | 'cost_drag' | 'risk' | 'regime' | 'missed_opportunity' | 'stand_down';
export type KokibotSubBotId = 'cost' | 'tax' | 'risk' | 'regime' | 'mistake' | 'simulation' | 'controller';
export type KokibotSubBotStatus = 'checking' | 'watching' | 'actionable' | 'warning' | 'blocked' | 'ready';
export type KokibotWorkerProposalType =
  | 'reduce_churn'
  | 'stand_down'
  | 'tax_suppression'
  | 'run_validation'
  | 'reject_overfit'
  | 'observe_regime'
  | 'review_outcomes'
  | 'collect_forward_days';
export type KokibotWorkerProposalStatus = 'queued' | 'applied' | 'ignored' | 'expired' | 'blocked';

export interface KokibotWorkerSuggestedPatch {
  minTradeUsd?: number;
  maxTurnoverPct?: number;
  maxTrades?: number;
  strategy?: 'passive';
  note?: string;
}

export interface KokibotWorkerProposal {
  id: string;
  workerId: KokibotSubBotId;
  type: KokibotWorkerProposalType;
  title: string;
  rationale: string;
  confidence: number;
  status: KokibotWorkerProposalStatus;
  createdAt: number;
  expiresAt: number;
  suggestedPatch: KokibotWorkerSuggestedPatch | null;
  eligibility?: KokibotWorkerProposalEligibility;
  eligibilityReason?: string;
  autoApplyScore?: number;
}

export type KokibotWorkerProposalEligibility =
  | 'auto_eligible'
  | 'manual_eligible'
  | 'watch_only'
  | 'low_confidence'
  | 'safety_blocked'
  | 'applied'
  | 'inactive';

export interface KokibotProposalSummary {
  openTotal: number;
  autoEligibleQueued: number;
  manualEligibleQueued: number;
  watchOnlyQueued: number;
  lowConfidenceQueued: number;
  safetyBlockedQueued: number;
  appliedTotal: number;
}

export interface KokibotProposalClassificationContext {
  buildChannel: BuildChannel;
  mode?: 'off' | 'paper' | 'live';
  killed?: boolean;
  autonomyEnabled: boolean;
  controllerAutoApplyEnabled: boolean;
  now: number;
}

export interface KokibotProposalClassification {
  eligibility: KokibotWorkerProposalEligibility;
  reason: string;
  autoApplyScore: number;
}

export interface KokibotWorkerRun {
  workerId: KokibotSubBotId;
  lastCheckedAt: number;
  nextCheckAt: number;
  generatedProposalIds: string[];
  blockedReason: string | null;
  telemetrySummary: string;
}

export interface KokibotWorkerState {
  version: 1;
  proposals: KokibotWorkerProposal[];
  runs: KokibotWorkerRun[];
}

export interface KokibotWorkerTelemetry {
  paper: {
    currentValueUsd: number;
    returnPct: number | null;
    holdReturnPct: number | null;
    algoVsHoldPct: number | null;
    maxDrawdownPct: number | null;
    tradeCount: number;
    estimatedCostUsd: number;
  };
  recentDecisions: LearningDecisionSnapshot[];
  reviewableDecisions: number;
  labStatus: string | null;
  rejectedResearchCount: number;
  pendingResearchCount: number;
  regime: string | null;
  volatilityPct: number | null;
}

export interface LearningDecisionSnapshot {
  id: string;
  at: number;
  strategy: AdaptiveAutoStrategy;
  kind: LearningDecisionKind;
  action: AlgorithmAction;
  reasonCode: string;
  assetId: string | null;
  symbol: string | null;
  side: 'buy' | 'sell' | null;
  amountUsd: number;
  chosen: boolean;
  blocked: boolean;
  blockReason: string | null;
  features: {
    regime: string;
    accountSizeUsd: number;
    botReturnPct: number | null;
    holdReturnPct: number | null;
    algoVsHoldPct: number | null;
    maxDrawdownPct: number | null;
    costDragPct: number;
    turnoverPct: number;
  };
  costs: {
    estimatedCostUsd: number;
    taxDragUsd: number;
  };
  sizing: {
    minTradeUsd: number;
    maxTurnoverPct: number;
    maxTrades: number;
    maxPositionPct: number | null;
  };
  reviewWindowsDays: number[];
}

export interface LearningOutcome {
  id: string;
  snapshotId: string;
  reviewedAt: number;
  windowDays: number;
  botReturnPct: number;
  holdReturnPct: number;
  passiveReturnPct: number;
  netVsHoldPct: number;
  netVsPassivePct: number;
  drawdownPenaltyPct: number;
  taxDragUsd: number;
  missedOpportunityPct: number;
  verdict: LearningOutcomeVerdict;
  note: string;
}

export interface LearningLesson {
  id: string;
  kind: LearningLessonKind;
  key: string;
  strength: number;
  confidence: number;
  occurrences: number;
  lastUpdatedAt: number;
  decayHalfLifeDays: number;
  recommendation: string;
}

export interface LearningState {
  version: 1;
  autonomyEnabled: boolean;
  autonomousWorkersEnabled: boolean;
  controllerAutoApplyEnabled: boolean;
  decisions: LearningDecisionSnapshot[];
  outcomes: LearningOutcome[];
  lessons: LearningLesson[];
}

export interface LearningSnapshotContext {
  now: number;
  strategy: AdaptiveAutoStrategy;
  accountSizeUsd: number;
  botReturnPct: number | null;
  holdReturnPct: number | null;
  algoVsHoldPct: number | null;
  maxDrawdownPct: number | null;
  regime?: string;
  guardrails: AutoTradeGuardrails;
  taxDragUsd?: number;
}

export interface LearningOutcomeInput {
  snapshot: LearningDecisionSnapshot;
  reviewedAt: number;
  windowDays: number;
  botReturnPct: number;
  holdReturnPct: number;
  passiveReturnPct: number;
  maxDrawdownPct?: number | null;
}

export interface AdaptiveControllerInput {
  buildChannel: BuildChannel;
  mode: 'off' | 'paper' | 'live';
  killed: boolean;
  autonomyEnabled: boolean;
  baseStrategy: AdaptiveAutoStrategy;
  guardrails: AutoTradeGuardrails;
  lessons: LearningLesson[];
  proposals?: KokibotWorkerProposal[];
  now?: number;
}

export interface AdaptiveControllerDecision {
  applied: boolean;
  strategy: AdaptiveAutoStrategy;
  guardrails: AutoTradeGuardrails;
  notes: string[];
}

export interface KokibotSubBotReport {
  id: KokibotSubBotId;
  label: string;
  status: KokibotSubBotStatus;
  verdict: string;
  confidence: number;
  latestLesson: string | null;
  autonomousWorker: boolean;
  lastCheckedAt: number | null;
  nextAction: string;
  proposalCount: number;
  activeProposal: KokibotWorkerProposal | null;
}

export interface KokibotCrewReport {
  buildChannel: BuildChannel;
  experimental: boolean;
  autonomyEnabled: boolean;
  autonomousWorkersEnabled: boolean;
  controllerAutoApplyEnabled: boolean;
  controller: AdaptiveControllerDecision;
  subBots: KokibotSubBotReport[];
  proposals: KokibotWorkerProposal[];
  proposalSummary: KokibotProposalSummary;
  openProposalCount: number;
  canApplySafeProposals: boolean;
  decisionsTracked: number;
  outcomesReviewed: number;
  lessons: LearningLesson[];
  summary: string;
  asOf: number;
}

const DEFAULT_REVIEW_WINDOWS = [7, 14, 30];
const DECISION_CAP = 300;
const OUTCOME_CAP = 300;
const LESSON_CAP = 80;
const PROPOSAL_CAP = 120;
const WORKER_CHECK_COOLDOWN_MS = 10 * 60 * 1000;
const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;
const CONTROLLER_AUTO_APPLY_MIN_CONFIDENCE = 0.7;

export const DEFAULT_LEARNING_STATE: LearningState = {
  version: 1,
  autonomyEnabled: false,
  autonomousWorkersEnabled: false,
  controllerAutoApplyEnabled: false,
  decisions: [],
  outcomes: [],
  lessons: [],
};

export const DEFAULT_WORKER_STATE: KokibotWorkerState = {
  version: 1,
  proposals: [],
  runs: [],
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function decisionId(context: LearningSnapshotContext, suffix: string): string {
  return `${context.now}:${context.strategy}:${suffix}`;
}

function sizingFromGuardrails(guardrails: AutoTradeGuardrails): LearningDecisionSnapshot['sizing'] {
  return {
    minTradeUsd: guardrails.minTradeUsd,
    maxTurnoverPct: guardrails.maxTurnoverPct,
    maxTrades: guardrails.maxTrades,
    maxPositionPct: guardrails.maxPositionPct ?? null,
  };
}

function baseFeatures(
  result: PaperResult,
  context: LearningSnapshotContext,
): LearningDecisionSnapshot['features'] {
  return {
    regime: context.regime ?? 'unknown',
    accountSizeUsd: context.accountSizeUsd,
    botReturnPct: context.botReturnPct,
    holdReturnPct: context.holdReturnPct,
    algoVsHoldPct: context.algoVsHoldPct,
    maxDrawdownPct: context.maxDrawdownPct,
    costDragPct: context.accountSizeUsd > 0 ? (result.costEstimate.totalCostUsd / context.accountSizeUsd) * 100 : 0,
    turnoverPct: context.accountSizeUsd > 0 ? (result.turnoverUsd / context.accountSizeUsd) * 100 : 0,
  };
}

export function decisionSnapshotsFromPaperResult(
  result: PaperResult,
  context: LearningSnapshotContext,
): LearningDecisionSnapshot[] {
  const common = {
    at: context.now,
    strategy: context.strategy,
    features: baseFeatures(result, context),
    costs: { estimatedCostUsd: result.costEstimate.totalCostUsd, taxDragUsd: context.taxDragUsd ?? 0 },
    sizing: sizingFromGuardrails(context.guardrails),
    reviewWindowsDays: DEFAULT_REVIEW_WINDOWS,
  };

  const traded = result.trades.map((trade) => ({
    ...common,
    id: decisionId(context, `trade:${trade.id}`),
    kind: 'trade' as const,
    action: trade.action,
    reasonCode: trade.reasonCode,
    assetId: trade.assetId,
    symbol: trade.symbol,
    side: trade.side,
    amountUsd: trade.amountUsd,
    chosen: true,
    blocked: false,
    blockReason: null,
  }));

  const blocked = result.skippedTrades.map((skipped, index) => ({
    ...common,
    id: decisionId(context, `blocked:${skipped.assetId}:${index}`),
    kind: 'blocked_trade' as const,
    action: 'HOLD' as const,
    reasonCode: 'HOLD_GUARDRAIL_BLOCKED',
    assetId: skipped.assetId,
    symbol: skipped.symbol,
    side: skipped.side,
    amountUsd: skipped.amountUsd,
    chosen: false,
    blocked: true,
    blockReason: skipped.reason,
  }));

  if (traded.length === 0 && blocked.length === 0) {
    return [{
      ...common,
      id: decisionId(context, 'hold'),
      kind: 'hold',
      action: 'HOLD',
      reasonCode: 'HOLD_NO_CONFIRMED_ENTRY_SIGNAL',
      assetId: null,
      symbol: null,
      side: null,
      amountUsd: 0,
      chosen: true,
      blocked: false,
      blockReason: null,
    }];
  }

  return [...traded, ...blocked];
}

export function scoreLearningOutcome(input: LearningOutcomeInput): LearningOutcome {
  const netVsHoldPct = input.botReturnPct - input.holdReturnPct;
  const netVsPassivePct = input.botReturnPct - input.passiveReturnPct;
  const drawdownPenaltyPct = Math.max(0, Math.abs(Math.min(0, input.maxDrawdownPct ?? 0)) - 8);
  const missedOpportunityPct =
    input.snapshot.kind === 'hold' || input.snapshot.kind === 'blocked_trade'
      ? Math.max(0, Math.max(input.holdReturnPct, input.passiveReturnPct) - input.botReturnPct)
      : 0;
  const score = Math.min(netVsHoldPct, netVsPassivePct) - drawdownPenaltyPct;
  const verdict: LearningOutcomeVerdict =
    missedOpportunityPct > 3 ? 'missed_opportunity' : score < -1 ? 'mistake' : score > 1 ? 'good_decision' : 'neutral';
  return {
    id: `${input.snapshot.id}:${input.windowDays}`,
    snapshotId: input.snapshot.id,
    reviewedAt: input.reviewedAt,
    windowDays: input.windowDays,
    botReturnPct: input.botReturnPct,
    holdReturnPct: input.holdReturnPct,
    passiveReturnPct: input.passiveReturnPct,
    netVsHoldPct,
    netVsPassivePct,
    drawdownPenaltyPct,
    taxDragUsd: input.snapshot.costs.taxDragUsd,
    missedOpportunityPct,
    verdict,
    note:
      verdict === 'mistake'
        ? `Underperformed hold/passive by ${Math.abs(score).toFixed(1)}pp after penalties.`
        : verdict === 'missed_opportunity'
          ? `Standing down missed about ${missedOpportunityPct.toFixed(1)}pp vs the best baseline.`
          : verdict === 'good_decision'
            ? `Beat hold/passive by ${score.toFixed(1)}pp after penalties.`
            : 'Outcome was close to baseline.',
  };
}

function lessonKindFor(snapshot: LearningDecisionSnapshot, outcome: LearningOutcome): LearningLessonKind {
  if (snapshot.costs.taxDragUsd > 0 && outcome.verdict === 'mistake') return 'tax_drag';
  if (snapshot.features.costDragPct > 1 || /cost/i.test(snapshot.blockReason ?? '')) return 'cost_drag';
  if (snapshot.features.turnoverPct > 20 && outcome.verdict === 'mistake') return 'overtrade';
  if (outcome.verdict === 'missed_opportunity') return 'missed_opportunity';
  if (snapshot.kind === 'hold' || snapshot.kind === 'blocked_trade') return 'stand_down';
  return 'regime';
}

function lessonKey(snapshot: LearningDecisionSnapshot, kind: LearningLessonKind): string {
  return `${kind}:${snapshot.strategy}:${snapshot.features.regime}:${snapshot.kind}`;
}

function lessonRecommendation(kind: LearningLessonKind, snapshot: LearningDecisionSnapshot): string {
  if (kind === 'missed_opportunity') return `Review ${snapshot.strategy}: repeated stand-downs may be too conservative in ${snapshot.features.regime} regimes.`;
  if (kind === 'tax_drag') return `Suppress taxable sells harder for ${snapshot.strategy} when tax drag is visible.`;
  if (kind === 'cost_drag') return `Raise edge/cost requirements for ${snapshot.strategy}; costs are eating the signal.`;
  if (kind === 'overtrade') return `Reduce turnover and trade count for ${snapshot.strategy}.`;
  if (kind === 'risk') return `Reduce exposure after drawdown for ${snapshot.strategy}.`;
  if (kind === 'stand_down') return `Standing down helped; keep the paper gate strict in this setup.`;
  return `Treat ${snapshot.strategy} cautiously in ${snapshot.features.regime} regimes.`;
}

function decayStrength(lesson: LearningLesson, now: number): number {
  const ageDays = Math.max(0, (now - lesson.lastUpdatedAt) / 86_400_000);
  return lesson.strength * Math.pow(0.5, ageDays / lesson.decayHalfLifeDays);
}

export function updateLearningLessons(
  prior: LearningLesson[],
  snapshots: LearningDecisionSnapshot[],
  outcomes: LearningOutcome[],
  now: number,
): LearningLesson[] {
  const bySnapshot = new Map(snapshots.map((s) => [s.id, s]));
  const byKey = new Map<string, LearningLesson>();
  for (const lesson of prior) byKey.set(lesson.key, { ...lesson, strength: decayStrength(lesson, now) });

  for (const outcome of outcomes) {
    if (outcome.verdict === 'neutral') continue;
    const snapshot = bySnapshot.get(outcome.snapshotId);
    if (!snapshot) continue;
    const kind = lessonKindFor(snapshot, outcome);
    const key = lessonKey(snapshot, kind);
    const old = byKey.get(key);
    const delta = outcome.verdict === 'good_decision' ? 0.2 : outcome.verdict === 'missed_opportunity' ? 0.35 : 0.45;
    const occurrences = (old?.occurrences ?? 0) + 1;
    byKey.set(key, {
      id: old?.id ?? key,
      kind,
      key,
      strength: clamp((old?.strength ?? 0) + delta, 0, 3),
      confidence: clamp(occurrences / 5, 0, 1),
      occurrences,
      lastUpdatedAt: now,
      decayHalfLifeDays: old?.decayHalfLifeDays ?? 45,
      recommendation: lessonRecommendation(kind, snapshot),
    });
  }

  return [...byKey.values()]
    .filter((l) => l.strength >= 0.05)
    .sort((a, b) => b.confidence * b.strength - a.confidence * a.strength)
    .slice(0, LESSON_CAP);
}

export function sanitizeLearningState(raw: unknown): LearningState {
  const state = raw as Partial<LearningState> | null;
  if (!state || typeof state !== 'object') return { ...DEFAULT_LEARNING_STATE };
  return {
    version: 1,
    autonomyEnabled: state.autonomyEnabled === true,
    autonomousWorkersEnabled: state.autonomousWorkersEnabled === true,
    controllerAutoApplyEnabled: state.controllerAutoApplyEnabled === true,
    decisions: Array.isArray(state.decisions) ? state.decisions.slice(0, DECISION_CAP) as LearningDecisionSnapshot[] : [],
    outcomes: Array.isArray(state.outcomes) ? state.outcomes.slice(0, OUTCOME_CAP) as LearningOutcome[] : [],
    lessons: Array.isArray(state.lessons) ? state.lessons.slice(0, LESSON_CAP) as LearningLesson[] : [],
  };
}

export function appendLearningDecisions(
  state: LearningState,
  decisions: LearningDecisionSnapshot[],
): LearningState {
  const seen = new Set<string>();
  const merged = [...decisions, ...state.decisions].filter((d) => {
    if (seen.has(d.id)) return false;
    seen.add(d.id);
    return true;
  });
  return { ...state, decisions: merged.slice(0, DECISION_CAP) };
}

export function applyAdaptivePaperController(input: AdaptiveControllerInput): AdaptiveControllerDecision {
  const blocked =
    input.buildChannel !== 'lab' ||
    input.mode !== 'paper' ||
    input.killed ||
    !input.autonomyEnabled;
  if (blocked) {
    return {
      applied: false,
      strategy: input.baseStrategy,
      guardrails: input.guardrails,
      notes: ['Adaptive controller inactive: requires Lab build, paper mode, kill switch off, and autonomy enabled.'],
    };
  }

  let strategy = input.baseStrategy;
  const guardrails: AutoTradeGuardrails = { ...input.guardrails };
  const notes: string[] = [];
  const strong = input.lessons.filter((l) => l.confidence >= 0.4 && l.strength >= 0.6);
  const now = input.now ?? Date.now();
  const activeProposals = (input.proposals ?? []).filter((p) =>
    p.status === 'applied' &&
    p.expiresAt > now &&
    p.confidence >= 0.45 &&
    p.suggestedPatch,
  );

  if (strong.some((l) => l.kind === 'overtrade' || l.kind === 'cost_drag' || l.kind === 'tax_drag')) {
    guardrails.maxTurnoverPct = clamp(guardrails.maxTurnoverPct * 0.8, 0, input.guardrails.maxTurnoverPct);
    guardrails.maxTrades = Math.max(1, Math.floor(guardrails.maxTrades * 0.75));
    guardrails.minTradeUsd = Math.max(guardrails.minTradeUsd, 35);
    notes.push('Reduced turnover/trade count because repeated lessons flagged cost, tax, or churn drag.');
  }

  if (strong.some((l) => l.kind === 'stand_down' || l.kind === 'risk')) {
    strategy = input.baseStrategy === 'auto' ? 'passive' : input.baseStrategy;
    guardrails.maxTurnoverPct = clamp(guardrails.maxTurnoverPct * 0.7, 0, input.guardrails.maxTurnoverPct);
    notes.push('Favored passive/stand-down because prior paper outcomes rewarded defense.');
  }

  if (strong.some((l) => l.kind === 'missed_opportunity') && !strong.some((l) => l.kind === 'overtrade' || l.kind === 'cost_drag')) {
    guardrails.maxTurnoverPct = clamp(guardrails.maxTurnoverPct * 1.1, 0, input.guardrails.maxTurnoverPct);
    notes.push('Allowed a small paper-only turnover increase because repeated holds missed opportunity.');
  }

  for (const proposal of activeProposals) {
    const patch = proposal.suggestedPatch;
    if (!patch) continue;
    if (typeof patch.minTradeUsd === 'number') guardrails.minTradeUsd = Math.max(guardrails.minTradeUsd, patch.minTradeUsd);
    if (typeof patch.maxTurnoverPct === 'number') guardrails.maxTurnoverPct = Math.min(guardrails.maxTurnoverPct, patch.maxTurnoverPct);
    if (typeof patch.maxTrades === 'number') guardrails.maxTrades = Math.max(1, Math.min(guardrails.maxTrades, Math.floor(patch.maxTrades)));
    if (patch.strategy === 'passive') strategy = 'passive';
    notes.push(`Applied ${proposal.workerId} proposal: ${proposal.title}.`);
  }

  return {
    applied: notes.length > 0,
    strategy,
    guardrails,
    notes: notes.length > 0 ? notes : ['No high-confidence lesson changed the current paper plan.'],
  };
}

export function sanitizeWorkerState(raw: unknown, now = Date.now()): KokibotWorkerState {
  const state = raw as Partial<KokibotWorkerState> | null;
  if (!state || typeof state !== 'object') return { ...DEFAULT_WORKER_STATE };
  const proposals = Array.isArray(state.proposals) ? state.proposals.slice(0, PROPOSAL_CAP) as KokibotWorkerProposal[] : [];
  return {
    version: 1,
    proposals: proposals
      .map((p) => (p.expiresAt <= now && (p.status === 'queued' || p.status === 'applied') ? { ...p, status: 'expired' as const } : p))
      .slice(0, PROPOSAL_CAP),
    runs: Array.isArray(state.runs) ? state.runs.slice(0, 16) as KokibotWorkerRun[] : [],
  };
}

function proposalId(workerId: KokibotSubBotId, type: KokibotWorkerProposalType, title: string, now: number): string {
  return `${workerId}:${type}:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42)}:${Math.floor(now / WORKER_CHECK_COOLDOWN_MS)}`;
}

function proposal(
  workerId: KokibotSubBotId,
  type: KokibotWorkerProposalType,
  title: string,
  rationale: string,
  confidence: number,
  now: number,
  suggestedPatch: KokibotWorkerSuggestedPatch | null = null,
): KokibotWorkerProposal {
  return {
    id: proposalId(workerId, type, title, now),
    workerId,
    type,
    title,
    rationale,
    confidence: clamp(confidence, 0, 1),
    status: 'queued',
    createdAt: now,
    expiresAt: now + PROPOSAL_TTL_MS,
    suggestedPatch,
  };
}

function mergeWorkerProposals(
  state: KokibotWorkerState,
  generated: KokibotWorkerProposal[],
  runs: KokibotWorkerRun[],
  now: number,
): KokibotWorkerState {
  const byId = new Map<string, KokibotWorkerProposal>();
  for (const p of sanitizeWorkerState(state, now).proposals) byId.set(p.id, p);
  for (const p of generated) {
    const old = byId.get(p.id);
    byId.set(p.id, old && old.status !== 'expired' ? { ...p, status: old.status } : p);
  }
  const runByWorker = new Map<string, KokibotWorkerRun>();
  for (const r of state.runs) runByWorker.set(r.workerId, r);
  for (const r of runs) runByWorker.set(r.workerId, r);
  return sanitizeWorkerState({
    version: 1,
    proposals: [...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, PROPOSAL_CAP),
    runs: [...runByWorker.values()].sort((a, b) => b.lastCheckedAt - a.lastCheckedAt),
  }, now);
}

function run(workerId: KokibotSubBotId, now: number, generated: KokibotWorkerProposal[], telemetrySummary: string): KokibotWorkerRun {
  return {
    workerId,
    lastCheckedAt: now,
    nextCheckAt: now + WORKER_CHECK_COOLDOWN_MS,
    generatedProposalIds: generated.map((p) => p.id),
    blockedReason: null,
    telemetrySummary,
  };
}

export function runKokibotWorkerChecks(
  state: KokibotWorkerState,
  telemetry: KokibotWorkerTelemetry,
  now = Date.now(),
): KokibotWorkerState {
  const generated: KokibotWorkerProposal[] = [];
  const runs: KokibotWorkerRun[] = [];
  const paperValue = Math.max(1, telemetry.paper.currentValueUsd);
  const costDragPct = telemetry.paper.estimatedCostUsd > 0 ? (telemetry.paper.estimatedCostUsd / paperValue) * 100 : 0;
  const recentCostBlocks = telemetry.recentDecisions.filter((d) => d.blocked && /cost|profitability|edge/i.test(d.blockReason ?? '')).length;
  const recentTaxBlocks = telemetry.recentDecisions.filter((d) => /tax/i.test(d.blockReason ?? '') || d.costs.taxDragUsd > 0).length;
  const recentTurnover = telemetry.recentDecisions.reduce((sum, d) => sum + Math.max(0, d.features.turnoverPct), 0);

  const costProps = costDragPct > 0.5 || recentCostBlocks > 0 || recentTurnover > 50
    ? [proposal('cost', 'reduce_churn', 'Reduce churn before the next paper run', `Cost drag is ${costDragPct.toFixed(2)}% with ${recentCostBlocks} recent cost/profitability blocks.`, 0.72, now, { minTradeUsd: 35, maxTurnoverPct: 0.25, maxTrades: 4, note: 'Cost Bot defensive churn reduction.' })]
    : [proposal('cost', 'collect_forward_days', 'Keep collecting cost telemetry', `Cost drag is ${costDragPct.toFixed(2)}%; no immediate churn reduction is required.`, 0.38, now)];
  generated.push(...costProps);
  runs.push(run('cost', now, costProps, `costDrag=${costDragPct.toFixed(2)}%, costBlocks=${recentCostBlocks}`));

  const taxProps = recentTaxBlocks > 0
    ? [proposal('tax', 'tax_suppression', 'Suppress tax-drag sells harder', `${recentTaxBlocks} recent decisions involved tax drag or tax-blocked sells.`, 0.68, now, { minTradeUsd: 35, maxTrades: 4, note: 'Tax Bot defensive sell suppression.' })]
    : [proposal('tax', 'collect_forward_days', 'Keep watching tax drag', 'No recent tax-drag sell pressure is visible.', 0.34, now)];
  generated.push(...taxProps);
  runs.push(run('tax', now, taxProps, `taxBlocks=${recentTaxBlocks}`));

  const drawdown = telemetry.paper.maxDrawdownPct ?? 0;
  const riskProps = drawdown < -8 || (telemetry.paper.algoVsHoldPct ?? 0) < -3
    ? [proposal('risk', 'stand_down', 'Stand down after drawdown pressure', `Paper drawdown is ${drawdown.toFixed(1)}% and alpha vs hold is ${(telemetry.paper.algoVsHoldPct ?? 0).toFixed(1)}pp.`, 0.74, now, { strategy: 'passive', maxTurnoverPct: 0.2, maxTrades: 3, note: 'Risk Bot paper stand-down.' })]
    : [proposal('risk', 'collect_forward_days', 'Keep watching drawdown and exposure', `Max drawdown is ${drawdown.toFixed(1)}%; no defensive stand-down is required yet.`, 0.36, now)];
  generated.push(...riskProps);
  runs.push(run('risk', now, riskProps, `drawdown=${drawdown.toFixed(1)}%, alpha=${(telemetry.paper.algoVsHoldPct ?? 0).toFixed(1)}pp`));

  const regimeTitle = telemetry.regime ? `Observe ${telemetry.regime} regime` : 'Collect regime telemetry';
  const regimeProps = [proposal('regime', 'observe_regime', regimeTitle, `Current regime is ${telemetry.regime ?? 'unknown'} with volatility ${telemetry.volatilityPct?.toFixed(1) ?? 'unknown'}%.`, 0.42, now)];
  generated.push(...regimeProps);
  runs.push(run('regime', now, regimeProps, `regime=${telemetry.regime ?? 'unknown'}`));

  const mistakeProps = telemetry.reviewableDecisions > 0
    ? [proposal('mistake', 'review_outcomes', 'Review matured paper decisions', `${telemetry.reviewableDecisions} paper decisions are old enough for outcome review.`, 0.7, now)]
    : [proposal('mistake', 'collect_forward_days', 'Collect more forward paper days', 'No 7/14/30-day decision window is mature yet.', 0.4, now)];
  generated.push(...mistakeProps);
  runs.push(run('mistake', now, mistakeProps, `reviewable=${telemetry.reviewableDecisions}`));

  const simProps = telemetry.rejectedResearchCount > 0 || telemetry.labStatus === 'fails'
    ? [proposal('simulation', 'reject_overfit', 'Keep passive until lab failures clear', `Simulation status is ${telemetry.labStatus ?? 'unknown'} with ${telemetry.rejectedResearchCount} rejected research result(s).`, 0.75, now, { strategy: 'passive', maxTurnoverPct: 0.2, maxTrades: 3, note: 'Simulation Bot stand-down.' })]
    : telemetry.pendingResearchCount > 0
      ? [proposal('simulation', 'run_validation', 'Run pending research validations', `${telemetry.pendingResearchCount} research hypothesis/hypotheses are ready or queued.`, 0.62, now)]
      : [proposal('simulation', 'collect_forward_days', 'Keep simulation watch active', `Simulation status is ${telemetry.labStatus ?? 'unknown'}; no pending research validations.`, 0.42, now)];
  generated.push(...simProps);
  runs.push(run('simulation', now, simProps, `lab=${telemetry.labStatus ?? 'unknown'}, pendingResearch=${telemetry.pendingResearchCount}`));

  return mergeWorkerProposals(state, generated, runs, now);
}

export function markSafeWorkerProposalsApplied(
  state: KokibotWorkerState,
  buildChannel: BuildChannel,
  mode: 'off' | 'paper' | 'live',
  killed: boolean,
  autonomyEnabled: boolean,
  now = Date.now(),
): KokibotWorkerState {
  const allowed = buildChannel === 'lab' && mode === 'paper' && !killed && autonomyEnabled;
  const next = sanitizeWorkerState(state, now);
  return {
    ...next,
    proposals: next.proposals.map((p) => {
      if (p.status !== 'queued' || p.expiresAt <= now || !p.suggestedPatch) return p;
      const safe = p.suggestedPatch.strategy === 'passive' ||
        typeof p.suggestedPatch.minTradeUsd === 'number' ||
        typeof p.suggestedPatch.maxTurnoverPct === 'number' ||
        typeof p.suggestedPatch.maxTrades === 'number';
      return safe ? { ...p, status: allowed ? 'applied' : 'blocked' } : p;
    }),
  };
}

function proposalHasDefensivePatch(proposal: KokibotWorkerProposal): boolean {
  const patch = proposal.suggestedPatch;
  if (!patch) return false;
  return patch.strategy === 'passive' ||
    typeof patch.minTradeUsd === 'number' ||
    typeof patch.maxTurnoverPct === 'number' ||
    typeof patch.maxTrades === 'number';
}

function controllerAutoApplyScore(proposal: KokibotWorkerProposal): number {
  const patch = proposal.suggestedPatch;
  if (!patch || !proposalHasDefensivePatch(proposal)) return 0;
  let score = proposal.confidence;
  if (patch.strategy === 'passive') score += 0.04;
  if (typeof patch.maxTurnoverPct === 'number' || typeof patch.maxTrades === 'number') score += 0.02;
  if (proposal.type === 'stand_down' || proposal.type === 'reject_overfit') score += 0.03;
  if (proposal.type === 'run_validation' || proposal.type === 'collect_forward_days' || proposal.type === 'observe_regime') score -= 0.3;
  return clamp(score, 0, 1);
}

export function classifyKokibotWorkerProposal(
  proposal: KokibotWorkerProposal,
  context: KokibotProposalClassificationContext,
): KokibotProposalClassification {
  const autoApplyScore = controllerAutoApplyScore(proposal);
  if (proposal.status === 'applied') {
    return { eligibility: 'applied', reason: 'Already applied', autoApplyScore };
  }
  if (proposal.status !== 'queued' || proposal.expiresAt <= context.now) {
    return { eligibility: 'inactive', reason: proposal.status === 'expired' || proposal.expiresAt <= context.now ? 'Expired' : proposal.status, autoApplyScore };
  }
  if (!proposalHasDefensivePatch(proposal)) {
    return { eligibility: 'watch_only', reason: 'Watch-only, no guardrail change', autoApplyScore };
  }

  const safetyAllowed =
    context.buildChannel === 'lab' &&
    context.mode === 'paper' &&
    context.killed !== true &&
    context.autonomyEnabled;
  if (!safetyAllowed) {
    return { eligibility: 'safety_blocked', reason: 'Safety gate not open', autoApplyScore };
  }
  if (autoApplyScore < CONTROLLER_AUTO_APPLY_MIN_CONFIDENCE) {
    return { eligibility: 'low_confidence', reason: 'Below auto confidence threshold', autoApplyScore };
  }
  return context.controllerAutoApplyEnabled
    ? { eligibility: 'auto_eligible', reason: 'Will auto-apply', autoApplyScore }
    : { eligibility: 'manual_eligible', reason: 'Manual apply only', autoApplyScore };
}

export function markControllerAutoApplyProposals(
  state: KokibotWorkerState,
  buildChannel: BuildChannel,
  mode: 'off' | 'paper' | 'live',
  killed: boolean,
  autonomyEnabled: boolean,
  controllerAutoApplyEnabled: boolean,
  now = Date.now(),
): KokibotWorkerState {
  const allowed = buildChannel === 'lab' && mode === 'paper' && !killed && autonomyEnabled && controllerAutoApplyEnabled;
  const next = sanitizeWorkerState(state, now);
  if (!allowed) return next;
  return {
    ...next,
    proposals: next.proposals.map((p) => {
      const classification = classifyKokibotWorkerProposal(p, {
        buildChannel,
        mode,
        killed,
        autonomyEnabled,
        controllerAutoApplyEnabled,
        now,
      });
      return classification.eligibility === 'auto_eligible'
        ? { ...p, status: 'applied' }
        : p;
    }),
  };
}

function proposalSummary(proposals: KokibotWorkerProposal[], context: KokibotProposalClassificationContext): KokibotProposalSummary {
  const summary: KokibotProposalSummary = {
    openTotal: proposals.length,
    autoEligibleQueued: 0,
    manualEligibleQueued: 0,
    watchOnlyQueued: 0,
    lowConfidenceQueued: 0,
    safetyBlockedQueued: 0,
    appliedTotal: 0,
  };
  for (const proposal of proposals) {
    const { eligibility } = classifyKokibotWorkerProposal(proposal, context);
    if (eligibility === 'auto_eligible') summary.autoEligibleQueued += 1;
    if (eligibility === 'auto_eligible' || eligibility === 'manual_eligible' || eligibility === 'low_confidence') {
      summary.manualEligibleQueued += 1;
    }
    if (eligibility === 'watch_only') summary.watchOnlyQueued += 1;
    else if (eligibility === 'low_confidence') summary.lowConfidenceQueued += 1;
    else if (eligibility === 'safety_blocked') summary.safetyBlockedQueued += 1;
    else if (eligibility === 'applied') summary.appliedTotal += 1;
  }
  return summary;
}

function latestLesson(lessons: LearningLesson[], kind: LearningLessonKind): LearningLesson | null {
  return lessons.find((l) => l.kind === kind) ?? null;
}

function subBot(
  id: KokibotSubBotId,
  label: string,
  lesson: LearningLesson | null,
  fallback: string,
  autonomousWorker: boolean,
  proposals: KokibotWorkerProposal[],
  runInfo: KokibotWorkerRun | null,
): KokibotSubBotReport {
  const active = proposals.find((p) => p.workerId === id && (p.status === 'queued' || p.status === 'applied')) ?? null;
  const confidence = Math.max(lesson?.confidence ?? 0, active?.confidence ?? 0);
  const actionable = active && active.suggestedPatch !== null && active.status !== 'blocked';
  return {
    id,
    label,
    status: active?.status === 'blocked' ? 'blocked' : actionable ? 'actionable' : lesson ? (confidence >= 0.6 ? 'warning' : 'watching') : 'checking',
    verdict: active?.rationale ?? lesson?.recommendation ?? fallback,
    confidence,
    latestLesson: lesson?.recommendation ?? null,
    autonomousWorker,
    lastCheckedAt: runInfo?.lastCheckedAt ?? null,
    nextAction: active?.title ?? fallback,
    proposalCount: proposals.filter((p) => p.workerId === id && (p.status === 'queued' || p.status === 'applied')).length,
    activeProposal: active,
  };
}

export function buildKokibotCrewReport(args: {
  buildChannel: BuildChannel;
  state: LearningState;
  controller: AdaptiveControllerDecision;
  labStatus?: string | null;
  realReadiness?: string | null;
  workerState?: KokibotWorkerState | null;
  mode?: 'off' | 'paper' | 'live';
  killed?: boolean;
  asOf: number;
}): KokibotCrewReport {
  const lessons = [...args.state.lessons].sort((a, b) => b.confidence * b.strength - a.confidence * a.strength);
  const workers = args.buildChannel === 'lab' && args.state.autonomousWorkersEnabled;
  const workerState = sanitizeWorkerState(args.workerState ?? DEFAULT_WORKER_STATE, args.asOf);
  const classificationContext: KokibotProposalClassificationContext = {
    buildChannel: args.buildChannel,
    mode: args.mode ?? 'off',
    killed: args.killed ?? false,
    autonomyEnabled: args.state.autonomyEnabled,
    controllerAutoApplyEnabled: args.state.controllerAutoApplyEnabled,
    now: args.asOf,
  };
  const proposals = workerState.proposals
    .filter((p) => p.status === 'queued' || p.status === 'applied')
    .map((p) => {
      const classification = classifyKokibotWorkerProposal(p, classificationContext);
      return {
        ...p,
        eligibility: classification.eligibility,
        eligibilityReason: classification.reason,
        autoApplyScore: classification.autoApplyScore,
      };
    });
  const proposalCounts = proposalSummary(proposals, classificationContext);
  const runByWorker = new Map(workerState.runs.map((r) => [r.workerId, r]));
  const subBots: KokibotSubBotReport[] = [
    subBot('cost', 'Cost Bot', latestLesson(lessons, 'cost_drag') ?? latestLesson(lessons, 'overtrade'), 'Watching modeled fees, spread, slippage, and churn.', workers, proposals, runByWorker.get('cost') ?? null),
    subBot('tax', 'Tax Bot', latestLesson(lessons, 'tax_drag'), 'Watching sell decisions for tax drag.', workers, proposals, runByWorker.get('tax') ?? null),
    subBot('risk', 'Risk Bot', latestLesson(lessons, 'risk') ?? latestLesson(lessons, 'stand_down'), 'Watching drawdown, exposure, and guardrails.', workers, proposals, runByWorker.get('risk') ?? null),
    subBot('regime', 'Regime Bot', latestLesson(lessons, 'regime'), 'Comparing lessons across market regimes.', false, proposals, runByWorker.get('regime') ?? null),
    subBot('mistake', 'Mistake Bot', lessons[0] ?? null, 'Waiting for reviewable paper outcomes.', false, proposals, runByWorker.get('mistake') ?? null),
    {
      id: 'simulation',
      label: 'Simulation Bot',
      status: proposals.some((p) => p.workerId === 'simulation' && p.suggestedPatch) ? 'actionable' : args.labStatus === 'passes' ? 'ready' : args.labStatus === 'fails' ? 'blocked' : 'watching',
      verdict: proposals.find((p) => p.workerId === 'simulation')?.rationale ?? (args.labStatus ? `Simulation Lab status: ${args.labStatus}.` : 'Simulation Lab has not reported yet.'),
      confidence: Math.max(proposals.find((p) => p.workerId === 'simulation')?.confidence ?? 0, args.labStatus === 'passes' ? 0.75 : args.labStatus === 'fails' ? 0.4 : 0.5),
      latestLesson: null,
      autonomousWorker: false,
      lastCheckedAt: runByWorker.get('simulation')?.lastCheckedAt ?? null,
      nextAction: proposals.find((p) => p.workerId === 'simulation')?.title ?? 'Run simulation checks',
      proposalCount: proposals.filter((p) => p.workerId === 'simulation').length,
      activeProposal: proposals.find((p) => p.workerId === 'simulation') ?? null,
    },
    {
      id: 'controller',
      label: 'Controller',
      status: args.controller.applied ? 'ready' : 'watching',
      verdict: args.controller.notes.join(' '),
      confidence: args.controller.applied ? 0.7 : 0.35,
      latestLesson: args.controller.notes[0] ?? null,
      autonomousWorker: args.buildChannel === 'lab' && args.state.autonomyEnabled,
      lastCheckedAt: args.asOf,
      nextAction: args.controller.notes[0] ?? 'Review queued worker proposals',
      proposalCount: proposals.filter((p) => p.suggestedPatch && (p.status === 'queued' || p.status === 'applied')).length,
      activeProposal: proposals.find((p) => p.suggestedPatch && (p.status === 'queued' || p.status === 'applied')) ?? null,
    },
  ];
  const openProposalCount = proposals.length;
  return {
    buildChannel: args.buildChannel,
    experimental: args.buildChannel === 'lab',
    autonomyEnabled: args.state.autonomyEnabled,
    autonomousWorkersEnabled: args.state.autonomousWorkersEnabled,
    controllerAutoApplyEnabled: args.state.controllerAutoApplyEnabled,
    controller: args.controller,
    subBots,
    proposals,
    proposalSummary: proposalCounts,
    openProposalCount,
    canApplySafeProposals:
      args.buildChannel === 'lab' &&
      args.state.autonomyEnabled &&
      args.mode === 'paper' &&
      args.killed !== true &&
      proposalCounts.manualEligibleQueued > 0,
    decisionsTracked: args.state.decisions.length,
    outcomesReviewed: args.state.outcomes.length,
    lessons,
    summary:
      args.buildChannel === 'lab'
        ? `Kokibot Lab is tracking ${args.state.decisions.length} decisions, ${args.state.lessons.length} active lessons, and ${openProposalCount} worker proposal${openProposalCount === 1 ? '' : 's'}.`
        : 'Adaptive learning is visible for diagnostics, but automatic adaptation is disabled outside the Lab build.',
    asOf: args.asOf,
  };
}
