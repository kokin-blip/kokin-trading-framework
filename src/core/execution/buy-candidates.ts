/**
 * Buy-candidate scoring — an explainable, conservative entry layer for paper auto.
 *
 * Research shape:
 * - trend/momentum should agree before entry;
 * - liquidity/volume is a hard filter, because spread/slippage can dominate edge;
 * - volatility and overheated RSI reduce sizing or block entries;
 * - outputs are still just candidate targets for the paper rebalance engine.
 */

import { rsi, sma } from '../market/indicators';
import { realizedVolatilityPct } from '../market/longterm';
import type { AllocationPolicy, AssetRef, ExecutionIntent, Holding } from '../types';

export interface BuyCandidateMarket {
  asset: AssetRef;
  priceUsd: number;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  rank: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  closes: number[];
}

export interface BuyCandidateConfig {
  minScore: number;
  minVolume24hUsd: number;
  minMarketCapUsd: number;
  maxRank: number;
  minHistoryDays: number;
  maxRsi: number;
  maxDailyMovePct: number;
  maxVolatilityPct: number;
  sleevePct: number;
  maxCandidates: number;
  maxCandidateWeightPct: number;
}

export interface BuyCandidateScore {
  asset: AssetRef;
  action: 'BUY' | 'HOLD';
  score: number;
  reasonCode: string;
  explanation: string;
  targetWeight: number;
  priceUsd: number;
  checks: {
    trendConfirmed: boolean;
    momentumConfirmed: boolean;
    liquidityOk: boolean;
    notOverextended: boolean;
    volatilityOk: boolean;
    alreadyHeld: boolean;
  };
  metrics: {
    rsi14: number | null;
    return7dPct: number | null;
    return30dPct: number | null;
    volatility30dPct: number | null;
    volume24hUsd: number | null;
    marketCapUsd: number | null;
  };
}

export interface BuyCandidateOverlay {
  targets: AllocationPolicy['targets'];
  candidateHoldings: Holding[];
  selected: BuyCandidateScore[];
  evaluated: BuyCandidateScore[];
}

export const DEFAULT_BUY_CANDIDATE_CONFIG: BuyCandidateConfig = {
  minScore: 70,
  minVolume24hUsd: 2_000_000,
  minMarketCapUsd: 50_000_000,
  maxRank: 250,
  minHistoryDays: 35,
  maxRsi: 74,
  maxDailyMovePct: 20,
  maxVolatilityPct: 160,
  sleevePct: 0.08,
  maxCandidates: 2,
  maxCandidateWeightPct: 0.08,
};

const STABLE_OR_WRAPPED = new Set([
  'USD',
  'USDC',
  'USDT',
  'DAI',
  'FDUSD',
  'PYUSD',
  'TUSD',
  'USDS',
  'WBTC',
  'WETH',
  'CBETH',
  'RETH',
  'STETH',
]);

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function pctReturn(closes: number[], days: number): number | null {
  if (closes.length <= days) return null;
  const start = closes[closes.length - 1 - days]!;
  const end = closes[closes.length - 1]!;
  if (start <= 0 || end <= 0) return null;
  return (end / start - 1) * 100;
}

function scoreBand(value: number, goodAt: number, weakAt: number): number {
  if (value >= goodAt) return 1;
  if (value <= weakAt) return 0;
  return (value - weakAt) / (goodAt - weakAt);
}

function reasonForHold(args: {
  historyOk: boolean;
  liquidityOk: boolean;
  trendConfirmed: boolean;
  momentumConfirmed: boolean;
  notOverextended: boolean;
  volatilityOk: boolean;
  alreadyHeld: boolean;
}): string {
  if (args.alreadyHeld) return 'HOLD_POSITION_ALREADY_HELD';
  if (!args.historyOk) return 'HOLD_MARKET_DATA_INSUFFICIENT';
  if (!args.liquidityOk) return 'HOLD_LIQUIDITY_BELOW_MINIMUM';
  if (!args.volatilityOk) return 'HOLD_VOLATILITY_TOO_HIGH';
  if (!args.notOverextended) return 'HOLD_OVEREXTENDED';
  if (!args.trendConfirmed) return 'HOLD_TREND_NOT_CONFIRMED';
  if (!args.momentumConfirmed) return 'HOLD_MOMENTUM_WEAK';
  return 'HOLD_NO_CONFIRMED_ENTRY_SIGNAL';
}

