import type { HttpClient, HttpFailure } from '../http';

export const COINGECKO_PRO_ROOT = 'https://pro-api.coingecko.com/api/v3';
const DAY_S = 86_400;

export interface CoinGeckoUsage {
  plan: string;
  rateLimitPerMinute: number | null;
  monthlyCredits: number | null;
  remainingCredits: number | null;
  currentMonthlyCalls: number | null;
  maximumHistoryYears: number | null;
}

export interface HistoricalMarketPoint {
  assetId: string;
  dayS: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  source: 'coingecko';
  fetchedAt: number;
}

export interface GlobalMarketPoint {
  dayS: number;
  marketCapUsd: number;
  volume24hUsd: number | null;
  source: 'coingecko';
  fetchedAt: number;
}

interface UsageResponse {
  plan?: unknown;
  rate_limit_request_per_minute?: unknown;
  monthly_call_credit?: unknown;
  current_total_monthly_calls?: unknown;
  current_remaining_monthly_calls?: unknown;
  api_key_rate_limit_request_per_minute?: unknown;
  api_key_monthly_call_credit?: unknown;
  api_key_current_total_monthly_calls?: unknown;
}

interface MarketChartResponse {
  prices?: unknown;
  market_caps?: unknown;
  total_volumes?: unknown;
}

interface GlobalChartResponse {
  market_cap_chart?: { market_cap?: unknown; volume?: unknown };
}

export type ProviderValidationStatus = 'valid' | 'no_data' | 'partial' | 'invalid';

