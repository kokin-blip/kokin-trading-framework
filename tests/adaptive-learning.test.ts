import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AUTO_TRADE_GUARDRAILS,
  appendLearningDecisions,
  applyAdaptivePaperController,
  buildKokibotCrewReport,
  classifyKokibotWorkerProposal,
  decisionSnapshotsFromPaperResult,
  markControllerAutoApplyProposals,
  markSafeWorkerProposalsApplied,
  runKokibotWorkerChecks,
  scoreLearningOutcome,
  updateLearningLessons,
  type PaperResult,
  type KokibotWorkerState,
  type KokibotWorkerTelemetry,
} from '../src/core/execution';

function paperResult(over: Partial<PaperResult> = {}): PaperResult {
  return {
    trades: [],
    positions: [],
    turnoverUsd: 0,
    costEstimate: { turnoverUsd: 0, totalCostUsd: 0, costPctOfTurnover: 0, warnings: [], trades: [] },
    skippedTrades: [],
    warnings: [],
    cashUsd: 0,
    at: 1_700_000_000_000,
    ...over,
  };
}

function snapshots(result: PaperResult) {
  return decisionSnapshotsFromPaperResult(result, {
    now: result.at,
    strategy: 'trendvol',
    accountSizeUsd: 500,
    botReturnPct: 2,
    holdReturnPct: 1,
    algoVsHoldPct: 1,
    maxDrawdownPct: -3,
    regime: 'sideways',
    guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
  });
}

describe('adaptive learning snapshots', () => {
  it('creates decision snapshots for trades, blocked trades, and holds', () => {
    const trade = snapshots(paperResult({
      trades: [{
        id: 't1',
        assetId: 'BTC',
        symbol: 'BTC',
        side: 'buy',
        action: 'BUY',
        reasonCode: 'BUY_ENTRY_SIGNAL_CONFIRMED',
        amountUsd: 75,
        reason: 'signal',
        explanation: 'entry',
        notice: 'buy',
        riskCheckResult: null,
        quantity: 0.001,
        at: 1_700_000_000_000,
      }],
      turnoverUsd: 75,
      costEstimate: { turnoverUsd: 75, totalCostUsd: 1, costPctOfTurnover: 1.3, warnings: [], trades: [] },
    }));
    const blocked = snapshots(paperResult({
      skippedTrades: [{ assetId: 'ETH', symbol: 'ETH', side: 'sell', amountUsd: 20, reason: 'expected edge below estimated cost buffer' }],
    }));
    const hold = snapshots(paperResult());

    expect(trade[0]?.kind).toBe('trade');
    expect(blocked[0]?.kind).toBe('blocked_trade');
    expect(blocked[0]?.blocked).toBe(true);
    expect(hold[0]?.kind).toBe('hold');
  });

  it('deduplicates appended decisions by id', () => {
    const [snap] = snapshots(paperResult());
    const state = appendLearningDecisions({ version: 1, autonomyEnabled: false, autonomousWorkersEnabled: false, controllerAutoApplyEnabled: false, decisions: [], outcomes: [], lessons: [] }, [snap!, snap!]);

    expect(state.decisions).toHaveLength(1);
  });
});

