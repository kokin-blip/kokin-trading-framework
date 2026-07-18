import type { GlobalMarketPoint, HistoricalMarketPoint } from '../market/coingecko-research';
import type { LongTermAction, MarketRegime } from '../market/longterm';
import {
  backtestStrategies,
  type SignalEvaluator,
  type StrategyBacktestResult,
} from './strategy-backtest';
import { alignMarketBars, type MarketBar } from './market-bars';
import {
  resolveVenueCostProfile,
  tradeCostConfigFromVenue,
  type VenueCostProfile,
} from './realism';
import type { ConcreteAutoStrategy } from './strategy-pick';

export type ResearchCohort = 'long_cycle' | 'portfolio' | 'both';
export type ResearchFeatureSet =
  | 'baseline'
  | 'liquidity'
  | 'global_regime'
  | 'ohlc_stress'
  | 'combined';
export type ResearchRunStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export interface ResearchMatrixConfig {
  cohort: ResearchCohort;
  rebalanceEveryDays: number;
  warmupDays: number;
  holdoutFraction: number;
  seed: number;
}

export interface ResearchDatasetManifest {
  id: string;
  createdAt: number;
  datasetCutoffDayS: number;
  cohort: ResearchCohort;
  featureSets: ResearchFeatureSet[];
  assets: string[];
  source: 'coingecko';
  costProfile: VenueCostProfile;
  config: ResearchMatrixConfig;
  appRevision: string;
  datasetHashes: Record<string, string>;
  strategyVersion: 'strategy-backtest-v2';
  costModelVersion: string;
  registeredTrialCount: number;
}

export interface ResearchCoverage {
  assetId: string;
  firstDayS: number | null;
  lastDayS: number | null;
  observedDays: number;
  expectedDays: number;
  missingDays: number;
  marketCapDays: number;
  volumeDays: number;
  ohlcDays: number;
}

export interface ResearchMetricSummary {
  candidate: ConcreteAutoStrategy | null;
  days: number;
  netReturnPct: number;
  excessVsHoldPct: number;
  excessVsPassivePct: number;
  maxDrawdownPct: number;
  sortino: number | null;
  dsr: number | null;
  walkForwardVerdict: StrategyBacktestResult['walkForward']['verdict'];
}

export interface ResearchRegimeResult {
  regime: 'bull' | 'bear';
  days: number;
  returnPct: number;
}

export interface ResearchExperimentResult {
  featureSet: ResearchFeatureSet;
  full: ResearchMetricSummary;
  holdout: ResearchMetricSummary;
  improvementVsBaselinePct: number;
  regimes: ResearchRegimeResult[];
}

export interface ResearchCohortResult {
  id: 'long_cycle_btc' | 'long_cycle_btc_eth' | 'portfolio';
  label: string;
  assets: string[];
  firstDayS: number;
  lastDayS: number;
  alignedDays: number;
  holdoutDays: number;
  coverage: ResearchCoverage[];
  experiments: ResearchExperimentResult[];
  combinedPromotable: boolean;
  warnings: string[];
}

export interface ResearchMatrixResult {
  id: string;
  status: Exclude<ResearchRunStatus, 'running'>;
  manifest: ResearchDatasetManifest;
  cohorts: ResearchCohortResult[];
  summary: string;
  evidenceOnly: true;
  completedAt: number;
}

export interface ResearchMatrixInput {
  id: string;
  createdAt?: number;
  appRevision: string;
  config: ResearchMatrixConfig;
  costProfile?: Partial<VenueCostProfile> | null;
  histories: Record<string, HistoricalMarketPoint[]>;
  globalHistory: GlobalMarketPoint[];
  portfolioTargets: { assetId: string; weight: number }[];
  evalSignal: SignalEvaluator;
  isCancelled?: () => boolean;
  onProgress?: (completed: number, total: number, message: string) => void;
}

interface AlignedDataset {
  id: ResearchCohortResult['id'];
  label: string;
  assets: string[];
  days: number[];
  points: Record<string, HistoricalMarketPoint[]>;
  closes: Record<string, number[]>;
  opens: Record<string, number[]>;
  datasetHash: string;
  targets: { assetId: string; weight: number }[];
}

const FEATURES: ResearchFeatureSet[] = [
  'baseline',
  'liquidity',
  'global_regime',
  'ohlc_stress',
  'combined',
];
const DAY_S = 86_400;

