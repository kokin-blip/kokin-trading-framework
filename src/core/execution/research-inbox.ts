export type ResearchSource = 'manual_note' | 'screenshot' | 'reddit_api';
export type ResearchTag = 'vol-filter' | 'overfit-risk' | 'regime' | 'exit-shape' | 'model-router';
export type ResearchStatus = 'queued' | 'ready_to_test' | 'validated' | 'rejected_overfit' | 'unsupported';
export type ResearchVerdict = 'passed' | 'warning' | 'rejected_overfit' | 'unsupported' | 'insufficient_data';

export interface ResearchHypothesis {
  id: string;
  title: string;
  source: ResearchSource;
  excerpt: string;
  tags: ResearchTag[];
  proposedTest: string;
  status: ResearchStatus;
  confidence: number;
  createdAt: number;
  reviewedAt: number | null;
  link: string | null;
}

export interface ResearchWindowMetric {
  rawReturnPct: number;
  filteredReturnPct: number;
  edgePct: number;
  rawMaxDrawdownPct: number;
  filteredMaxDrawdownPct: number;
  falseSignalReductionPct: number;
}

export interface ResearchTestResult {
  id: string;
  hypothesisId: string;
  ranAt: number;
  testName: 'Vol Filter Validation';
  tunedPeriod: ResearchWindowMetric;
  untouchedPeriod: ResearchWindowMetric;
  crossAsset: ResearchWindowMetric;
  costShock: ResearchWindowMetric;
  outOfSampleVerdict: ResearchVerdict;
  costSlippageVerdict: ResearchVerdict;
  recommendation: string;
}

export interface ResearchInboxState {
  version: 1;
  hypotheses: ResearchHypothesis[];
  results: ResearchTestResult[];
  redditApi: {
    enabled: boolean;
    status: 'manual_only' | 'disabled' | 'needs_credentials' | 'available';
    message: string;
  };
}

export interface CreateResearchHypothesisInput {
  source: ResearchSource;
  note: string;
  link?: string | null;
  now?: number;
}

export interface VolFilterValidationOptions {
  lookbackDays?: number;
  annualVolThresholdPct?: number;
  reducedExposure?: number;
  costBps?: number;
  costShockMultiplier?: number;
  now?: number;
}

const HYPOTHESIS_CAP = 80;
const RESULT_CAP = 120;

export const DEFAULT_RESEARCH_INBOX_STATE: ResearchInboxState = {
  version: 1,
  hypotheses: [],
  results: [],
  redditApi: {
    enabled: false,
    status: 'manual_only',
    message: 'Manual screenshots and notes are enabled. Reddit API ingestion requires approved credentials.',
  },
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function pct(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'hypothesis';
}

export function sanitizeResearchExcerpt(note: string): string {
  return String(note)
    .replace(/\bu\/[A-Za-z0-9_-]{2,24}\b/g, '[user]')
    .replace(/@[A-Za-z0-9_-]{2,24}\b/g, '[user]')
    .split('\n')
    .map((line) => line.replace(/^\s*[A-Za-z0-9_-]{3,24}\s*[•·]\s*(?:OP\s*)?\d+\s*(?:m|h|d|mo|y)\s*$/i, '[user]'))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

function tagsFor(note: string): ResearchTag[] {
  const text = note.toLowerCase();
  const tags = new Set<ResearchTag>();
  if (/\bvol(?:atility)?\b/.test(text)) tags.add('vol-filter');
  if (/overfit|out.of.sample|oos|untouched|pbo|curve.?fit/.test(text)) tags.add('overfit-risk');
  if (/regime|bull|bear|sideways|crash|router/.test(text)) tags.add('regime');
  if (/exit|trim|stop|take.?profit|cooldown/.test(text)) tags.add('exit-shape');
  if (/\b(hmm|hsmm|bocpd|tft|rf|random forest|model|ml)\b/.test(text)) tags.add('model-router');
  return [...tags];
}

function titleFor(tags: ResearchTag[], note: string): string {
  if (tags.includes('vol-filter')) return 'Validate volatility filter out-of-sample';
  if (tags.includes('exit-shape')) return 'Research regime-specific exit shapes';
  if (tags.includes('model-router')) return 'Research model router by regime';
  const first = sanitizeResearchExcerpt(note).split(/[.!?]/)[0]?.trim();
  return first ? first.slice(0, 80) : 'Research hypothesis';
}

function proposedTestFor(tags: ResearchTag[]): string {
  if (tags.includes('vol-filter')) return 'Vol Filter Validation';
  if (tags.includes('exit-shape')) return 'Queued: regime exit-shape validation';
  if (tags.includes('model-router')) return 'Queued: model-router validation';
  return 'Queued: manual research review';
}

export function createResearchHypothesis(input: CreateResearchHypothesisInput): ResearchHypothesis {
  const now = input.now ?? Date.now();
  const excerpt = sanitizeResearchExcerpt(input.note);
  const tags = tagsFor(excerpt);
  const supported = tags.includes('vol-filter');
  return {
    id: `research:${now}:${slug(titleFor(tags, excerpt))}`,
    title: titleFor(tags, excerpt),
    source: input.source,
    excerpt,
    tags,
    proposedTest: proposedTestFor(tags),
    status: supported ? 'ready_to_test' : 'queued',
    confidence: clamp(0.35 + tags.length * 0.08 + (tags.includes('overfit-risk') ? 0.1 : 0), 0.2, 0.85),
    createdAt: now,
    reviewedAt: null,
    link: typeof input.link === 'string' && /^https?:\/\//i.test(input.link) ? input.link : null,
  };
}

export function sanitizeResearchInboxState(raw: unknown): ResearchInboxState {
  const state = raw as Partial<ResearchInboxState> | null;
  if (!state || typeof state !== 'object') return { ...DEFAULT_RESEARCH_INBOX_STATE };
  return {
    version: 1,
    hypotheses: Array.isArray(state.hypotheses) ? state.hypotheses.slice(0, HYPOTHESIS_CAP) as ResearchHypothesis[] : [],
    results: Array.isArray(state.results) ? state.results.slice(0, RESULT_CAP) as ResearchTestResult[] : [],
    redditApi: {
      ...DEFAULT_RESEARCH_INBOX_STATE.redditApi,
      ...(state.redditApi && typeof state.redditApi === 'object' ? state.redditApi : {}),
      enabled: false,
      status: 'manual_only',
      message: DEFAULT_RESEARCH_INBOX_STATE.redditApi.message,
    },
  };
}

export function appendResearchHypothesis(state: ResearchInboxState, hypothesis: ResearchHypothesis): ResearchInboxState {
  return sanitizeResearchInboxState({
    ...state,
    hypotheses: [hypothesis, ...state.hypotheses.filter((h) => h.id !== hypothesis.id)],
  });
}

export function attachResearchResult(state: ResearchInboxState, result: ResearchTestResult): ResearchInboxState {
  const hypotheses = state.hypotheses.map((h) =>
    h.id === result.hypothesisId
      ? {
          ...h,
          status: result.outOfSampleVerdict === 'passed'
            ? 'validated'
            : result.outOfSampleVerdict === 'rejected_overfit'
              ? 'rejected_overfit'
              : result.outOfSampleVerdict === 'unsupported'
                ? 'unsupported'
                : h.status,
          reviewedAt: result.ranAt,
        }
      : h,
  );
  return sanitizeResearchInboxState({
    ...state,
    hypotheses,
    results: [result, ...state.results.filter((r) => r.id !== result.id)],
  });
}

function dailyReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const a = prices[i - 1]!;
    const b = prices[i]!;
    if (a > 0 && b > 0) out.push(b / a - 1);
  }
  return out;
}