describe('adaptive outcome scoring and lessons', () => {
  it('marks underperformance vs hold/passive after drawdown penalty as a mistake', () => {
    const [snapshot] = snapshots(paperResult({
      trades: [{
        id: 't2',
        assetId: 'SOL',
        symbol: 'SOL',
        side: 'buy',
        action: 'BUY',
        reasonCode: 'BUY_ENTRY_SIGNAL_CONFIRMED',
        amountUsd: 90,
        reason: 'signal',
        explanation: 'entry',
        notice: 'buy',
        riskCheckResult: null,
        quantity: 1,
        at: 1_700_000_000_000,
      }],
      turnoverUsd: 150,
    }));
    const outcome = scoreLearningOutcome({
      snapshot: snapshot!,
      reviewedAt: snapshot!.at + 7 * 86_400_000,
      windowDays: 7,
      botReturnPct: -2,
      holdReturnPct: 3,
      passiveReturnPct: 2,
      maxDrawdownPct: -12,
    });

    expect(outcome.verdict).toBe('mistake');
    expect(outcome.drawdownPenaltyPct).toBe(4);
  });

  it('tracks missed opportunities separately from mistakes', () => {
    const [snapshot] = snapshots(paperResult());
    const outcome = scoreLearningOutcome({
      snapshot: snapshot!,
      reviewedAt: snapshot!.at + 7 * 86_400_000,
      windowDays: 7,
      botReturnPct: 0,
      holdReturnPct: 5,
      passiveReturnPct: 4,
    });

    expect(outcome.verdict).toBe('missed_opportunity');
    expect(outcome.missedOpportunityPct).toBe(5);
  });

  it('strengthens repeated lessons and decays stale lessons', () => {
    const [snapshot] = snapshots(paperResult({ turnoverUsd: 200 }));
    const outcome = scoreLearningOutcome({
      snapshot: snapshot!,
      reviewedAt: snapshot!.at + 7 * 86_400_000,
      windowDays: 7,
      botReturnPct: -1,
      holdReturnPct: 5,
      passiveReturnPct: 4,
    });
    const first = updateLearningLessons([], [snapshot!], [outcome], outcome.reviewedAt);
    const second = updateLearningLessons(first, [snapshot!], [outcome], outcome.reviewedAt + 46 * 86_400_000);

    expect(first[0]?.strength).toBeGreaterThan(0);
    expect(second[0]?.occurrences).toBe(2);
    expect(second[0]?.strength).toBeLessThan(1);
  });
});

describe('adaptive paper controller', () => {
  it('stays inactive outside Lab paper mode or when killed/autonomy is off', () => {
    const base = {
      buildChannel: 'stable' as const,
      mode: 'paper' as const,
      killed: false,
      autonomyEnabled: true,
      baseStrategy: 'auto' as const,
      guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
      lessons: [],
    };

    expect(applyAdaptivePaperController(base).applied).toBe(false);
    expect(applyAdaptivePaperController({ ...base, buildChannel: 'lab', mode: 'live' }).applied).toBe(false);
    expect(applyAdaptivePaperController({ ...base, buildChannel: 'lab', killed: true }).applied).toBe(false);
    expect(applyAdaptivePaperController({ ...base, buildChannel: 'lab', autonomyEnabled: false }).applied).toBe(false);
  });

  it('applies only bounded paper guardrail changes in Lab', () => {
    const decision = applyAdaptivePaperController({
      buildChannel: 'lab',
      mode: 'paper',
      killed: false,
      autonomyEnabled: true,
      baseStrategy: 'auto',
      guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
      lessons: [{
        id: 'cost',
        kind: 'cost_drag',
        key: 'cost:trendvol:sideways:trade',
        strength: 1,
        confidence: 0.8,
        occurrences: 5,
        lastUpdatedAt: Date.now(),
        decayHalfLifeDays: 45,
        recommendation: 'Raise edge/cost requirements.',
      }],
    });

    expect(decision.applied).toBe(true);
    expect(decision.guardrails.maxTurnoverPct).toBeLessThan(DEFAULT_AUTO_TRADE_GUARDRAILS.maxTurnoverPct);
    expect(decision.guardrails.maxTrades).toBeLessThanOrEqual(DEFAULT_AUTO_TRADE_GUARDRAILS.maxTrades);
  });
});

function workerState(): KokibotWorkerState {
  return { version: 1, proposals: [], runs: [] };
}

function telemetry(over: Partial<KokibotWorkerTelemetry> = {}): KokibotWorkerTelemetry {
  return {
    paper: {
      currentValueUsd: 500,
      returnPct: 0,
      holdReturnPct: 0,
      algoVsHoldPct: 0,
      maxDrawdownPct: 0,
      tradeCount: 0,
      estimatedCostUsd: 0,
    },
    recentDecisions: [],
    reviewableDecisions: 0,
    labStatus: 'passes',
    rejectedResearchCount: 0,
    pendingResearchCount: 0,
    regime: 'calm',
    volatilityPct: 40,
    ...over,
  };
}