function normalizedConfig(config: ResearchMatrixConfig): ResearchMatrixConfig {
  return {
    cohort: config.cohort,
    rebalanceEveryDays: Math.max(1, Math.min(60, Math.floor(config.rebalanceEveryDays))),
    warmupDays: Math.max(30, Math.min(500, Math.floor(config.warmupDays))),
    holdoutFraction: Math.max(0.1, Math.min(0.4, config.holdoutFraction)),
    seed: Number.isFinite(config.seed) ? Math.floor(config.seed) : 1,
  };
}

function coverage(assetId: string, rows: HistoricalMarketPoint[]): ResearchCoverage {
  if (rows.length === 0) {
    return {
      assetId,
      firstDayS: null,
      lastDayS: null,
      observedDays: 0,
      expectedDays: 0,
      missingDays: 0,
      marketCapDays: 0,
      volumeDays: 0,
      ohlcDays: 0,
    };
  }
  const firstDayS = rows[0]!.dayS;
  const lastDayS = rows[rows.length - 1]!.dayS;
  const expectedDays = Math.floor((lastDayS - firstDayS) / DAY_S) + 1;
  return {
    assetId,
    firstDayS,
    lastDayS,
    observedDays: rows.length,
    expectedDays,
    missingDays: Math.max(0, expectedDays - rows.length),
    marketCapDays: rows.filter((row) => row.marketCapUsd !== null).length,
    volumeDays: rows.filter((row) => row.volume24hUsd !== null).length,
    ohlcDays: rows.filter((row) => row.open !== null && row.high !== null && row.low !== null)
      .length,
  };
}

function align(
  id: AlignedDataset['id'],
  label: string,
  assetIds: string[],
  histories: Record<string, HistoricalMarketPoint[]>,
  targets?: { assetId: string; weight: number }[],
): AlignedDataset | null {
  const usable = assetIds.filter((assetId) => (histories[assetId]?.length ?? 0) > 0);
  if (usable.length === 0) return null;
  const barInput = Object.fromEntries(
    usable.map((assetId) => [
      assetId,
      histories[assetId]!.map((point): MarketBar => {
        const open = point.open ?? point.close;
        const high = point.high ?? Math.max(open, point.close);
        const low = point.low ?? Math.min(open, point.close);
        return {
          assetId,
          source: 'coingecko',
          interval: '1d',
          startTimeMs: point.dayS * 1000,
          endTimeMs: (point.dayS + DAY_S) * 1000,
          open,
          high,
          low,
          close: point.close,
          volume: point.volume24hUsd,
          isComplete: true,
          retrievedAtMs: point.fetchedAt,
        };
      }),
    ]),
  );
  const aligned = alignMarketBars(barInput, usable, {
    policy: 'intersection',
    expectedSource: 'coingecko',
  });
  const days = aligned.dayKeys.map((day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000));
  if (days.length === 0) return null;
  const maps = new Map(
    usable.map((assetId) => [
      assetId,
      new Map(histories[assetId]!.map((point) => [point.dayS, point])),
    ]),
  );
  const points: Record<string, HistoricalMarketPoint[]> = {};
  for (const assetId of usable) {
    points[assetId] = days.map((day) => maps.get(assetId)!.get(day)!);
  }
  const requested = new Map(
    targets?.map((target) => [target.assetId, Math.max(0, target.weight)]) ?? [],
  );
  const raw = usable.map((assetId) => ({ assetId, weight: requested.get(assetId) ?? 1 }));
  const sum = raw.reduce((total, target) => total + target.weight, 0) || raw.length;
  return {
    id,
    label,
    assets: usable,
    days,
    points,
    closes: aligned.closesById,
    opens: aligned.opensById,
    datasetHash: aligned.report.datasetHash,
    targets: raw.map((target) => ({ ...target, weight: target.weight / sum })),
  };
}

function trailingMean(
  values: Array<number | null>,
  endExclusive: number,
  length: number,
): number | null {
  const clean = values
    .slice(Math.max(0, endExclusive - length), endExclusive)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  return clean.length > 0 ? clean.reduce((sum, value) => sum + value, 0) / clean.length : null;
}

function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)))] ?? null
  );
}