function explainBuy(score: number, ret7: number | null, ret30: number | null, r: number | null): string {
  const bits = [`entry score ${score.toFixed(0)}/100`];
  if (ret7 !== null) bits.push(`7d ${ret7 >= 0 ? '+' : ''}${ret7.toFixed(1)}%`);
  if (ret30 !== null) bits.push(`30d ${ret30 >= 0 ? '+' : ''}${ret30.toFixed(1)}%`);
  if (r !== null) bits.push(`RSI ${r.toFixed(0)}`);
  return `Candidate passed the entry filter (${bits.join(', ')}).`;
}

export function scoreBuyCandidate(
  market: BuyCandidateMarket,
  heldAssetIds: ReadonlySet<string>,
  config: BuyCandidateConfig = DEFAULT_BUY_CANDIDATE_CONFIG,
): BuyCandidateScore {
  const closes = market.closes.filter((v) => Number.isFinite(v) && v > 0);
  const latest = closes[closes.length - 1] ?? market.priceUsd;
  const r = rsi(closes, 14);
  const ma7 = sma(closes, 7);
  const ma30 = sma(closes, 30);
  const ret7 = market.change7dPct ?? pctReturn(closes, 7);
  const ret30 = pctReturn(closes, 30);
  const vol = realizedVolatilityPct(closes, 30);
  const symbol = market.asset.symbol.toUpperCase();

  const alreadyHeld = heldAssetIds.has(market.asset.id) || heldAssetIds.has(symbol);
  const historyOk = closes.length >= config.minHistoryDays && latest > 0;
  const tradeable = market.asset.coinbaseProductId !== null && !STABLE_OR_WRAPPED.has(symbol);
  const liquidByVolume = market.volume24hUsd !== null && market.volume24hUsd >= config.minVolume24hUsd;
  const liquidByCap =
    market.marketCapUsd === null ||
    market.marketCapUsd >= config.minMarketCapUsd ||
    (market.rank !== null && market.rank <= config.maxRank);
  const liquidityOk = tradeable && liquidByVolume && liquidByCap;
  const trendConfirmed = historyOk && ma7 !== null && ma30 !== null && latest >= ma30 && ma7 >= ma30;
  const momentumConfirmed = ret7 !== null && ret30 !== null && ret7 > 0.5 && ret30 > 0;
  const notOverextended =
    (r === null || r <= config.maxRsi) &&
    (market.change24hPct === null || Math.abs(market.change24hPct) <= config.maxDailyMovePct) &&
    (ret7 === null || ret7 <= 35);
  const volatilityOk = vol === null || vol <= config.maxVolatilityPct;

  const trendScore = trendConfirmed && ma30 ? clamp((latest / ma30 - 1) / 0.12, 0, 1) : 0;
  const momentumScore =
    ret7 !== null && ret30 !== null
      ? 0.55 * scoreBand(ret7, 6, 0) + 0.45 * scoreBand(ret30, 15, -5)
      : 0;
  const rsiScore = r === null ? 0.4 : r < 35 ? 0.45 : r <= 62 ? 1 : r <= config.maxRsi ? (config.maxRsi - r) / (config.maxRsi - 62) : 0;
  const liquidityScore =
    market.volume24hUsd !== null ? clamp(Math.log10(market.volume24hUsd / config.minVolume24hUsd + 1) / 1.2, 0, 1) : 0;
  const volScore = vol === null ? 0.5 : clamp((config.maxVolatilityPct - vol) / config.maxVolatilityPct, 0, 1);

  const score = Math.round(30 * trendScore + 25 * momentumScore + 20 * rsiScore + 15 * liquidityScore + 10 * volScore);
  const hardPass =
    historyOk &&
    liquidityOk &&
    trendConfirmed &&
    momentumConfirmed &&
    notOverextended &&
    volatilityOk &&
    !alreadyHeld &&
    score >= config.minScore;
  const reasonCode = hardPass
    ? 'BUY_CANDIDATE_SCORE_CONFIRMED'
    : reasonForHold({ historyOk, liquidityOk, trendConfirmed, momentumConfirmed, notOverextended, volatilityOk, alreadyHeld });

  return {
    asset: market.asset,
    action: hardPass ? 'BUY' : 'HOLD',
    score,
    reasonCode,
    explanation: hardPass
      ? explainBuy(score, ret7, ret30, r)
      : `Candidate held: entry score ${score}/100 did not clear the configured buy filter.`,
    targetWeight: 0,
    priceUsd: market.priceUsd,
    checks: {
      trendConfirmed,
      momentumConfirmed,
      liquidityOk,
      notOverextended,
      volatilityOk,
      alreadyHeld,
    },
    metrics: {
      rsi14: r,
      return7dPct: ret7,
      return30dPct: ret30,
      volatility30dPct: vol,
      volume24hUsd: market.volume24hUsd,
      marketCapUsd: market.marketCapUsd,
    },
  };
}