export interface ValidatedProviderResult<T> {
  status: ProviderValidationStatus;
  data: T | null;
  rowCount: number;
  invalidRowCount: number;
  warnings: string[];
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positive(value: unknown): number | null {
  const n = finite(value);
  return n !== null && n >= 0 ? n : null;
}

function completedUtcDayS(timestampMs: number, nowMs: number): number | null {
  if (!Number.isFinite(timestampMs) || timestampMs < 0) return null;
  const dayS = Math.floor(timestampMs / 1000 / DAY_S) * DAY_S;
  const todayS = Math.floor(nowMs / 1000 / DAY_S) * DAY_S;
  return dayS < todayS ? dayS : null;
}

function planHistoryYears(plan: string): number | null {
  const normalized = plan.toLowerCase();
  if (normalized.includes('demo')) return 1;
  if (normalized.includes('basic')) return 2;
  if (
    normalized.includes('analyst') ||
    normalized.includes('lite') ||
    normalized.includes('pro') ||
    normalized.includes('enterprise')
  ) {
    return 13;
  }
  return null;
}

function auth(key: string): RequestInit {
  return { headers: { 'x-cg-pro-api-key': key } };
}

function failureMessage(operation: string, result: HttpFailure): string {
  if (result.status === 401 || result.status === 403)
    return `${operation}: CoinGecko rejected the API key (${result.status}).`;
  if (result.status === 429)
    return `${operation}: CoinGecko rate limit reached; retry after the current window.`;
  return `${operation}: CoinGecko request failed (${result.status || result.reason}).`;
}

function validatePairs(value: unknown, label: string): ValidatedProviderResult<[number, number][]> {
  if (!Array.isArray(value)) {
    return {
      status: 'invalid',
      data: null,
      rowCount: 0,
      invalidRowCount: 0,
      warnings: [`${label} is not an array.`],
    };
  }
  if (value.length === 0) {
    return { status: 'no_data', data: [], rowCount: 0, invalidRowCount: 0, warnings: [] };
  }
  let invalidRowCount = 0;
  const data = value.flatMap((row) => {
    if (!Array.isArray(row) || row.length < 2) {
      invalidRowCount += 1;
      return [];
    }
    const t = finite(row[0]);
    const v = finite(row[1]);
    if (t === null || v === null) {
      invalidRowCount += 1;
      return [];
    }
    return [[t, v] as [number, number]];
  });
  return {
    status: invalidRowCount > 0 ? 'partial' : 'valid',
    data,
    rowCount: data.length,
    invalidRowCount,
    warnings: invalidRowCount > 0 ? [`${label} contains ${invalidRowCount} malformed row(s).`] : [],
  };
}

function requireValidPairs(value: unknown, label: string): [number, number][] {
  const result = validatePairs(value, label);
  if (result.status !== 'valid' || !result.data) {
    throw new Error(
      `${label} provider data was ${result.status}; no research rows were changed.`,
    );
  }
  return result.data;
}

function validateOhlc(
  value: unknown,
): ValidatedProviderResult<Array<[number, number, number, number, number]>> {
  if (!Array.isArray(value)) {
    return {
      status: 'invalid',
      data: null,
      rowCount: 0,
      invalidRowCount: 0,
      warnings: ['CoinGecko OHLC response is not an array.'],
    };
  }
  if (value.length === 0) {
    return { status: 'no_data', data: [], rowCount: 0, invalidRowCount: 0, warnings: [] };
  }
  let invalidRowCount = 0;
  let previousTimestamp = -1;
  const seen = new Set<number>();
  const data = value.flatMap((row) => {
    if (!Array.isArray(row) || row.length < 5) {
      invalidRowCount += 1;
      return [];
    }
    const values = row.slice(0, 5).map(finite);
    if (values.some((item) => item === null)) {
      invalidRowCount += 1;
      return [];
    }
    const [timestamp, open, high, low, close] = values as [
      number,
      number,
      number,
      number,
      number,
    ];
    if (
      timestamp <= previousTimestamp ||
      seen.has(timestamp) ||
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0 ||
      high < Math.max(open, close) ||
      low > Math.min(open, close) ||
      high < low
    ) {
      invalidRowCount += 1;
      return [];
    }
    previousTimestamp = timestamp;
    seen.add(timestamp);
    return [[timestamp, open, high, low, close] as [number, number, number, number, number]];
  });
  return {
    status: invalidRowCount > 0 ? 'partial' : 'valid',
    data,
    rowCount: data.length,
    invalidRowCount,
    warnings:
      invalidRowCount > 0
        ? [`CoinGecko OHLC contains ${invalidRowCount} malformed or unordered row(s).`]
        : [],
  };
}

export async function fetchCoinGeckoUsage(
  http: HttpClient,
  apiKey: string,
): Promise<CoinGeckoUsage> {
  const key = apiKey.trim();
  if (!key) throw new Error('Enter a CoinGecko Pro API key.');
  const result = await http.getJson<UsageResponse>(`${COINGECKO_PRO_ROOT}/key`, auth(key));
  if (!result.ok) throw new Error(failureMessage('API-key validation failed', result));
  const plan =
    typeof result.data.plan === 'string' && result.data.plan.trim()
      ? result.data.plan.trim()
      : 'Unknown';
  const rateLimit =
    positive(result.data.api_key_rate_limit_request_per_minute) ??
    positive(result.data.rate_limit_request_per_minute);
  const monthlyCredits =
    positive(result.data.api_key_monthly_call_credit) ?? positive(result.data.monthly_call_credit);
  const currentCalls =
    positive(result.data.api_key_current_total_monthly_calls) ??
    positive(result.data.current_total_monthly_calls);
  const explicitRemaining = positive(result.data.current_remaining_monthly_calls);
  return {
    plan,
    rateLimitPerMinute: rateLimit,
    monthlyCredits,
    remainingCredits:
      explicitRemaining ??
      (monthlyCredits !== null && currentCalls !== null
        ? Math.max(0, monthlyCredits - currentCalls)
        : null),
    currentMonthlyCalls: currentCalls,
    maximumHistoryYears: planHistoryYears(plan),
  };
}

export async function fetchCoinGeckoMarketHistory(
  http: HttpClient,
  apiKey: string,
  assetId: string,
  fromS: number,
  toS: number,
  nowMs = Date.now(),
): Promise<HistoricalMarketPoint[]> {
  const query = new URLSearchParams({
    vs_currency: 'usd',
    from: String(Math.floor(fromS)),
    to: String(Math.floor(toS)),
    interval: 'daily',
  });
  const base = `${COINGECKO_PRO_ROOT}/coins/${encodeURIComponent(assetId)}`;
  const chart = await http.getJson<MarketChartResponse>(
    `${base}/market_chart/range?${query}`,
    auth(apiKey),
  );
  if (!chart.ok) throw new Error(failureMessage(`History sync for ${assetId} failed`, chart));

  const ohlc = await http.getJson<unknown>(`${base}/ohlc/range?${query}`, auth(apiKey));
  if (!ohlc.ok) throw new Error(failureMessage(`OHLC sync for ${assetId} failed`, ohlc));

  const byDay = new Map<number, Omit<HistoricalMarketPoint, 'assetId' | 'source' | 'fetchedAt'>>();
  const prices = requireValidPairs(chart.data.prices, `CoinGecko ${assetId} prices`);
  const marketCaps = requireValidPairs(
    chart.data.market_caps,
    `CoinGecko ${assetId} market caps`,
  );
  const volumes = requireValidPairs(
    chart.data.total_volumes,
    `CoinGecko ${assetId} volumes`,
  );
  const validatedOhlc = validateOhlc(ohlc.data);
  if (validatedOhlc.status !== 'valid' || !validatedOhlc.data) {
    throw new Error(
      `CoinGecko ${assetId} OHLC provider data was ${validatedOhlc.status}; no research rows were changed.`,
    );
  }

  for (const [timestamp, close] of prices) {
    const dayS = completedUtcDayS(timestamp, nowMs);
    if (dayS !== null && close > 0) {
      byDay.set(dayS, {
        dayS,
        open: null,
        high: null,
        low: null,
        close,
        marketCapUsd: null,
        volume24hUsd: null,
      });
    }
  }
  for (const [timestamp, cap] of marketCaps) {
    const dayS = completedUtcDayS(timestamp, nowMs);
    const point = dayS === null ? undefined : byDay.get(dayS);
    if (point && cap >= 0) point.marketCapUsd = cap;
  }
  for (const [timestamp, volume] of volumes) {
    const dayS = completedUtcDayS(timestamp, nowMs);
    const point = dayS === null ? undefined : byDay.get(dayS);
    if (point && volume >= 0) point.volume24hUsd = volume;
  }
  for (const [timestamp, open, high, low, close] of validatedOhlc.data) {
      const dayS = completedUtcDayS(timestamp, nowMs);
      const point = dayS === null ? undefined : byDay.get(dayS);
      if (point) {
        point.open = open;
        point.high = high;
        point.low = low;
        point.close = close;
      }
  }
  const fetchedAt = nowMs;
  return [...byDay.values()]
    .sort((a, b) => a.dayS - b.dayS)
    .map((point) => ({ ...point, assetId, source: 'coingecko' as const, fetchedAt }));
}

export async function fetchCoinGeckoGlobalHistory(
  http: HttpClient,
  apiKey: string,
  days: number | 'max',
  nowMs = Date.now(),
): Promise<GlobalMarketPoint[]> {
  const query = new URLSearchParams({ vs_currency: 'usd', days: String(days) });
  const result = await http.getJson<GlobalChartResponse>(
    `${COINGECKO_PRO_ROOT}/global/market_cap_chart?${query}`,
    auth(apiKey),
  );
  if (!result.ok) throw new Error(failureMessage('Global history sync failed', result));
  const byDay = new Map<number, GlobalMarketPoint>();
  const capPairs = requireValidPairs(
    result.data.market_cap_chart?.market_cap,
    'CoinGecko global market cap',
  );
  const volumePairs = requireValidPairs(
    result.data.market_cap_chart?.volume,
    'CoinGecko global volume',
  );
  for (const [timestamp, cap] of capPairs) {
    const dayS = completedUtcDayS(timestamp, nowMs);
    if (dayS !== null && cap >= 0)
      byDay.set(dayS, {
        dayS,
        marketCapUsd: cap,
        volume24hUsd: null,
        source: 'coingecko',
        fetchedAt: nowMs,
      });
  }
  for (const [timestamp, volume] of volumePairs) {
    const dayS = completedUtcDayS(timestamp, nowMs);
    const point = dayS === null ? undefined : byDay.get(dayS);
    if (point && volume >= 0) point.volume24hUsd = volume;
  }
  return [...byDay.values()].sort((a, b) => a.dayS - b.dayS);
}