function featureScales(
  dataset: AlignedDataset,
  globalHistory: GlobalMarketPoint[],
): Record<ResearchFeatureSet, number[]> {
  const globalByDay = new Map(globalHistory.map((point) => [point.dayS, point]));
  const liquidity: Array<number | null> = dataset.days.map((_, i) => {
    let weighted = 0;
    let weights = 0;
    for (const target of dataset.targets) {
      const point = dataset.points[target.assetId]![i]!;
      if (point.marketCapUsd !== null && point.marketCapUsd > 0 && point.volume24hUsd !== null) {
        weighted += (point.volume24hUsd / point.marketCapUsd) * target.weight;
        weights += target.weight;
      }
    }
    return weights > 0 ? weighted / weights : null;
  });
  const globalCaps = dataset.days.map((day) => globalByDay.get(day)?.marketCapUsd ?? null);
  const ranges: Array<number | null> = dataset.days.map((_, i) => {
    if (i === 0) return null;
    let weighted = 0;
    let weights = 0;
    for (const target of dataset.targets) {
      const point = dataset.points[target.assetId]![i - 1]!;
      const prev = dataset.points[target.assetId]![Math.max(0, i - 2)]!.close;
      if (point.high !== null && point.low !== null && prev > 0) {
        weighted += ((point.high - point.low) / prev) * target.weight;
        weights += target.weight;
      }
    }
    return weights > 0 ? weighted / weights : null;
  });

  const baseline = dataset.days.map(() => 1);
  const liquidityScale = dataset.days.map((_, i) => {
    if (i === 0 || liquidity[i - 1] === null) return 1;
    const average = trailingMean(liquidity, i - 1, 30);
    return average !== null && liquidity[i - 1]! < average * 0.7 ? 0.75 : 1;
  });
  const globalScale = dataset.days.map((_, i) => {
    if (i === 0 || globalCaps[i - 1] === null) return 1;
    const trend = trailingMean(globalCaps, i - 1, 200);
    return trend !== null && globalCaps[i - 1]! < trend ? 0.5 : 1;
  });
  const ohlcScale = dataset.days.map((_, i) => {
    if (i === 0 || ranges[i - 1] === null) return 1;
    const prior = ranges
      .slice(Math.max(0, i - 61), i - 1)
      .filter((value): value is number => value !== null);
    const threshold = quantile(prior, 0.9);
    return threshold !== null && ranges[i - 1]! > threshold ? 0.5 : 1;
  });
  return {
    baseline,
    liquidity: liquidityScale,
    global_regime: globalScale,
    ohlc_stress: ohlcScale,
    combined: baseline.map((_, i) => Math.min(liquidityScale[i]!, globalScale[i]!, ohlcScale[i]!)),
  };
}

function candidateOf(result: StrategyBacktestResult): ConcreteAutoStrategy | null {
  // Feature exposure is an existing research seam on the trend+vol track. Keep
  // the candidate fixed across every ablation so the comparison cannot improve
  // merely by selecting a different winner after seeing the holdout.
  return result.days > 0 ? 'trendvol' : null;
}

function summarize(result: StrategyBacktestResult): ResearchMetricSummary {
  const candidate = candidateOf(result);
  if (!candidate) {
    return {
      candidate: null,
      days: result.days,
      netReturnPct: 0,
      excessVsHoldPct: 0,
      excessVsPassivePct: 0,
      maxDrawdownPct: 0,
      sortino: null,
      dsr: result.significance.dsr,
      walkForwardVerdict: result.walkForward.verdict,
    };
  }
  const metric = result[candidate].metrics;
  return {
    candidate,
    days: result.days,
    netReturnPct: metric.totalReturnPct,
    excessVsHoldPct: metric.totalReturnPct - result.hold.metrics.totalReturnPct,
    excessVsPassivePct: metric.totalReturnPct - result.passive.metrics.totalReturnPct,
    maxDrawdownPct: metric.maxDrawdownPct,
    sortino: metric.sortino,
    dsr: result.significance.leader === candidate ? result.significance.dsr : null,
    walkForwardVerdict: result.walkForward.verdict,
  };
}

function holdoutDataset(
  dataset: AlignedDataset,
  fraction: number,
  warmup: number,
): { data: AlignedDataset; holdoutDays: number } {
  const holdoutDays = Math.max(30, Math.floor(dataset.days.length * fraction));
  const start = Math.max(0, dataset.days.length - holdoutDays - warmup);
  const slice = (values: number[]) => values.slice(start);
  const points = Object.fromEntries(
    dataset.assets.map((assetId) => [assetId, dataset.points[assetId]!.slice(start)]),
  );
  const closes = Object.fromEntries(
    dataset.assets.map((assetId) => [assetId, slice(dataset.closes[assetId]!)]),
  ) as Record<string, number[]>;
  const opens = Object.fromEntries(
    dataset.assets.map((assetId) => [assetId, slice(dataset.opens[assetId]!)]),
  ) as Record<string, number[]>;
  return {
    data: { ...dataset, days: dataset.days.slice(start), points, closes, opens },
    holdoutDays,
  };
}