describe('kokibot worker initiative', () => {
  it('generates active proposals even before matured lessons exist', () => {
    const state = runKokibotWorkerChecks(workerState(), telemetry(), 1_700_000_000_000);

    expect(state.proposals.length).toBeGreaterThanOrEqual(6);
    expect(state.runs.map((r) => r.workerId).sort()).toEqual(['cost', 'mistake', 'regime', 'risk', 'simulation', 'tax']);
    expect(state.proposals.some((p) => p.type === 'collect_forward_days')).toBe(true);
  });

  it('cost bot proposes defensive churn reduction when cost drag is high', () => {
    const state = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: 0,
        holdReturnPct: 0,
        algoVsHoldPct: 0,
        maxDrawdownPct: 0,
        tradeCount: 8,
        estimatedCostUsd: 6,
      },
    }), 1_700_000_000_000);
    const cost = state.proposals.find((p) => p.workerId === 'cost' && p.type === 'reduce_churn');

    expect(cost?.suggestedPatch?.minTradeUsd).toBeGreaterThan(DEFAULT_AUTO_TRADE_GUARDRAILS.minTradeUsd);
    expect(cost?.suggestedPatch?.maxTurnoverPct).toBeLessThan(DEFAULT_AUTO_TRADE_GUARDRAILS.maxTurnoverPct);
  });

  it('risk bot proposes paper stand-down on drawdown pressure', () => {
    const state = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: -10,
        holdReturnPct: -2,
        algoVsHoldPct: -8,
        maxDrawdownPct: -12,
        tradeCount: 3,
        estimatedCostUsd: 1,
      },
    }), 1_700_000_000_000);
    const risk = state.proposals.find((p) => p.workerId === 'risk' && p.type === 'stand_down');

    expect(risk?.suggestedPatch?.strategy).toBe('passive');
  });

  it('controller ignores queued proposals until safety-gated apply marks them active', () => {
    const now = 1_700_000_000_000;
    const proposed = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: 0,
        holdReturnPct: 0,
        algoVsHoldPct: 0,
        maxDrawdownPct: 0,
        tradeCount: 8,
        estimatedCostUsd: 6,
      },
    }), now);
    const queued = applyAdaptivePaperController({
      buildChannel: 'lab',
      mode: 'paper',
      killed: false,
      autonomyEnabled: true,
      baseStrategy: 'auto',
      guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
      lessons: [],
      proposals: proposed.proposals,
      now: now + 1,
    });
    const appliedState = markSafeWorkerProposalsApplied(proposed, 'lab', 'paper', false, true, now + 1);
    const applied = applyAdaptivePaperController({
      buildChannel: 'lab',
      mode: 'paper',
      killed: false,
      autonomyEnabled: true,
      baseStrategy: 'auto',
      guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS,
      lessons: [],
      proposals: appliedState.proposals,
      now: now + 2,
    });

    expect(queued.guardrails.maxTurnoverPct).toBe(DEFAULT_AUTO_TRADE_GUARDRAILS.maxTurnoverPct);
    expect(applied.guardrails.maxTurnoverPct).toBeLessThan(DEFAULT_AUTO_TRADE_GUARDRAILS.maxTurnoverPct);
  });

  it('stable and live modes cannot apply worker proposals', () => {
    const proposed = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: -10,
        holdReturnPct: -2,
        algoVsHoldPct: -8,
        maxDrawdownPct: -12,
        tradeCount: 3,
        estimatedCostUsd: 1,
      },
    }), 1_700_000_000_000);

    expect(markSafeWorkerProposalsApplied(proposed, 'stable', 'paper', false, true).proposals.some((p) => p.status === 'applied')).toBe(false);
    expect(markSafeWorkerProposalsApplied(proposed, 'lab', 'live', false, true).proposals.some((p) => p.status === 'applied')).toBe(false);
  });

  it('controller auto-apply only marks high-confidence safe paper proposals', () => {
    const now = 1_700_000_000_000;
    const proposed = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: -10,
        holdReturnPct: -2,
        algoVsHoldPct: -8,
        maxDrawdownPct: -12,
        tradeCount: 8,
        estimatedCostUsd: 6,
      },
      pendingResearchCount: 2,
    }), now);
    const autoApplied = markControllerAutoApplyProposals(proposed, 'lab', 'paper', false, true, true, now + 1);

    expect(autoApplied.proposals.some((p) => p.status === 'applied' && p.suggestedPatch)).toBe(true);
    expect(autoApplied.proposals.some((p) => p.status === 'applied' && !p.suggestedPatch)).toBe(false);
    expect(markControllerAutoApplyProposals(proposed, 'lab', 'paper', false, true, false, now + 1).proposals.some((p) => p.status === 'applied')).toBe(false);
    expect(markControllerAutoApplyProposals(proposed, 'lab', 'live', false, true, true, now + 1).proposals.some((p) => p.status === 'applied')).toBe(false);
  });

  it('classifies worker proposals by controller eligibility', () => {
    const now = 1_700_000_000_000;
    const proposed = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: -10,
        holdReturnPct: -2,
        algoVsHoldPct: -8,
        maxDrawdownPct: -12,
        tradeCount: 8,
        estimatedCostUsd: 6,
      },
    }), now);
    const risk = proposed.proposals.find((p) => p.workerId === 'risk' && p.suggestedPatch)!;
    const watch = proposed.proposals.find((p) => p.workerId === 'regime')!;
    const context = {
      buildChannel: 'lab' as const,
      mode: 'paper' as const,
      killed: false,
      autonomyEnabled: true,
      controllerAutoApplyEnabled: true,
      now: now + 1,
    };

    expect(classifyKokibotWorkerProposal(risk, context).eligibility).toBe('auto_eligible');
    expect(classifyKokibotWorkerProposal({ ...risk, confidence: 0.2 }, context).eligibility).toBe('low_confidence');
    expect(classifyKokibotWorkerProposal(watch, context).eligibility).toBe('watch_only');
    expect(classifyKokibotWorkerProposal({ ...risk, status: 'applied' }, context).eligibility).toBe('applied');
    expect(classifyKokibotWorkerProposal(risk, { ...context, buildChannel: 'stable' }).eligibility).toBe('safety_blocked');
    expect(classifyKokibotWorkerProposal(risk, { ...context, mode: 'live' }).eligibility).toBe('safety_blocked');
  });

  it('crew report exposes proposal summary counts without treating watch-only as approval work', () => {
    const now = 1_700_000_000_000;
    const proposed = runKokibotWorkerChecks(workerState(), telemetry({
      paper: {
        currentValueUsd: 500,
        returnPct: -10,
        holdReturnPct: -2,
        algoVsHoldPct: -8,
        maxDrawdownPct: -12,
        tradeCount: 8,
        estimatedCostUsd: 6,
      },
    }), now);
    const report = buildKokibotCrewReport({
      buildChannel: 'lab',
      state: { version: 1, autonomyEnabled: true, autonomousWorkersEnabled: true, controllerAutoApplyEnabled: true, decisions: [], outcomes: [], lessons: [] },
      controller: { applied: false, strategy: 'auto', guardrails: DEFAULT_AUTO_TRADE_GUARDRAILS, notes: [] },
      workerState: proposed,
      mode: 'paper',
      killed: false,
      asOf: now + 1,
    });

    expect(report.proposalSummary.openTotal).toBe(report.openProposalCount);
    expect(report.proposalSummary.watchOnlyQueued).toBeGreaterThan(0);
    expect(report.proposalSummary.autoEligibleQueued).toBeGreaterThan(0);
    expect(report.proposalSummary.manualEligibleQueued).toBeGreaterThanOrEqual(report.proposalSummary.autoEligibleQueued);
    expect(report.proposals.every((p) => typeof p.eligibilityReason === 'string')).toBe(true);
  });
});
