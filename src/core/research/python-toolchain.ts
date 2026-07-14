import { resolveVenueCostProfile, type VenueCostProfile } from '../execution/realism';
import type { BuildChannel, KokibotWorkerProposal, KokibotWorkerRun, ResearchInboxState } from '../execution';
import type { StrategyBacktestResult, StrategyMetrics } from '../execution/strategy-backtest';

export const PYTHON_RESEARCH_SCHEMA_VERSION = 1;

export interface PythonResearchAsset {
  assetId: string;
  points: number;
  firstTimeS: number | null;
  lastTimeS: number | null;
}

export interface PythonResearchClose {
  timeS: number;
  close: number;
}

export type PythonResearchTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '6h' | '1d';

export interface PythonResearchOhlc {
  timeS: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface PythonResearchTrackMetric {
  metrics: StrategyMetrics;
  turnoverUsd: number;
  costUsd: number;
  events: number;
  equity: { t: number; value: number }[];
}

export interface PythonResearchStrategyMetrics {
  days: number;
  assets: string[];
  rebalanceEveryDays: number;
  tracks: Record<'hold' | 'passive' | 'signal' | 'momentum' | 'voltarget' | 'trendvol', PythonResearchTrackMetric>;
  significance: StrategyBacktestResult['significance'];
  walkForward: StrategyBacktestResult['walkForward'];
}

export interface PythonResearchDataset {
  schemaVersion: 1;
  exportedAt: number;
  source: {
    buildChannel: BuildChannel;
    dbPath: string;
    dataSource: 'local_lab_db';
    secretsIncluded: false;
  };
  assets: PythonResearchAsset[];
  dailyCloses: Record<string, PythonResearchClose[]>;
  timeframes: {
    available: PythonResearchTimeframe[];
    preferred: PythonResearchTimeframe[];
    strategyTimeframe: PythonResearchTimeframe;
    tags: string[];
  };
  ohlcByTimeframe: Partial<Record<PythonResearchTimeframe, Record<string, PythonResearchOhlc[]>>>;
  baseMix: { assetId: string; weight: number }[];
  costProfile: VenueCostProfile;
  simulationSettings: {
    warmup: number;
    rebalanceEveryDays: number;
    accountSizesUsd: number[];
  };
  strategyMetrics: PythonResearchStrategyMetrics | null;
  researchInbox: ResearchInboxState | null;
  workerState: {
    proposals: KokibotWorkerProposal[];
    runs: KokibotWorkerRun[];
  };
}

export interface PythonResearchResult {
  schemaVersion: 1;
  generatedAt: number;
  evidenceOnly: true;
  mutates: {
    liveExecution: false;
    realReadiness: false;
    controllerGuardrails: false;
    workerProposals: false;
  };
  analyses: Record<string, unknown>;
  recommendations: string[];
  report: {
    htmlPath: string | null;
    figures: string[];
  };
}

export function pythonResearchAvailable(buildChannel: BuildChannel): boolean {
  return buildChannel === 'lab';
}

export function sanitizeResearchDataset(input: PythonResearchDataset): PythonResearchDataset {
  const costProfile = resolveVenueCostProfile(input.costProfile);
  return {
    schemaVersion: 1,
    exportedAt: Number.isFinite(input.exportedAt) ? input.exportedAt : Date.now(),
    source: {
      buildChannel: input.source.buildChannel === 'lab' ? 'lab' : 'stable',
      dbPath: input.source.dbPath,
      dataSource: 'local_lab_db',
      secretsIncluded: false,
    },
    assets: input.assets.map((a) => ({
      assetId: String(a.assetId),
      points: Math.max(0, Math.floor(a.points)),
      firstTimeS: typeof a.firstTimeS === 'number' && Number.isFinite(a.firstTimeS) ? a.firstTimeS : null,
      lastTimeS: typeof a.lastTimeS === 'number' && Number.isFinite(a.lastTimeS) ? a.lastTimeS : null,
    })),
    dailyCloses: Object.fromEntries(
      Object.entries(input.dailyCloses).map(([assetId, rows]) => [
        assetId,
        rows
          .filter((r) => Number.isFinite(r.timeS) && Number.isFinite(r.close) && r.close > 0)
          .map((r) => ({ timeS: r.timeS, close: r.close })),
      ]),
    ),
    timeframes: sanitizeTimeframes(input.timeframes ?? { available: ['1d'], preferred: ['15m', '1h', '4h', '1d'], strategyTimeframe: '1d', tags: [] }),
    ohlcByTimeframe: sanitizeOhlc(input.ohlcByTimeframe ?? {}),
    baseMix: normalizeBaseMix(input.baseMix),
    costProfile,
    simulationSettings: {
      warmup: Math.max(1, Math.floor(input.simulationSettings.warmup)),
      rebalanceEveryDays: Math.max(1, Math.floor(input.simulationSettings.rebalanceEveryDays)),
      accountSizesUsd: input.simulationSettings.accountSizesUsd.filter((n) => Number.isFinite(n) && n > 0),
    },
    strategyMetrics: input.strategyMetrics,
    researchInbox: input.researchInbox,
    workerState: {
      proposals: input.workerState.proposals.slice(0, 120),
      runs: input.workerState.runs.slice(0, 80),
    },
  };
}

export function sanitizePythonResearchResult(raw: unknown, now = Date.now()): PythonResearchResult {
  const obj = raw && typeof raw === 'object' ? raw as Partial<PythonResearchResult> : {};
  const report = obj.report && typeof obj.report === 'object' ? obj.report : { htmlPath: null, figures: [] };
  return {
    schemaVersion: 1,
    generatedAt: typeof obj.generatedAt === 'number' && Number.isFinite(obj.generatedAt) ? obj.generatedAt : now,
    evidenceOnly: true,
    mutates: {
      liveExecution: false,
      realReadiness: false,
      controllerGuardrails: false,
      workerProposals: false,
    },
    analyses: obj.analyses && typeof obj.analyses === 'object' ? obj.analyses : {},
    recommendations: Array.isArray(obj.recommendations) ? obj.recommendations.map(String).slice(0, 40) : [],
    report: {
      htmlPath: typeof report.htmlPath === 'string' ? report.htmlPath : null,
      figures: Array.isArray(report.figures) ? report.figures.map(String).slice(0, 40) : [],
    },
  };
}

function sanitizeTimeframes(input: PythonResearchDataset['timeframes']): PythonResearchDataset['timeframes'] {
  const allowed: PythonResearchTimeframe[] = ['1m', '5m', '15m', '1h', '4h', '6h', '1d'];
  const available = input.available.filter((t): t is PythonResearchTimeframe => allowed.includes(t as PythonResearchTimeframe));
  const preferred = input.preferred.filter((t): t is PythonResearchTimeframe => allowed.includes(t as PythonResearchTimeframe));
  const strategyTimeframe = allowed.includes(input.strategyTimeframe as PythonResearchTimeframe) ? input.strategyTimeframe : '1d';
  return {
    available: available.length > 0 ? available : ['1d'],
    preferred: preferred.length > 0 ? preferred : ['15m', '1h', '4h', '1d'],
    strategyTimeframe,
    tags: input.tags.map(String).slice(0, 20),
  };
}

function sanitizeOhlc(
  input: PythonResearchDataset['ohlcByTimeframe'],
): PythonResearchDataset['ohlcByTimeframe'] {
  const out: PythonResearchDataset['ohlcByTimeframe'] = {};
  for (const [timeframe, byAsset] of Object.entries(input)) {
    if (!byAsset) continue;
    const tf = timeframe as PythonResearchTimeframe;
    out[tf] = Object.fromEntries(
      Object.entries(byAsset).map(([assetId, rows]) => [
        assetId,
        rows
          .filter((r) =>
            Number.isFinite(r.timeS) &&
            Number.isFinite(r.open) &&
            Number.isFinite(r.high) &&
            Number.isFinite(r.low) &&
            Number.isFinite(r.close) &&
            r.open > 0 &&
            r.high > 0 &&
            r.low > 0 &&
            r.close > 0,
          )
          .map((r) => ({
            timeS: r.timeS,
            open: r.open,
            high: Math.max(r.high, r.open, r.close),
            low: Math.min(r.low, r.open, r.close),
            close: r.close,
            volume: typeof r.volume === 'number' && Number.isFinite(r.volume) ? r.volume : null,
          })),
      ]),
    );
  }
  return out;
}

function normalizeBaseMix(baseMix: { assetId: string; weight: number }[]): { assetId: string; weight: number }[] {
  const rows = baseMix.filter((t) => t.assetId && Number.isFinite(t.weight) && t.weight > 0);
  const sum = rows.reduce((acc, t) => acc + t.weight, 0);
  if (sum <= 0) return [];
  return rows.map((t) => ({ assetId: t.assetId, weight: t.weight / sum }));
}