function regimeResults(
  result: StrategyBacktestResult,
  dataset: AlignedDataset,
  globalHistory: GlobalMarketPoint[],
  warmup: number,
): ResearchRegimeResult[] {
  const candidate = candidateOf(result);
  if (!candidate) return [];
  const equity = result[candidate].equity;
  const globalByDay = new Map(globalHistory.map((point) => [point.dayS, point.marketCapUsd]));
  const caps = dataset.days.map((day) => globalByDay.get(day) ?? null);
  const buckets = new Map<'bull' | 'bear', number[]>([
    ['bull', []],
    ['bear', []],
  ]);
  for (let i = 1; i < equity.length; i++) {
    const datasetIndex = warmup + i;
    const cap = caps[datasetIndex - 1] ?? null;
    const trend = trailingMean(caps, datasetIndex - 1, 200);
    if (cap === null || trend === null) continue;
    const previous = equity[i - 1]!.value;
    const current = equity[i]!.value;
    if (previous > 0) buckets.get(cap >= trend ? 'bull' : 'bear')!.push(current / previous - 1);
  }
  return (['bull', 'bear'] as const).map((regime) => {
    const returns = buckets.get(regime)!;
    return {
      regime,
      days: returns.length,
      returnPct: (returns.reduce((value, daily) => value * (1 + daily), 1) - 1) * 100,
    };
  });
}