export function buildBuyCandidateOverlay(
  policy: AllocationPolicy,
  holdings: Holding[],
  markets: BuyCandidateMarket[],
  config: BuyCandidateConfig = DEFAULT_BUY_CANDIDATE_CONFIG,
): BuyCandidateOverlay {
  const heldAssetIds = new Set(holdings.map((h) => h.asset.id));
  const evaluated = markets
    .map((m) => scoreBuyCandidate(m, heldAssetIds, config))
    .sort((a, b) => b.score - a.score);
  const selected = evaluated
    .filter((c) => c.action === 'BUY')
    .slice(0, Math.max(0, Math.floor(config.maxCandidates)));
  if (selected.length === 0 || policy.targets.length === 0 || holdings.length === 0) {
    return { targets: policy.targets, candidateHoldings: [], selected, evaluated };
  }

  const sleeve = clamp(config.sleevePct, 0, 0.25);
  const candidateWeight = Math.min(sleeve / selected.length, clamp(config.maxCandidateWeightPct, 0, 0.25));
  const selectedSleeve = candidateWeight * selected.length;
  const candidateIds = new Set(selected.map((c) => c.asset.id));
  const targets = [
    ...policy.targets
      .filter((t) => !candidateIds.has(t.assetId))
      .map((t) => ({ assetId: t.assetId, weight: t.weight * (1 - selectedSleeve) })),
    ...selected.map((c) => ({ assetId: c.asset.id, weight: candidateWeight })),
  ];

  const candidateHoldings: Holding[] = selected.map((c) => ({
    asset: c.asset,
    quantity: 0,
    avgCostUsd: 0,
    priceUsd: c.priceUsd,
    valueUsd: 0,
    unrealizedPnlUsd: null,
    unrealizedPnlPct: null,
  }));

  return {
    targets,
    candidateHoldings,
    selected: selected.map((c) => ({ ...c, targetWeight: candidateWeight })),
    evaluated,
  };
}

export function annotateCandidateBuyIntent(
  intent: ExecutionIntent,
  candidate: BuyCandidateScore | undefined,
): ExecutionIntent {
  if (!candidate || intent.asset.id !== candidate.asset.id || intent.side !== 'buy') return intent;
  return {
    ...intent,
    origin: 'rule',
    urgency: 'standard',
    referencePriceUsd: candidate.priceUsd,
    reason: `${candidate.explanation} Target sleeve ${(candidate.targetWeight * 100).toFixed(1)}%.`,
  };
}