function portfolioReturns(
  closesById: Record<string, number[]>,
  baseMix: { assetId: string; weight: number }[],
): number[] {
  const series = baseMix
    .map((t) => ({ ...t, closes: closesById[t.assetId] ?? [] }))
    .filter((t) => t.weight > 0 && t.closes.length >= 3);
  if (series.length === 0) return [];
  const len = Math.min(...series.map((s) => s.closes.length));
  const sumW = series.reduce((sum, s) => sum + s.weight, 0);
  const returnsById = series.map((s) => ({
    weight: s.weight / sumW,
    returns: dailyReturns(s.closes.slice(-len)),
  }));
  const out: number[] = [];
  for (let i = 0; i < len - 1; i++) {
    out.push(returnsById.reduce((sum, s) => sum + s.weight * (s.returns[i] ?? 0), 0));
  }
  return out;
}

function annualVolPct(returns: number[]): number {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

function maxDrawdownPct(equity: number[]): number {
  let peak = equity[0] ?? 1;
  let dd = 0;
  for (const v of equity) {
    peak = Math.max(peak, v);
    if (peak > 0) dd = Math.min(dd, (v / peak - 1) * 100);
  }
  return dd;
}

function runWindow(
  returns: number[],
  options: Required<Pick<VolFilterValidationOptions, 'lookbackDays' | 'annualVolThresholdPct' | 'reducedExposure' | 'costBps'>>,
  costMultiplier: number,
): ResearchWindowMetric {
  let raw = 1;
  let filtered = 1;
  let prevExposure = 1;
  let highVolNegative = 0;
  let avoidedNegative = 0;
  const rawEq = [raw];
  const filteredEq = [filtered];

  for (let i = 0; i < returns.length; i++) {
    const r = returns[i]!;
    const lookback = returns.slice(Math.max(0, i - options.lookbackDays), i);
    const highVol = lookback.length >= Math.min(10, options.lookbackDays)
      ? annualVolPct(lookback) >= options.annualVolThresholdPct
      : false;
    const exposure = highVol ? options.reducedExposure : 1;
    const tradeCost = Math.abs(exposure - prevExposure) * (options.costBps / 10_000) * costMultiplier;
    raw *= 1 + r;
    filtered *= Math.max(0.000001, 1 + exposure * r - tradeCost);
    if (highVol && r < 0) {
      highVolNegative += 1;
      if (exposure < 1) avoidedNegative += 1;
    }
    prevExposure = exposure;
    rawEq.push(raw);
    filteredEq.push(filtered);
  }

  return {
    rawReturnPct: (raw - 1) * 100,
    filteredReturnPct: (filtered - 1) * 100,
    edgePct: (filtered - raw) * 100,
    rawMaxDrawdownPct: maxDrawdownPct(rawEq),
    filteredMaxDrawdownPct: maxDrawdownPct(filteredEq),
    falseSignalReductionPct: highVolNegative > 0 ? (avoidedNegative / highVolNegative) * 100 : 0,
  };
}

function averageMetrics(metrics: ResearchWindowMetric[]): ResearchWindowMetric {
  if (metrics.length === 0) {
    return { rawReturnPct: 0, filteredReturnPct: 0, edgePct: 0, rawMaxDrawdownPct: 0, filteredMaxDrawdownPct: 0, falseSignalReductionPct: 0 };
  }
  const avg = (key: keyof ResearchWindowMetric) => metrics.reduce((sum, m) => sum + m[key], 0) / metrics.length;
  return {
    rawReturnPct: avg('rawReturnPct'),
    filteredReturnPct: avg('filteredReturnPct'),
    edgePct: avg('edgePct'),
    rawMaxDrawdownPct: avg('rawMaxDrawdownPct'),
    filteredMaxDrawdownPct: avg('filteredMaxDrawdownPct'),
    falseSignalReductionPct: avg('falseSignalReductionPct'),
  };
}

function passes(metric: ResearchWindowMetric, minEdgePct: number): boolean {
  return metric.edgePct >= minEdgePct && metric.filteredMaxDrawdownPct >= metric.rawMaxDrawdownPct - 1;
}

export function runVolFilterValidation(
  hypothesisId: string,
  closesById: Record<string, number[]>,
  baseMix: { assetId: string; weight: number }[],
  opts: VolFilterValidationOptions = {},
): ResearchTestResult {
  const now = opts.now ?? Date.now();
  const options = {
    lookbackDays: opts.lookbackDays ?? 20,
    annualVolThresholdPct: opts.annualVolThresholdPct ?? 80,
    reducedExposure: opts.reducedExposure ?? 0.35,
    costBps: opts.costBps ?? 85,
  };
  const returns = portfolioReturns(closesById, baseMix);
  const costShockMultiplier = opts.costShockMultiplier ?? 3;
  if (returns.length < 160) {
    const empty = averageMetrics([]);
    return {
      id: `research-result:${now}:${hypothesisId}`,
      hypothesisId,
      ranAt: now,
      testName: 'Vol Filter Validation',
      tunedPeriod: empty,
      untouchedPeriod: empty,
      crossAsset: empty,
      costShock: empty,
      outOfSampleVerdict: 'insufficient_data',
      costSlippageVerdict: 'insufficient_data',
      recommendation: 'Not enough aligned daily history to validate this volatility-filter hypothesis.',
    };
  }

  const split = Math.floor(returns.length / 2);
  const tunedPeriod = runWindow(returns.slice(0, split), options, 1);
  const untouchedPeriod = runWindow(returns.slice(split), options, 1);
  const costShock = runWindow(returns, options, costShockMultiplier);
  const crossAsset = averageMetrics(
    baseMix
      .filter((t) => t.weight > 0 && (closesById[t.assetId]?.length ?? 0) >= 160)
      .map((t) => runWindow(portfolioReturns(closesById, [{ assetId: t.assetId, weight: 1 }]), options, 1)),
  );

  const tunedPass = passes(tunedPeriod, 0.25);
  const untouchedPass = passes(untouchedPeriod, 0.1);
  const crossPass = passes(crossAsset, 0.05);
  const costPass = passes(costShock, 0);
  const outOfSampleVerdict: ResearchVerdict =
    tunedPass && untouchedPass && crossPass
      ? 'passed'
      : tunedPass && (!untouchedPass || !crossPass)
        ? 'rejected_overfit'
        : 'warning';
  const costSlippageVerdict: ResearchVerdict = costPass ? 'passed' : tunedPass ? 'warning' : 'unsupported';
  const recommendation =
    outOfSampleVerdict === 'passed' && costSlippageVerdict === 'passed'
      ? `Vol filter generalized: untouched edge ${pct(untouchedPeriod.edgePct)}, cross-asset edge ${pct(crossAsset.edgePct)}, 3x-cost edge ${pct(costShock.edgePct)}. Keep it as a Lab hypothesis only until forward paper confirms.`
      : outOfSampleVerdict === 'rejected_overfit'
        ? `Rejected as likely overfit: tuned edge ${pct(tunedPeriod.edgePct)} did not survive untouched/cross-asset checks.`
        : `Keep researching: tuned edge ${pct(tunedPeriod.edgePct)}, untouched edge ${pct(untouchedPeriod.edgePct)}, cross-asset edge ${pct(crossAsset.edgePct)}.`;

  return {
    id: `research-result:${now}:${hypothesisId}`,
    hypothesisId,
    ranAt: now,
    testName: 'Vol Filter Validation',
    tunedPeriod,
    untouchedPeriod,
    crossAsset,
    costShock,
    outOfSampleVerdict,
    costSlippageVerdict,
    recommendation,
  };
}