async function runBounded<T>(
  tasks: Array<() => T>,
  concurrency: number,
  cancelled: () => boolean,
  onCompleted?: (completed: number, total: number) => void,
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  let completed = 0;
  async function worker() {
    while (next < tasks.length) {
      if (cancelled()) throw new Error('Research run cancelled.');
      const index = next++;
      await new Promise<void>((resolve) => setImmediate(resolve));
      results[index] = tasks[index]!();
      completed++;
      onCompleted?.(completed, tasks.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
  return results;
}

export async function runResearchMatrix(input: ResearchMatrixInput): Promise<ResearchMatrixResult> {
  const config = normalizedConfig(input.config);
  const createdAt = input.createdAt ?? Date.now();
  const costProfile = resolveVenueCostProfile(input.costProfile);
  const requestedAssets = [
    ...new Set([
      ...(config.cohort !== 'portfolio' ? ['bitcoin', 'ethereum'] : []),
      ...(config.cohort !== 'long_cycle'
        ? input.portfolioTargets.map((target) => target.assetId)
        : []),
    ]),
  ];
  const cutoff = Math.max(
    0,
    ...requestedAssets.flatMap(
      (assetId) => input.histories[assetId]?.map((point) => point.dayS) ?? [],
    ),
  );
  const manifest: ResearchDatasetManifest = {
    id: input.id,
    createdAt,
    datasetCutoffDayS: cutoff,
    cohort: config.cohort,
    featureSets: FEATURES,
    assets: requestedAssets,
    source: 'coingecko',
    costProfile,
    config,
    appRevision: input.appRevision,
    datasetHashes: {},
    strategyVersion: 'strategy-backtest-v2',
    costModelVersion: costProfile.preset,
    registeredTrialCount: 0,
  };
  const datasets: AlignedDataset[] = [];
  if (config.cohort !== 'portfolio') {
    const btc = align('long_cycle_btc', 'BTC full-cycle history', ['bitcoin'], input.histories);
    const btcEth = align(
      'long_cycle_btc_eth',
      'BTC + ETH common history',
      ['bitcoin', 'ethereum'],
      input.histories,
    );
    if (btc) datasets.push(btc);
    if (btcEth) datasets.push(btcEth);
  }
  if (config.cohort !== 'long_cycle') {
    const portfolio = align(
      'portfolio',
      'Current portfolio common history',
      input.portfolioTargets.map((target) => target.assetId),
      input.histories,
      input.portfolioTargets,
    );
    if (portfolio) datasets.push(portfolio);
  }
  manifest.datasetHashes = Object.fromEntries(
    datasets.map((dataset) => [dataset.id, dataset.datasetHash]),
  );
  manifest.registeredTrialCount = Math.max(5, datasets.length * FEATURES.length * 2 * 5);

  const cancelled = input.isCancelled ?? (() => false);
  try {
    const cohorts = await runBounded(
      datasets.map((dataset) => () => {
        const scales = featureScales(dataset, input.globalHistory);
        const holdout = holdoutDataset(dataset, config.holdoutFraction, config.warmupDays);
        const fullRuns = new Map<ResearchFeatureSet, StrategyBacktestResult>();
        const holdoutRuns = new Map<ResearchFeatureSet, StrategyBacktestResult>();
        for (const featureSet of FEATURES) {
          fullRuns.set(
            featureSet,
            backtestStrategies(dataset.closes, dataset.targets, {
              warmup: config.warmupDays,
              rebalanceEveryDays: config.rebalanceEveryDays,
              tradeCosts: tradeCostConfigFromVenue(costProfile),
              executionPricesById: dataset.opens,
              trialCount: manifest.registeredTrialCount,
              exposureScale: scales[featureSet],
              evalSignal: input.evalSignal,
            }),
          );
          const holdoutScales = featureScales(holdout.data, input.globalHistory);
          holdoutRuns.set(
            featureSet,
            backtestStrategies(holdout.data.closes, holdout.data.targets, {
              warmup: config.warmupDays,
              rebalanceEveryDays: config.rebalanceEveryDays,
              tradeCosts: tradeCostConfigFromVenue(costProfile),
              executionPricesById: holdout.data.opens,
              trialCount: manifest.registeredTrialCount,
              exposureScale: holdoutScales[featureSet],
              evalSignal: input.evalSignal,
            }),
          );
        }
        const baselineEdge = summarize(holdoutRuns.get('baseline')!).excessVsPassivePct;
        const experiments = FEATURES.map((featureSet): ResearchExperimentResult => {
          const full = fullRuns.get(featureSet)!;
          const holdoutResult = summarize(holdoutRuns.get(featureSet)!);
          return {
            featureSet,
            full: summarize(full),
            holdout: holdoutResult,
            improvementVsBaselinePct: holdoutResult.excessVsPassivePct - baselineEdge,
            regimes: regimeResults(full, dataset, input.globalHistory, config.warmupDays),
          };
        });
        const components = experiments.filter((result) =>
          ['liquidity', 'global_regime', 'ohlc_stress'].includes(result.featureSet),
        );
        const combined = experiments.find((result) => result.featureSet === 'combined')!;
        const combinedRegimeCoverage =
          combined.regimes.length >= 2 &&
          combined.regimes.every((regime) => regime.days >= 30 && regime.returnPct >= -2);
        const combinedPromotable =
          components.every((result) => result.improvementVsBaselinePct > 0) &&
          combined.improvementVsBaselinePct >
            Math.max(0, ...components.map((result) => result.improvementVsBaselinePct)) &&
          combined.holdout.excessVsPassivePct > 0 &&
          combined.holdout.walkForwardVerdict === 'adds_value' &&
          (combined.holdout.dsr ?? 0) >= 0.95 &&
          combined.holdout.maxDrawdownPct >= -8 &&
          combinedRegimeCoverage;
        const warnings: string[] = [];
        if (dataset.days.length < config.warmupDays + 365)
          warnings.push('Less than one tradeable year remains after warmup.');
        if (input.globalHistory.length === 0)
          warnings.push('Global-history features are unavailable; that ablation remains neutral.');
        if (!combinedPromotable)
          warnings.push(
            'Combined features did not clear every promotion gate: positive untouched-holdout excess, walk-forward value, DSR ≥ 95%, ≤ 8% drawdown, component improvement, and multi-regime robustness are all required.',
          );
        return {
          id: dataset.id,
          label: dataset.label,
          assets: dataset.assets,
          firstDayS: dataset.days[0]!,
          lastDayS: dataset.days[dataset.days.length - 1]!,
          alignedDays: dataset.days.length,
          holdoutDays: holdout.holdoutDays,
          coverage: dataset.assets.map((assetId) =>
            coverage(assetId, input.histories[assetId] ?? []),
          ),
          experiments,
          combinedPromotable,
          warnings,
        };
      }),
      2,
      cancelled,
      (completed, total) =>
        input.onProgress?.(completed, total, `${completed} of ${total} cohorts completed.`),
    );
    const completedAt = Date.now();
    return {
      id: input.id,
      status: 'completed',
      manifest,
      cohorts,
      summary:
        cohorts.length === 0
          ? 'No cohort had enough synchronized CoinGecko history to run.'
          : `${cohorts.length} cohort${cohorts.length === 1 ? '' : 's'} completed; ${cohorts.filter((cohort) => cohort.combinedPromotable).length} cleared the feature-promotion rule.`,
      evidenceOnly: true,
      completedAt,
    };
  } catch (error) {
    if (cancelled() || (error instanceof Error && error.message.includes('cancelled'))) {
      return {
        id: input.id,
        status: 'cancelled',
        manifest,
        cohorts: [],
        summary: 'Research run cancelled. Cached market data was kept.',
        evidenceOnly: true,
        completedAt: Date.now(),
      };
    }
    throw error;
  }
}

export const neutralResearchSignal: SignalEvaluator = (
  closes: number[],
): { action: LongTermAction; rsi: number | null; regime: MarketRegime } | null =>
  closes.length > 0 ? { action: 'hold', rsi: null, regime: 'calm' } : null;
