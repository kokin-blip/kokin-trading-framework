/**
 * Deep-history strategy validation (offline research, never drives trading).
 *
 * Pulls multi-year daily closes for the majors straight from Coinbase's free
 * paginated /candles API, then:
 *   1. races the six scoreboard tracks (hold/passive/signal/momentum/voltarget/
 *      trendvol) over the full window, with DSR significance + walk-forward;
 *   2. sweeps momentum/vol-target parameters over rolling windows to see which
 *      configs win robustly (not one-window luck);
 *   3. runs the purged-CV meta-label study on the mix index.
 *
 * Run: pnpm exec tsx scripts/research-deep.mts [--days 3000]
 */

import { backtestStrategies, type StrategyBacktestOptions } from '../src/core/execution/strategy-backtest';
import { momentumTargets, DEFAULT_MOMENTUM_CONFIG } from '../src/core/execution/momentum';
import { volTargetTargets } from '../src/core/execution/vol-target';
import { estimateTurnoverCostUsd, DEFAULT_TRADE_COST_CONFIG } from '../src/core/execution/trade-costs';
import {
  mulberry32,
  jointDailyReturns,
  syntheticMarket,
  bootstrapExcessPValue,
} from '../src/core/execution/monte-carlo';
import { backtestRotation, type RotationConfig } from '../src/core/execution/rotation';
import { runMetaLabelStudy } from '../src/core/execution/ml-meta-label';
import { fetchCoinbaseDailyHistory, type DailyClose } from '../src/core/market/coinbase';
import { evaluateLongTerm, DEFAULT_LONG_TERM_PARAMS } from '../src/core/market/longterm';
import type { CoinMeta } from '../src/core/market/prices';
import type { HttpClient, HttpResult } from '../src/core/http';

const DAYS = Number(process.argv.find((a, i) => process.argv[i - 1] === '--days') ?? 3000);
const CASH_APR = Number(process.argv.find((a, i) => process.argv[i - 1] === '--cash-apr') ?? 0);

// Minimal HttpClient over global fetch (script-only; the app uses core/http).
const http: HttpClient = {
  async getJson<T>(url: string): Promise<HttpResult<T>> {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'kokincrypto-research' } });
      if (!res.ok) return { ok: false, status: res.status, reason: 'http', retried: 0 } as HttpResult<T>;
      return { ok: true, data: (await res.json()) as T, status: res.status } as HttpResult<T>;
    } catch {
      return { ok: false, status: 0, reason: 'network', retried: 0 } as HttpResult<T>;
    }
  },
};

const MAJORS: CoinMeta[] = [
  { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' },
  { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', kind: 'major' },
  { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' },
  { id: 'chainlink', symbol: 'LINK', name: 'Chainlink', kind: 'major' },
  { id: 'litecoin', symbol: 'LTC', name: 'Litecoin', kind: 'major' },
];

/** ~24 liquid Coinbase USD pairs for the rotation study (kind 'custom' maps SYMBOL-USD). */
const UNIVERSE: CoinMeta[] = [
  ...MAJORS,
  { id: 'ripple', symbol: 'XRP', name: 'XRP', kind: 'major' },
  { id: 'cardano', symbol: 'ADA', name: 'Cardano', kind: 'major' },
  { id: 'avalanche-2', symbol: 'AVAX', name: 'Avalanche', kind: 'major' },
  { id: 'polkadot', symbol: 'DOT', name: 'Polkadot', kind: 'major' },
  { id: 'bitcoin-cash', symbol: 'BCH', name: 'Bitcoin Cash', kind: 'major' },
  { id: 'stellar', symbol: 'XLM', name: 'Stellar', kind: 'major' },
  { id: 'dogecoin', symbol: 'DOGE', name: 'Dogecoin', kind: 'major' },
  { id: 'uni', symbol: 'UNI', name: 'Uniswap', kind: 'custom' },
  { id: 'aave', symbol: 'AAVE', name: 'Aave', kind: 'custom' },
  { id: 'atom', symbol: 'ATOM', name: 'Cosmos', kind: 'custom' },
  { id: 'algo', symbol: 'ALGO', name: 'Algorand', kind: 'custom' },
  { id: 'fil', symbol: 'FIL', name: 'Filecoin', kind: 'custom' },
  { id: 'etc', symbol: 'ETC', name: 'Ethereum Classic', kind: 'custom' },
  { id: 'near', symbol: 'NEAR', name: 'NEAR', kind: 'custom' },
  { id: 'icp', symbol: 'ICP', name: 'Internet Computer', kind: 'custom' },
  { id: 'hbar', symbol: 'HBAR', name: 'Hedera', kind: 'custom' },
  { id: 'crv', symbol: 'CRV', name: 'Curve', kind: 'custom' },
  { id: 'mkr', symbol: 'MKR', name: 'Maker', kind: 'custom' },
  { id: 'grt', symbol: 'GRT', name: 'The Graph', kind: 'custom' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const evalSignal = (closes: number[]) => {
  const a = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS);
  return { action: a.action, rsi: a.rsi, regime: a.regime };
};

function fmt(n: number | null, dp = 2): string {
  return n === null || !Number.isFinite(n) ? '   —' : n.toFixed(dp).padStart(7);
}

function printTracks(r: ReturnType<typeof backtestStrategies>): void {
  const rows = ['hold', 'passive', 'signal', 'momentum', 'voltarget', 'trendvol'] as const;
  console.log('  track      totRet%   annRet%   maxDD%    vol%   Sharpe  Sortino   Calmar   cost$');
  for (const k of rows) {
    const t = r[k];
    const m = t.metrics;
    console.log(
      `  ${k.padEnd(9)}${fmt(m.totalReturnPct, 1)}  ${fmt(m.annualizedReturnPct, 1)}  ${fmt(m.maxDrawdownPct, 1)}  ${fmt(m.volatilityPct, 0)}  ${fmt(m.sharpe)}  ${fmt(m.sortino)}  ${fmt(m.calmar)}  ${t.costs.totalCostUsd.toFixed(0).padStart(6)}`,
    );
  }
  console.log(`  significance: ${r.significance.verdict} — ${r.significance.note}`);
  console.log(`  walk-forward: ${r.walkForward.verdict} — ${r.walkForward.note}`);
}

async function main(): Promise<void> {
  console.log(`Fetching up to ${DAYS} days of Coinbase daily closes for ${MAJORS.length} majors…`);
  const closesById: Record<string, number[]> = {};
  const histories: Record<string, DailyClose[]> = {};
  for (const coin of MAJORS) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DAYS });
    if (hist.length > 0) {
      histories[coin.symbol] = hist;
      closesById[coin.symbol] = hist.map((h) => h.close);
    }
    console.log(`  ${coin.symbol}: ${hist.length} days`);
    await sleep(350); // stay well under the public 10 req/s cap
  }
  const symbols = Object.keys(closesById);
  const base = symbols.map((s) => ({ assetId: s, weight: 1 / symbols.length }));

  const baseOpts: StrategyBacktestOptions = {
    warmup: DEFAULT_LONG_TERM_PARAMS.trendPeriod,
    rebalanceEveryDays: 7,
    commissionPct: 0.1,
    ...(CASH_APR > 0 ? { cashAprPct: CASH_APR } : {}),
    evalSignal,
  };

  console.log(`\n=== Full-window scoreboard (equal-weight ${symbols.join('/')}, 7d cadence, defaults${CASH_APR > 0 ? `, cash APR ${CASH_APR}%` : ''}) ===`);
  const full = backtestStrategies(closesById, base, baseOpts);
  console.log(`  window: ${full.days} tradeable days (${(full.days / 365).toFixed(1)}y)`);
  printTracks(full);

  // --- Rolling-window parameter sweep (reject one-window luck) -------------
  // Score = mean Sortino across windows; also track worst-window drawdown.
  console.log('\n=== Rolling-window sweep (2y windows, 6mo step) ===');
  const L = Math.min(...symbols.map((s) => closesById[s]!.length));
  // Calendar-align: trim every series to the shared most-recent L days FIRST,
  // so window index i is the same day for every asset.
  const alignedById: Record<string, number[]> = {};
  for (const sym of symbols) alignedById[sym] = closesById[sym]!.slice(-L);
  const windowDays = 730 + baseOpts.warmup;
  const stepDays = 182;
  const starts: number[] = [];
  for (let s = 0; s + windowDays <= L; s += stepDays) starts.push(s);
  if (starts.length === 0) starts.push(0);
  console.log(`  ${starts.length} windows of ${windowDays}d over ${L}d of aligned history`);

  interface Cand {
    id: string;
    cadence: number;
    momentum?: { lookbackDays: number; volatilityDays: number; maxRelativeTilt: number; defensiveScale: number; targetVolatilityPct: number };
    volTarget?: { targetVolPct: number; volLookbackDays: number; minExposure: number; maxExposure: number; trendGateDays: number; belowTrendMaxExposure: number };
  }
  const cands: Cand[] = [];
  for (const cadence of [7, 14, 30]) {
    for (const lookbackDays of [60, 90, 120, 180]) {
      for (const targetVolPct of [40, 50, 60]) {
        for (const trendGateDays of [100, 200]) {
          cands.push({
            id: `c${cadence}-lb${lookbackDays}-tv${targetVolPct}-tg${trendGateDays}`,
            cadence,
            momentum: { lookbackDays, volatilityDays: 30, maxRelativeTilt: 0.35, defensiveScale: 0.35, targetVolatilityPct: 55 },
            volTarget: { targetVolPct, volLookbackDays: 30, minExposure: 0.1, maxExposure: 1, trendGateDays, belowTrendMaxExposure: 0.5 },
          });
        }
      }
    }
  }

  interface Score {
    id: string;
    track: string;
    meanSortino: number;
    meanRet: number;
    worstDd: number;
    winsVsHold: number;
    n: number;
  }
  const scores: Score[] = [];
  for (const cand of cands) {
    const perTrack: Record<string, { sortinos: number[]; rets: number[]; dds: number[]; wins: number }> = {};
    for (const s of starts) {
      const slice: Record<string, number[]> = {};
      for (const sym of symbols) slice[sym] = alignedById[sym]!.slice(s, s + windowDays);
      const r = backtestStrategies(slice, base, {
        ...baseOpts,
        rebalanceEveryDays: cand.cadence,
        momentum: cand.momentum,
        volTarget: cand.volTarget,
      });
      for (const k of ['momentum', 'voltarget', 'trendvol'] as const) {
        const bucket = (perTrack[k] ??= { sortinos: [], rets: [], dds: [], wins: 0 });
        bucket.sortinos.push(r[k].metrics.sortino ?? 0);
        bucket.rets.push(r[k].metrics.totalReturnPct);
        bucket.dds.push(r[k].metrics.maxDrawdownPct);
        if (r[k].metrics.totalReturnPct > r.hold.metrics.totalReturnPct) bucket.wins += 1;
      }
    }
    for (const [track, b] of Object.entries(perTrack)) {
      const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
      scores.push({
        id: cand.id,
        track,
        meanSortino: mean(b.sortinos),
        meanRet: mean(b.rets),
        worstDd: Math.min(...b.dds),
        winsVsHold: (b.wins / Math.max(1, starts.length)) * 100,
        n: starts.length,
      });
    }
  }
  scores.sort((a, b) => b.meanSortino - a.meanSortino);
  console.log('  top 12 by mean Sortino across windows:');
  console.log('  config                    track      mSortino  mRet%   worstDD%  win%vsHold');
  for (const s of scores.slice(0, 12)) {
    console.log(
      `  ${s.id.padEnd(25)}${s.track.padEnd(10)}${fmt(s.meanSortino)}  ${fmt(s.meanRet, 1)}  ${fmt(s.worstDd, 1)}   ${s.winsVsHold.toFixed(0).padStart(5)}`,
    );
  }
  // Where do the defaults land?
  const def = scores.filter((s) => s.id === 'c7-lb90-tv50-tg100');
  console.log('  current defaults (c7-lb90-tv50-tg100):');
  for (const s of def) {
    console.log(
      `  ${s.id.padEnd(25)}${s.track.padEnd(10)}${fmt(s.meanSortino)}  ${fmt(s.meanRet, 1)}  ${fmt(s.worstDd, 1)}   ${s.winsVsHold.toFixed(0).padStart(5)}  (rank ${scores.indexOf(s) + 1}/${scores.length})`,
    );
  }

  // --- Meta-label study on the deep mix index ------------------------------
  console.log('\n=== Meta-label study (purged CV) on the equal-weight mix index ===');
  const mixIndex: number[] = [];
  for (let j = 0; j < L; j++) {
    let v = 0;
    for (const sym of symbols) {
      const arr = closesById[sym]!.slice(-L);
      const p0 = arr[0]!;
      if (p0 > 0) v += (1 / symbols.length) * (arr[j]! / p0);
    }
    mixIndex.push(v * 100);
  }
  const ml = runMetaLabelStudy(mixIndex);
  console.log(`  samples=${ml.samples} folds=${ml.folds} baseRate=${ml.baseRatePct.toFixed(0)}% AUC=${ml.aucOos?.toFixed(3) ?? '—'} precision=${ml.precisionOos === null ? '—' : (ml.precisionOos * 100).toFixed(0) + '%'} uplift=${ml.upliftPp === null ? '—' : ml.upliftPp.toFixed(1) + 'pp'}`);
  console.log(`  verdict: ${ml.verdict} — ${ml.note}`);
  const topW = [...ml.weights].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 5);
  console.log(`  top features: ${topW.map((w) => `${w.name}=${w.weight.toFixed(2)}`).join('  ')}`);
}

/**
 * Cross-sectional rotation study over the ragged ~24-coin universe: does
 * rotating into risk-adjusted strength beat holding BTC / equal-weighting the
 * same investable set, net of costs?
 */
async function rotationStudy(): Promise<void> {
  console.log(`\n=== Rotation study: fetching up to ${DAYS}d for ${UNIVERSE.length} coins ===`);
  const closesById: Record<string, number[]> = {};
  for (const coin of UNIVERSE) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DAYS });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    console.log(`  ${coin.symbol}: ${hist.length}d`);
    await sleep(350);
  }
  const universeN = Object.keys(closesById).length;
  console.log(`  ${universeN} coins with history\n`);

  // lb120 + inverse-vol won round 1 (and everything lost to costs) — round 2
  // attacks turnover: hold-buffer hysteresis × slower cadences.
  const grid: { id: string; config: RotationConfig; cadence: number }[] = [];
  for (const topN of [3, 5, 8]) {
    for (const cadence of [7, 14, 30]) {
      for (const holdBufferMultiple of [1, 2, 3]) {
        grid.push({
          id: `top${topN}-c${cadence}-buf${holdBufferMultiple}`,
          cadence,
          config: {
            topN,
            lookbackDays: 120,
            volatilityDays: 30,
            absoluteFilter: true,
            weighting: 'inverse_vol',
            holdBufferMultiple,
          },
        });
      }
    }
  }

  console.log('  config              totRet%   annRet%   maxDD%  Sharpe  Sortino   cost$');
  let benchmarksShown = false;
  const rows: { id: string; sortino: number; line: string }[] = [];
  for (const g of grid) {
    const r = backtestRotation(closesById, {
      rebalanceEveryDays: g.cadence,
      warmup: 200,
      config: g.config,
    });
    if (!benchmarksShown) {
      const b = r.holdAnchor;
      const e = r.equalWeight;
      console.log(`  hold ${r.anchorId?.padEnd(14) ?? ''}${fmt(b.totalReturnPct, 1)}  ${fmt(b.annualizedReturnPct, 1)}  ${fmt(b.maxDrawdownPct, 1)}  ${fmt(b.sharpe)}  ${fmt(b.sortino)}  ${b.totalCostUsd.toFixed(0).padStart(6)}`);
      console.log(`  equal-weight       ${fmt(e.totalReturnPct, 1)}  ${fmt(e.annualizedReturnPct, 1)}  ${fmt(e.maxDrawdownPct, 1)}  ${fmt(e.sharpe)}  ${fmt(e.sortino)}  ${e.totalCostUsd.toFixed(0).padStart(6)}`);
      console.log(`  (window ${r.days}d ≈ ${(r.days / 365).toFixed(1)}y, ${r.universe} coins)`);
      benchmarksShown = true;
    }
    const m = r.rotation;
    rows.push({
      id: g.id,
      sortino: m.sortino ?? -Infinity,
      line: `  ${g.id.padEnd(19)}${fmt(m.totalReturnPct, 1)}  ${fmt(m.annualizedReturnPct, 1)}  ${fmt(m.maxDrawdownPct, 1)}  ${fmt(m.sharpe)}  ${fmt(m.sortino)}  ${m.totalCostUsd.toFixed(0).padStart(6)}`,
    });
  }
  rows.sort((a, b) => b.sortino - a.sortino);
  for (const row of rows) console.log(row.line);
}

/** Full daily Fear & Greed history from alternative.me (free, keyless), oldest-first. */
async function fetchFearGreedHistory(): Promise<{ timeS: number; value: number }[]> {
  const res = await http.getJson<{ data: { timestamp: string; value: string }[] }>(
    'https://api.alternative.me/fng/?limit=0&format=json',
  );
  if (!res.ok || !Array.isArray(res.data.data)) return [];
  return res.data.data
    .map((d) => ({ timeS: Number(d.timestamp), value: Number(d.value) }))
    .filter((d) => Number.isFinite(d.timeS) && Number.isFinite(d.value))
    .sort((a, b) => a.timeS - b.timeS);
}

/**
 * Evidence pass 2: (a) sweep the previously-unswept defensive knobs on
 * calendar-aligned rolling windows; (b) race trendvol with/without a
 * contrarian Fear & Greed exposure overlay built from real 2018+ history.
 */
async function sweep2Study(): Promise<void> {
  console.log(`\n=== Sweep 2: defensive knobs + Fear & Greed overlay ===`);
  const closesById: Record<string, number[]> = {};
  for (const coin of MAJORS) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DAYS });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    await sleep(350);
  }
  const symbols = Object.keys(closesById);
  const base = symbols.map((sym) => ({ assetId: sym, weight: 1 / symbols.length }));
  const warmup = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
  const L = Math.min(...symbols.map((sym) => closesById[sym]!.length));
  const aligned: Record<string, number[]> = {};
  for (const sym of symbols) aligned[sym] = closesById[sym]!.slice(-L);

  const windowDays = 730 + warmup;
  const stepDays = 182;
  const starts: number[] = [];
  for (let st = 0; st + windowDays <= L; st += stepDays) starts.push(st);
  if (starts.length === 0) starts.push(0);
  console.log(`  ${symbols.join('/')}: ${L}d aligned, ${starts.length} rolling windows`);

  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
  const runWindows = (
    opts: Partial<StrategyBacktestOptions>,
    scaleFull?: number[],
  ): { track: 'momentum' | 'voltarget' | 'trendvol'; mSortino: number; mRet: number; worstDd: number }[] => {
    const per: Record<string, { so: number[]; re: number[]; dd: number[] }> = {};
    for (const st of starts) {
      const slice: Record<string, number[]> = {};
      for (const sym of symbols) slice[sym] = aligned[sym]!.slice(st, st + windowDays);
      const r = backtestStrategies(slice, base, {
        warmup,
        rebalanceEveryDays: 7,
        commissionPct: 0.1,
        evalSignal,
        ...opts,
        ...(scaleFull ? { exposureScale: scaleFull.slice(st, st + windowDays) } : {}),
      });
      for (const k of ['momentum', 'voltarget', 'trendvol'] as const) {
        const b = (per[k] ??= { so: [], re: [], dd: [] });
        b.so.push(r[k].metrics.sortino ?? 0);
        b.re.push(r[k].metrics.totalReturnPct);
        b.dd.push(r[k].metrics.maxDrawdownPct);
      }
    }
    return (['momentum', 'voltarget', 'trendvol'] as const).map((track) => ({
      track,
      mSortino: mean(per[track]!.so),
      mRet: mean(per[track]!.re),
      worstDd: Math.min(...per[track]!.dd),
    }));
  };

  // --- (a) defensive knobs ---
  console.log('\n  (a) defensive-knob sweep (lb120/tv50/tg100 fixed):');
  console.log('  config                       track      mSortino  mRet%   worstDD%');
  const rows: { id: string; track: string; mSortino: number; line: string }[] = [];
  for (const defensiveScale of [0.2, 0.35, 0.5]) {
    for (const maxRelativeTilt of [0.2, 0.35, 0.5]) {
      for (const belowTrendMaxExposure of [0.3, 0.5, 0.7]) {
        const id = `ds${defensiveScale}-rt${maxRelativeTilt}-bt${belowTrendMaxExposure}`;
        const res = runWindows({
          momentum: { lookbackDays: 120, volatilityDays: 30, maxRelativeTilt, defensiveScale, targetVolatilityPct: 55 },
          volTarget: { targetVolPct: 50, volLookbackDays: 30, minExposure: 0.1, maxExposure: 1, trendGateDays: 100, belowTrendMaxExposure },
        });
        for (const r of res) {
          rows.push({
            id,
            track: r.track,
            mSortino: r.mSortino,
            line: `  ${id.padEnd(28)}${r.track.padEnd(10)}${fmt(r.mSortino)}  ${fmt(r.mRet, 1)}  ${fmt(r.worstDd, 1)}`,
          });
        }
      }
    }
  }
  rows.sort((a, b) => b.mSortino - a.mSortino);
  for (const r of rows.slice(0, 12)) console.log(r.line);
  const dflt = rows.filter((r) => r.id === 'ds0.35-rt0.35-bt0.5');
  console.log('  current defaults (ds0.35-rt0.35-bt0.5):');
  for (const r of dflt) console.log(`${r.line}   (rank ${rows.indexOf(r) + 1}/${rows.length})`);

  // --- (b) Fear & Greed contrarian overlay on trendvol ---
  console.log('\n  (b) Fear & Greed contrarian overlay (real alternative.me history):');
  const fg = await fetchFearGreedHistory();
  if (fg.length === 0) {
    console.log('  F&G history unavailable — skipping.');
    return;
  }
  // Align: both series end ~today; take the last L values (pad head with 50 = neutral).
  const fgVals = fg.map((d) => d.value);
  const fgTail = fgVals.slice(-L);
  const padded = new Array(Math.max(0, L - fgTail.length)).fill(50).concat(fgTail);
  console.log(`  F&G: ${fg.length}d history, ${fgTail.length}d overlapping the aligned window`);
  const variants: { id: string; scale: (v: number) => number }[] = [
    { id: 'baseline (no overlay)', scale: () => 1 },
    { id: 'contrarian both ways', scale: (v) => (v <= 20 ? 1.2 : v <= 30 ? 1.1 : v >= 75 ? 0.7 : v >= 60 ? 0.85 : 1) },
    { id: 'trim greed only', scale: (v) => (v >= 75 ? 0.7 : v >= 60 ? 0.85 : 1) },
    { id: 'lean into fear only', scale: (v) => (v <= 20 ? 1.2 : v <= 30 ? 1.1 : 1) },
  ];
  console.log('  variant                      track      mSortino  mRet%   worstDD%');
  for (const v of variants) {
    const scaleSeries = padded.map((x) => v.scale(x));
    const res = runWindows({}, v.id === 'baseline (no overlay)' ? undefined : scaleSeries);
    for (const r of res.filter((x) => x.track !== 'momentum')) {
      console.log(`  ${v.id.padEnd(28)}${r.track.padEnd(10)}${fmt(r.mSortino)}  ${fmt(r.mRet, 1)}  ${fmt(r.worstDd, 1)}`);
    }
  }

  // --- (c) combined-candidate validation: current defaults vs the sweep winner ---
  console.log('\n  (c) combined candidate vs current defaults (rolling + full window):');
  const combos: { id: string; cadence: number; mom: NonNullable<StrategyBacktestOptions['momentum']>; vt: NonNullable<StrategyBacktestOptions['volTarget']> }[] = [
    {
      id: 'CURRENT c7 lb120 tv50 tg100 ds.35 rt.35 bt.5',
      cadence: 7,
      mom: { lookbackDays: 120, volatilityDays: 30, maxRelativeTilt: 0.35, defensiveScale: 0.35, targetVolatilityPct: 55 },
      vt: { targetVolPct: 50, volLookbackDays: 30, minExposure: 0.1, maxExposure: 1, trendGateDays: 100, belowTrendMaxExposure: 0.5 },
    },
    {
      id: 'CANDIDATE c14 lb120 tv40 tg100 ds.2 rt.35 bt.7',
      cadence: 14,
      mom: { lookbackDays: 120, volatilityDays: 30, maxRelativeTilt: 0.35, defensiveScale: 0.2, targetVolatilityPct: 55 },
      vt: { targetVolPct: 40, volLookbackDays: 30, minExposure: 0.1, maxExposure: 1, trendGateDays: 100, belowTrendMaxExposure: 0.7 },
    },
  ];
  console.log('  config                                        track      mSortino  mRet%   worstDD%');
  for (const c of combos) {
    const per: Record<string, { so: number[]; re: number[]; dd: number[] }> = {};
    for (const st of starts) {
      const slice: Record<string, number[]> = {};
      for (const sym of symbols) slice[sym] = aligned[sym]!.slice(st, st + windowDays);
      const r = backtestStrategies(slice, base, {
        warmup,
        rebalanceEveryDays: c.cadence,
        commissionPct: 0.1,
        evalSignal,
        momentum: c.mom,
        volTarget: c.vt,
      });
      for (const k of ['momentum', 'trendvol'] as const) {
        const b = (per[k] ??= { so: [], re: [], dd: [] });
        b.so.push(r[k].metrics.sortino ?? 0);
        b.re.push(r[k].metrics.totalReturnPct);
        b.dd.push(r[k].metrics.maxDrawdownPct);
      }
    }
    for (const k of ['momentum', 'trendvol'] as const) {
      const b = per[k]!;
      console.log(`  ${c.id.padEnd(46)}${k.padEnd(10)}${fmt(mean(b.so))}  ${fmt(mean(b.re), 1)}  ${fmt(Math.min(...b.dd), 1)}`);
    }
    const full = backtestStrategies(aligned, base, {
      warmup,
      rebalanceEveryDays: c.cadence,
      commissionPct: 0.1,
      evalSignal,
      momentum: c.mom,
      volTarget: c.vt,
    });
    console.log(
      `  ${''.padEnd(46)}full-window trendvol: ret ${fmt(full.trendvol.metrics.totalReturnPct, 1)}%  DD ${fmt(full.trendvol.metrics.maxDrawdownPct, 1)}%  Sortino ${fmt(full.trendvol.metrics.sortino)}  DSR ${full.significance.dsr === null ? '—' : Math.round(full.significance.dsr * 100) + '%'} (leader ${full.significance.leader})`,
    );
  }
}

/**
 * Holdout + robustness: the two legitimate evidence advances left.
 * (a) HOLDOUT: run the FROZEN defaults on 2016→mid-2021 BTC/ETH/LTC data — the
 *     span before the tuning window (all sweeps used the SOL-era last ~1844d),
 *     so no parameter has ever seen it.
 * (b) ROBUSTNESS: run the frozen defaults across mixes they were never tuned
 *     on and count where trendvol beats hold AND passive on Sortino.
 * No parameters may be changed based on these results — that would convert the
 * holdout into more training data. Report and stop.
 */
async function holdoutStudy(): Promise<void> {
  const DEEP = 4300;
  console.log(`\n=== Holdout + robustness (frozen defaults, ${DEEP}d fetch) ===`);
  const longCoins: CoinMeta[] = [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', kind: 'major' },
    { id: 'litecoin', symbol: 'LTC', name: 'Litecoin', kind: 'major' },
    { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' },
    { id: 'chainlink', symbol: 'LINK', name: 'Chainlink', kind: 'major' },
    { id: 'ripple', symbol: 'XRP', name: 'XRP', kind: 'major' },
  ];
  const closesById: Record<string, number[]> = {};
  for (const coin of longCoins) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DEEP });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    console.log(`  ${coin.symbol}: ${hist.length}d`);
    await sleep(350);
  }
  const warmup = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
  const TUNED_ON_DAYS = 1844; // the SOL-aligned window every sweep used

  // --- (a) holdout: BTC/ETH/LTC, everything BEFORE the tuning window ---
  const holdSyms = ['BTC', 'ETH', 'LTC'].filter((x) => closesById[x]);
  const L = Math.min(...holdSyms.map((x) => closesById[x]!.length));
  const holdoutLen = L - TUNED_ON_DAYS;
  console.log(`\n  (a) HOLDOUT — ${holdSyms.join('/')}: ${L}d aligned, first ${holdoutLen}d (pre-tuning era) only`);
  if (holdoutLen > warmup + 200) {
    const slice: Record<string, number[]> = {};
    for (const x of holdSyms) slice[x] = closesById[x]!.slice(-L).slice(0, holdoutLen);
    const base = holdSyms.map((x) => ({ assetId: x, weight: 1 / holdSyms.length }));
    const r = backtestStrategies(slice, base, {
      warmup,
      rebalanceEveryDays: 14,
      commissionPct: 0.1,
      evalSignal,
    });
    console.log(`  window: ${r.days} tradeable days (${(r.days / 365).toFixed(1)}y of NEVER-TUNED-ON data)`);
    printTracks(r);
  } else {
    console.log('  not enough pre-tuning history — skipped');
  }

  // --- (b) robustness battery: frozen defaults across untuned mixes ---
  console.log('\n  (b) ROBUSTNESS — frozen defaults across mixes (full aligned window each):');
  const mixes: { id: string; syms: string[] }[] = [
    { id: 'BTC only', syms: ['BTC'] },
    { id: 'ETH only', syms: ['ETH'] },
    { id: 'BTC/ETH', syms: ['BTC', 'ETH'] },
    { id: 'BTC/ETH/LTC', syms: ['BTC', 'ETH', 'LTC'] },
    { id: 'BTC/ETH/SOL', syms: ['BTC', 'ETH', 'SOL'] },
    { id: 'majors5', syms: ['BTC', 'ETH', 'SOL', 'LINK', 'LTC'] },
    { id: "Erick's mix", syms: ['BTC', 'ETH', 'XRP', 'SOL'] },
  ];
  console.log('  mix           days   tvRet%   tvDD%  tvSortino  holdSort  passSort  beats both?');
  let wins = 0;
  let counted = 0;
  for (const m of mixes) {
    const syms = m.syms.filter((x) => closesById[x]);
    if (syms.length !== m.syms.length) continue;
    const base = syms.map((x) => ({ assetId: x, weight: 1 / syms.length }));
    const sliced: Record<string, number[]> = {};
    for (const x of syms) sliced[x] = closesById[x]!;
    const r = backtestStrategies(sliced, base, {
      warmup,
      rebalanceEveryDays: 14,
      commissionPct: 0.1,
      evalSignal,
    });
    const tv = r.trendvol.metrics;
    const hs = r.hold.metrics.sortino;
    const ps = r.passive.metrics.sortino;
    const beats = tv.sortino !== null && (hs === null || tv.sortino > hs) && (ps === null || tv.sortino > ps);
    counted += 1;
    if (beats) wins += 1;
    console.log(
      `  ${m.id.padEnd(13)}${String(r.days).padStart(5)}  ${fmt(tv.totalReturnPct, 1)} ${fmt(tv.maxDrawdownPct, 1)}  ${fmt(tv.sortino)}   ${fmt(hs)}  ${fmt(ps)}   ${beats ? 'YES' : 'no'}`,
    );
  }
  console.log(`  → trendvol beats hold AND passive on Sortino in ${wins}/${counted} mixes.`);
}

/**
 * Monte Carlo study — "more data" the honest way (frozen defaults; no retuning):
 * (a) bootstrap p-values on the REAL path: is trendvol's daily excess over
 *     hold/passive distinguishable from chance (White's-Reality-Check style)?
 * (b) N synthetic markets (stationary block bootstrap of the joint returns):
 *     how often does the frozen strategy win across alternate histories, and
 *     how bad are the tails?
 */
async function monteCarloStudy(): Promise<void> {
  const N_PATHS = Number(process.argv.find((a, i) => process.argv[i - 1] === '--paths') ?? 400);
  const BLOCK = Number(process.argv.find((a, i) => process.argv[i - 1] === '--block') ?? 20);
  console.log(`\n=== Monte Carlo (frozen defaults, ${N_PATHS} synthetic markets) ===`);
  const closesById: Record<string, number[]> = {};
  for (const coin of MAJORS) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DAYS });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    await sleep(350);
  }
  const symbols = Object.keys(closesById);
  const base = symbols.map((sym) => ({ assetId: sym, weight: 1 / symbols.length }));
  const warmup = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
  const opts: StrategyBacktestOptions = { warmup, rebalanceEveryDays: 14, commissionPct: 0.1, evalSignal };

  // --- (a) real-path bootstrap p-values -----------------------------------
  const real = backtestStrategies(closesById, base, opts);
  const rets = (eq: { value: number }[]) => {
    const out: number[] = [];
    for (let i = 1; i < eq.length; i++) if (eq[i - 1]!.value > 0) out.push(eq[i]!.value / eq[i - 1]!.value - 1);
    return out;
  };
  const tv = rets(real.trendvol.equity);
  console.log(`  real path: ${real.days} tradeable days (${(real.days / 365).toFixed(1)}y), trendvol vs benchmarks:`);
  for (const [name, eq] of [['hold', real.hold.equity], ['passive', real.passive.equity]] as const) {
    const p = bootstrapExcessPValue(tv, rets(eq), { resamples: 4000, meanBlockLen: 20, seed: 42 });
    console.log(
      `    vs ${name.padEnd(8)} mean daily excess ${(p.observedMeanExcess * 10000).toFixed(2)}bp → bootstrap p = ${p.pValue.toFixed(4)} (${p.resamples} resamples)`,
    );
  }

  // --- (b) synthetic markets ----------------------------------------------
  const joint = jointDailyReturns(closesById);
  const days = joint.returns.length; // same length as the real window
  console.log(`\n  synthetic markets: ${N_PATHS} paths × ${days}d (block bootstrap, mean block ${BLOCK}d)`);
  const rand = mulberry32(1234);
  const wins = { vsHold: 0, vsPassive: 0, both: 0 };
  const tvSortinos: number[] = [];
  const tvRets: number[] = [];
  const tvDds: number[] = [];
  let counted = 0;
  const t0 = Date.now();
  for (let pth = 0; pth < N_PATHS; pth++) {
    const market = syntheticMarket(joint, days, BLOCK, rand);
    const r = backtestStrategies(market, base, opts);
    const tvm = r.trendvol.metrics;
    if (r.days < 100 || tvm.sortino === null) continue;
    counted += 1;
    tvSortinos.push(tvm.sortino);
    tvRets.push(tvm.totalReturnPct);
    tvDds.push(tvm.maxDrawdownPct);
    const beatsHold = r.hold.metrics.sortino === null || tvm.sortino > r.hold.metrics.sortino;
    const beatsPassive = r.passive.metrics.sortino === null || tvm.sortino > r.passive.metrics.sortino;
    if (beatsHold) wins.vsHold += 1;
    if (beatsPassive) wins.vsPassive += 1;
    if (beatsHold && beatsPassive) wins.both += 1;
  }
  const pct = (k: number) => `${((k / Math.max(1, counted)) * 100).toFixed(1)}%`;
  const q = (xs: number[], p: number) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  };
  console.log(`  ${counted} usable paths in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`  trendvol beats hold on Sortino:    ${pct(wins.vsHold)}`);
  console.log(`  trendvol beats passive on Sortino: ${pct(wins.vsPassive)}`);
  console.log(`  beats BOTH:                        ${pct(wins.both)}`);
  console.log(`  trendvol Sortino  p5 ${q(tvSortinos, 0.05).toFixed(2)} · median ${q(tvSortinos, 0.5).toFixed(2)} · p95 ${q(tvSortinos, 0.95).toFixed(2)}`);
  console.log(`  trendvol return%  p5 ${q(tvRets, 0.05).toFixed(1)} · median ${q(tvRets, 0.5).toFixed(1)} · p95 ${q(tvRets, 0.95).toFixed(1)}`);
  console.log(`  trendvol maxDD%   p5 ${q(tvDds, 0.05).toFixed(1)} · median ${q(tvDds, 0.5).toFixed(1)} · worst ${Math.min(...tvDds).toFixed(1)}`);
}

/**
 * PRE-REGISTERED volume-confirmation study (single variant, no grid):
 * a positive-momentum asset whose 30d avg volume sits below its prior 90d
 * baseline is an "unconfirmed rally" — halve its weight. Negative-momentum
 * handling unchanged. Decision rule fixed in advance: adopt only if the gate
 * beats frozen trendvol on mean Sortino across the modern rolling windows AND
 * on the 2016–21 holdout, without sacrificing >10% of return. Otherwise it is
 * recorded as a negative result and nothing changes.
 */
async function volumeStudy(): Promise<void> {
  const DEEP = 4300;
  console.log(`\n=== Volume-confirmation study (pre-registered, frozen defaults) ===`);
  const coins: CoinMeta[] = [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', kind: 'major' },
    { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' },
    { id: 'chainlink', symbol: 'LINK', name: 'Chainlink', kind: 'major' },
    { id: 'litecoin', symbol: 'LTC', name: 'Litecoin', kind: 'major' },
  ];
  const closesById: Record<string, number[]> = {};
  const volumesById: Record<string, number[]> = {};
  for (const coin of coins) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DEEP });
    if (hist.length > 0) {
      closesById[coin.symbol] = hist.map((h) => h.close);
      volumesById[coin.symbol] = hist.map((h) => h.volume ?? 0);
    }
    console.log(`  ${coin.symbol}: ${hist.length}d (${hist.filter((h) => (h.volume ?? 0) > 0).length} with volume)`);
    await sleep(350);
  }
  const warmup = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
  const CADENCE = 14;

  /** Volume confirmation ratio: avg(vol last 30d) / avg(vol prior 90d); null if unknown. */
  const volRatio = (vols: number[]): number | null => {
    if (vols.length < 121) return null;
    const recent = vols.slice(-30);
    const prior = vols.slice(-120, -30);
    const m = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
    const p = m(prior);
    return p > 0 ? m(recent) / p : null;
  };

  interface Track { totalReturnPct: number; maxDrawdownPct: number; sortino: number | null }
  const metricsOf = (eq: number[]): Track => {
    if (eq.length < 2 || eq[0]! <= 0) return { totalReturnPct: 0, maxDrawdownPct: 0, sortino: null };
    const rets: number[] = [];
    let peak = eq[0]!;
    let dd = 0;
    for (let i = 1; i < eq.length; i++) {
      rets.push(eq[i]! / eq[i - 1]! - 1);
      peak = Math.max(peak, eq[i]!);
      dd = Math.min(dd, (eq[i]! - peak) / peak);
    }
    const n = eq.length - 1;
    const ann = Math.pow(eq[eq.length - 1]! / eq[0]!, 365 / n) - 1;
    const downside = rets.filter((r) => r < 0);
    const ddv = downside.length ? Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length) * Math.sqrt(365) : 0;
    return { totalReturnPct: (eq[eq.length - 1]! / eq[0]! - 1) * 100, maxDrawdownPct: dd * 100, sortino: ddv > 0 ? ann / ddv : null };
  };

  /** Trendvol replay with an optional volume gate. gate=false must reproduce core trendvol. */
  const replay = (
    closes: Record<string, number[]>,
    volumes: Record<string, number[]>,
    gate: boolean,
  ): Track => {
    const syms = Object.keys(closes);
    const L = Math.min(...syms.map((x) => closes[x]!.length));
    const al: Record<string, number[]> = {};
    const av: Record<string, number[]> = {};
    for (const x of syms) {
      al[x] = closes[x]!.slice(-L);
      av[x] = (volumes[x] ?? []).slice(-L);
    }
    const w0 = 1 / syms.length;
    const baseList = syms.map((x) => ({ assetId: x, weight: w0 }));
    const mixIndex: number[] = [];
    for (let j = 0; j < L; j++) {
      let v = 0;
      for (const x of syms) {
        const p0 = al[x]![0]!;
        if (p0 > 0) v += w0 * (al[x]![j]! / p0);
      }
      mixIndex.push(v);
    }
    const prices = (j: number) => new Map(syms.map((x) => [x, al[x]![j]!]));
    let cash = 10_000;
    let units = new Map<string, number>();
    const value = (j: number) => {
      let v = cash;
      for (const [x, u] of units) v += u * (al[x]![j]! ?? 0);
      return v;
    };
    const rebalance = (j: number, weights: Map<string, number>) => {
      const v = value(j);
      if (v <= 0) return;
      let turnover = 0;
      for (const [x, price] of prices(j)) {
        turnover += Math.abs((weights.get(x) ?? 0) * v - (units.get(x) ?? 0) * price);
      }
      const invested = [...weights.values()].reduce((s, w) => s + w, 0);
      turnover += Math.abs((1 - invested) * v - cash);
      const cost = estimateTurnoverCostUsd(turnover, DEFAULT_TRADE_COST_CONFIG);
      const va = Math.max(0, v - cost);
      const nu = new Map<string, number>();
      for (const [x, price] of prices(j)) if (price > 0 && (weights.get(x) ?? 0) > 0) nu.set(x, ((weights.get(x) ?? 0) * va) / price);
      units = nu;
      cash = Math.max(0, (1 - invested) * va);
    };
    const eq: number[] = [];
    for (let j = warmup; j < L; j++) {
      const t = j - warmup;
      if (t === 0 || (t > 0 && t % CADENCE === 0)) {
        const toDate: Record<string, number[]> = {};
        for (const x of syms) toDate[x] = al[x]!.slice(0, j + 1);
        const mom = momentumTargets(baseList, toDate, DEFAULT_MOMENTUM_CONFIG);
        const momW = mom.stats.length > 0 ? new Map(mom.targets.map((x) => [x.assetId, x.weight])) : new Map(baseList.map((x) => [x.assetId, x.weight]));
        if (gate) {
          const retById = new Map(mom.stats.map((st) => [st.assetId, st.returnPct]));
          for (const [x, w] of momW) {
            const r = retById.get(x);
            const vr = volRatio(av[x]!.slice(0, j + 1));
            // Unconfirmed rally: positive momentum on fading volume → halve.
            if (r !== undefined && r > 0 && vr !== null && vr < 1) momW.set(x, w * 0.5);
          }
        }
        const vt = volTargetTargets(baseList, mixIndex.slice(0, j + 1));
        const weights = new Map<string, number>();
        for (const [x, w] of momW) weights.set(x, w * vt.exposure);
        if (t === 0) {
          // Match core: day-0 book starts at the BASE mix, tactical from the next cadence.
          rebalance(j, new Map(baseList.map((x) => [x.assetId, x.weight])));
        } else {
          rebalance(j, weights);
        }
      }
      eq.push(value(j));
    }
    return metricsOf(eq);
  };

  const fmtT = (t: Track) => `ret ${fmt(t.totalReturnPct, 1)}%  DD ${fmt(t.maxDrawdownPct, 1)}%  Sortino ${fmt(t.sortino)}`;

  // Sanity: gate OFF must track core trendvol on the modern full window.
  const core = backtestStrategies(closesById, Object.keys(closesById).map((x) => ({ assetId: x, weight: 1 / Object.keys(closesById).length })), {
    warmup, rebalanceEveryDays: CADENCE, tradeCosts: DEFAULT_TRADE_COST_CONFIG, evalSignal,
  });
  const off = replay(closesById, volumesById, false);
  console.log(`\n  sanity — core trendvol: ${fmtT({ totalReturnPct: core.trendvol.metrics.totalReturnPct, maxDrawdownPct: core.trendvol.metrics.maxDrawdownPct, sortino: core.trendvol.metrics.sortino })}`);
  console.log(`  sanity — replay (gate off):   ${fmtT(off)}  ← must be close to core`);

  // Modern rolling windows.
  const syms = Object.keys(closesById);
  const L = Math.min(...syms.map((x) => closesById[x]!.length));
  const alC: Record<string, number[]> = {};
  const alV: Record<string, number[]> = {};
  for (const x of syms) { alC[x] = closesById[x]!.slice(-L); alV[x] = volumesById[x]!.slice(-L); }
  const windowDays = 730 + warmup;
  const starts: number[] = [];
  for (let st = 0; st + windowDays <= L; st += 182) starts.push(st);
  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
  for (const gate of [false, true]) {
    const so: number[] = []; const re: number[] = []; const dd: number[] = [];
    for (const st of starts) {
      const c: Record<string, number[]> = {}; const v: Record<string, number[]> = {};
      for (const x of syms) { c[x] = alC[x]!.slice(st, st + windowDays); v[x] = alV[x]!.slice(st, st + windowDays); }
      const m = replay(c, v, gate);
      so.push(m.sortino ?? 0); re.push(m.totalReturnPct); dd.push(m.maxDrawdownPct);
    }
    console.log(`  modern rolling (${starts.length}w) gate=${gate ? 'ON ' : 'off'}: mSortino ${fmt(mean(so))}  mRet ${fmt(mean(re), 1)}%  worstDD ${fmt(Math.min(...dd), 1)}%`);
  }

  // Holdout 2016→mid-2021 (BTC/ETH/LTC, pre-tuning era).
  const hSyms = ['BTC', 'ETH', 'LTC'];
  const hl = Math.min(...hSyms.map((x) => closesById[x]!.length));
  const cut = hl - 1844;
  if (cut > warmup + 200) {
    for (const gate of [false, true]) {
      const c: Record<string, number[]> = {}; const v: Record<string, number[]> = {};
      for (const x of hSyms) { c[x] = closesById[x]!.slice(-hl).slice(0, cut); v[x] = volumesById[x]!.slice(-hl).slice(0, cut); }
      const m = replay(c, v, gate);
      console.log(`  holdout 2016–21      gate=${gate ? 'ON ' : 'off'}: ${fmtT(m)}`);
    }
  }
}

/**
 * PRE-REGISTERED profit-protect study (Erick's idea, plan hashed-quill):
 * when strategy equity is ≥2% above its baseline AND has retraced ≥1% from its
 * high-water mark, harvest the profit above baseline into a BANKED CASH sleeve
 * that leaves the strategy book for good (baseline then resets). Metrics are on
 * TOTAL equity (book + bank). Decision rule fixed before running: adopt only if
 * it beats frozen trendvol on mean Sortino across the modern rolling windows
 * AND the 2016–21 holdout, without >10% relative return sacrifice. A 4%-APR
 * banked-yield line is reported from the same run (not a second search).
 */
async function profitProtectStudy(): Promise<void> {
  const DEEP = 4300;
  const MIN_GAIN = 0.02;
  const RETRACE = 0.01;
  console.log(`\n=== Profit-protect study (pre-registered; +${MIN_GAIN * 100}% gain, ${RETRACE * 100}% retrace, bank-and-reset) ===`);
  const coins: CoinMeta[] = [
    { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', kind: 'major' },
    { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', kind: 'major' },
    { id: 'solana', symbol: 'SOL', name: 'Solana', kind: 'major' },
    { id: 'chainlink', symbol: 'LINK', name: 'Chainlink', kind: 'major' },
    { id: 'litecoin', symbol: 'LTC', name: 'Litecoin', kind: 'major' },
  ];
  const closesById: Record<string, number[]> = {};
  for (const coin of coins) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DEEP });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    console.log(`  ${coin.symbol}: ${hist.length}d`);
    await sleep(350);
  }
  const warmup = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
  const CADENCE = 14;
  const BANK_APR_DAILY = Math.pow(1.04, 1 / 365);

  interface Track { totalReturnPct: number; maxDrawdownPct: number; sortino: number | null; harvests?: number; bankedPct?: number; totalReturnPct4?: number }
  const metricsOf = (eq: number[]): Track => {
    if (eq.length < 2 || eq[0]! <= 0) return { totalReturnPct: 0, maxDrawdownPct: 0, sortino: null };
    const rets: number[] = [];
    let peak = eq[0]!;
    let dd = 0;
    for (let i = 1; i < eq.length; i++) {
      rets.push(eq[i]! / eq[i - 1]! - 1);
      peak = Math.max(peak, eq[i]!);
      dd = Math.min(dd, (eq[i]! - peak) / peak);
    }
    const n = eq.length - 1;
    const ann = Math.pow(eq[eq.length - 1]! / eq[0]!, 365 / n) - 1;
    const downside = rets.filter((r) => r < 0);
    const ddv = downside.length ? Math.sqrt(downside.reduce((s, r) => s + r * r, 0) / downside.length) * Math.sqrt(365) : 0;
    return { totalReturnPct: (eq[eq.length - 1]! / eq[0]! - 1) * 100, maxDrawdownPct: dd * 100, sortino: ddv > 0 ? ann / ddv : null };
  };

  /** Trendvol replay with an optional profit-protect overlay (bank-and-reset). */
  const replay = (closes: Record<string, number[]>, protect: boolean): Track => {
    const syms = Object.keys(closes);
    const L = Math.min(...syms.map((x) => closes[x]!.length));
    const al: Record<string, number[]> = {};
    for (const x of syms) al[x] = closes[x]!.slice(-L);
    const w0 = 1 / syms.length;
    const baseList = syms.map((x) => ({ assetId: x, weight: w0 }));
    const mixIndex: number[] = [];
    for (let j = 0; j < L; j++) {
      let v = 0;
      for (const x of syms) {
        const p0 = al[x]![0]!;
        if (p0 > 0) v += w0 * (al[x]![j]! / p0);
      }
      mixIndex.push(v);
    }
    const prices = (j: number) => new Map(syms.map((x) => [x, al[x]![j]!]));
    let cash = 10_000;
    let units = new Map<string, number>();
    let banked = 0;
    let banked4 = 0;
    let harvests = 0;
    const bookValue = (j: number) => {
      let v = cash;
      for (const [x, u] of units) v += u * (al[x]![j]! ?? 0);
      return v;
    };
    const rebalance = (j: number, weights: Map<string, number>) => {
      const v = bookValue(j);
      if (v <= 0) return;
      let turnover = 0;
      for (const [x, price] of prices(j)) {
        turnover += Math.abs((weights.get(x) ?? 0) * v - (units.get(x) ?? 0) * price);
      }
      const invested = [...weights.values()].reduce((s, w) => s + w, 0);
      turnover += Math.abs((1 - invested) * v - cash);
      const cost = estimateTurnoverCostUsd(turnover, DEFAULT_TRADE_COST_CONFIG);
      const va = Math.max(0, v - cost);
      const nu = new Map<string, number>();
      for (const [x, price] of prices(j)) if (price > 0 && (weights.get(x) ?? 0) > 0) nu.set(x, ((weights.get(x) ?? 0) * va) / price);
      units = nu;
      cash = Math.max(0, (1 - invested) * va);
    };
    let baseline = 0;
    let hwm = 0;
    const eq: number[] = [];
    for (let j = warmup; j < L; j++) {
      const t = j - warmup;
      if (t > 0) banked4 *= BANK_APR_DAILY;
      if (t === 0 || (t > 0 && t % CADENCE === 0)) {
        const toDate: Record<string, number[]> = {};
        for (const x of syms) toDate[x] = al[x]!.slice(0, j + 1);
        const mom = momentumTargets(baseList, toDate, DEFAULT_MOMENTUM_CONFIG);
        const momW = mom.stats.length > 0 ? new Map(mom.targets.map((x) => [x.assetId, x.weight])) : new Map(baseList.map((x) => [x.assetId, x.weight]));
        const vt = volTargetTargets(baseList, mixIndex.slice(0, j + 1));
        const weights = new Map<string, number>();
        for (const [x, w] of momW) weights.set(x, w * vt.exposure);
        rebalance(j, t === 0 ? new Map(baseList.map((x) => [x.assetId, x.weight])) : weights);
        if (t === 0) {
          baseline = bookValue(j);
          hwm = baseline;
        }
      }
      let book = bookValue(j);
      if (protect) {
        hwm = Math.max(hwm, book);
        if (book >= baseline * (1 + MIN_GAIN) && book <= hwm * (1 - RETRACE)) {
          const profit = book - baseline;
          // Proportional sell of `profit` worth of the invested book.
          const investedVal = book - cash;
          if (investedVal > 0 && profit > 0) {
            const sellFrac = Math.min(1, profit / investedVal);
            for (const [x, u] of units) units.set(x, u * (1 - sellFrac));
            const cost = estimateTurnoverCostUsd(profit, DEFAULT_TRADE_COST_CONFIG);
            banked += profit - cost;
            banked4 += profit - cost;
            harvests += 1;
            book = bookValue(j);
            baseline = book;
            hwm = book;
          }
        }
      }
      eq.push(book + banked);
    }
    const m = metricsOf(eq);
    const last = eq[eq.length - 1]!;
    return {
      ...m,
      harvests,
      bankedPct: last > 0 ? (banked / last) * 100 : 0,
      totalReturnPct4: ((eq[eq.length - 1]! - banked + banked4) / eq[0]! - 1) * 100,
    };
  };

  const fmtT = (t: Track) =>
    `ret ${fmt(t.totalReturnPct, 1)}%  DD ${fmt(t.maxDrawdownPct, 1)}%  Sortino ${fmt(t.sortino)}` +
    (t.harvests !== undefined ? `  harvests ${String(t.harvests).padStart(3)}  banked ${fmt(t.bankedPct ?? 0, 0)}%  ret@4%bank ${fmt(t.totalReturnPct4 ?? t.totalReturnPct, 1)}%` : '');

  // Sanity: protect OFF must reproduce core trendvol.
  const syms = Object.keys(closesById);
  const core = backtestStrategies(closesById, syms.map((x) => ({ assetId: x, weight: 1 / syms.length })), {
    warmup, rebalanceEveryDays: CADENCE, tradeCosts: DEFAULT_TRADE_COST_CONFIG, evalSignal,
  });
  console.log(`\n  sanity — core trendvol:      ret ${fmt(core.trendvol.metrics.totalReturnPct, 1)}%  DD ${fmt(core.trendvol.metrics.maxDrawdownPct, 1)}%  Sortino ${fmt(core.trendvol.metrics.sortino)}`);
  console.log(`  sanity — replay (protect off): ${fmtT(replay(closesById, false))}  ← must match core`);

  // Modern rolling windows.
  const L = Math.min(...syms.map((x) => closesById[x]!.length));
  const alC: Record<string, number[]> = {};
  for (const x of syms) alC[x] = closesById[x]!.slice(-L);
  const windowDays = 730 + warmup;
  const starts: number[] = [];
  for (let st = 0; st + windowDays <= L; st += 182) starts.push(st);
  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
  for (const protect of [false, true]) {
    const so: number[] = []; const re: number[] = []; const dd: number[] = []; let hv = 0;
    for (const st of starts) {
      const c: Record<string, number[]> = {};
      for (const x of syms) c[x] = alC[x]!.slice(st, st + windowDays);
      const m = replay(c, protect);
      so.push(m.sortino ?? 0); re.push(m.totalReturnPct); dd.push(m.maxDrawdownPct); hv += m.harvests ?? 0;
    }
    console.log(`  modern rolling (${starts.length}w) protect=${protect ? 'ON ' : 'off'}: mSortino ${fmt(mean(so))}  mRet ${fmt(mean(re), 1)}%  worstDD ${fmt(Math.min(...dd), 1)}%${protect ? `  harvests ${hv}` : ''}`);
  }
  console.log(`  full window        protect=off: ${fmtT(replay(closesById, false))}`);
  console.log(`  full window        protect=ON : ${fmtT(replay(closesById, true))}`);

  // Holdout 2016 → mid-2021.
  const hSyms = ['BTC', 'ETH', 'LTC'];
  const hl = Math.min(...hSyms.map((x) => closesById[x]!.length));
  const cut = hl - 1844;
  if (cut > warmup + 200) {
    for (const protect of [false, true]) {
      const c: Record<string, number[]> = {};
      for (const x of hSyms) c[x] = closesById[x]!.slice(-hl).slice(0, cut);
      console.log(`  holdout 2016–21    protect=${protect ? 'ON ' : 'off'}: ${fmtT(replay(c, protect))}`);
    }
  }
}

/**
 * Pre-registered multi-lookback trend-ensemble study (vault note 43). Compares the
 * incumbent single-lookback-120 momentum config against a [63,126,252]-day trend
 * ensemble (Faber/AQR), on the momentum + trendvol tracks, full-window + rolling.
 * Run: pnpm exec tsx scripts/research-deep.mts --only-ensemble [--days 4300]
 */
async function ensembleStudy(): Promise<void> {
  console.log(`\n=== Trend-ensemble study (pre-registered, vault 43) ===`);
  console.log(`Fetching up to ${DAYS}d of Coinbase closes for ${MAJORS.length} majors…`);
  const closesById: Record<string, number[]> = {};
  for (const coin of MAJORS) {
    const hist = await fetchCoinbaseDailyHistory(http, coin, { maxDays: DAYS });
    if (hist.length > 0) closesById[coin.symbol] = hist.map((h) => h.close);
    console.log(`  ${coin.symbol}: ${hist.length}d`);
    await sleep(350);
  }
  const symbols = Object.keys(closesById);
  const base = symbols.map((s) => ({ assetId: s, weight: 1 / symbols.length }));
  const baseOpts: StrategyBacktestOptions = {
    warmup: DEFAULT_LONG_TERM_PARAMS.trendPeriod,
    rebalanceEveryDays: 14, // the app's frozen default cadence
    commissionPct: 0.1,
    evalSignal,
  };

  const configs: [string, StrategyBacktestOptions['momentum']][] = [
    ['single-lb120 (incumbent)', DEFAULT_MOMENTUM_CONFIG],
    ['ensemble [63,126,252]', { ...DEFAULT_MOMENTUM_CONFIG, lookbackDaysEnsemble: [63, 126, 252] }],
    ['ensemble [21,63,126,252] 2ndary', { ...DEFAULT_MOMENTUM_CONFIG, lookbackDaysEnsemble: [21, 63, 126, 252] }],
  ];

  console.log(`\n  Full window (${symbols.join('/')}, 14d cadence):`);
  console.log('  config                            momSort  momDD%   tvSort   tvDD%   leader    DSR%  walkFwd');
  for (const [name, mom] of configs) {
    const r = backtestStrategies(closesById, base, { ...baseOpts, momentum: mom });
    console.log(
      `  ${name.padEnd(32)}${fmt(r.momentum.metrics.sortino)} ${fmt(r.momentum.metrics.maxDrawdownPct, 1)}  ${fmt(r.trendvol.metrics.sortino)} ${fmt(r.trendvol.metrics.maxDrawdownPct, 1)}  ${r.significance.leader.padEnd(9)}${fmt(r.significance.dsr === null ? null : r.significance.dsr * 100, 0)}  ${r.walkForward.verdict}`,
    );
  }

  // Rolling 2y windows (reject one-window luck), calendar-aligned.
  const L = Math.min(...symbols.map((s) => closesById[s]!.length));
  const alignedById: Record<string, number[]> = {};
  for (const sym of symbols) alignedById[sym] = closesById[sym]!.slice(-L);
  const windowDays = 730 + baseOpts.warmup;
  const stepDays = 182;
  const starts: number[] = [];
  for (let s = 0; s + windowDays <= L; s += stepDays) starts.push(s);
  if (starts.length === 0) starts.push(0);
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const worst = (a: number[]) => (a.length ? Math.min(...a) : NaN); // maxDD is negative
  console.log(`\n  Rolling ${starts.length} windows of ${windowDays}d (2y+warmup, 6mo step) over ${L}d:`);
  console.log('  config                            mom:mSort worstDD%   tv:mSort worstDD%');
  for (const [name, mom] of configs) {
    const momS: number[] = [];
    const momDD: number[] = [];
    const tvS: number[] = [];
    const tvDD: number[] = [];
    for (const s of starts) {
      const slice: Record<string, number[]> = {};
      for (const sym of symbols) slice[sym] = alignedById[sym]!.slice(s, s + windowDays);
      const r = backtestStrategies(slice, base, { ...baseOpts, momentum: mom });
      if (Number.isFinite(r.momentum.metrics.sortino)) momS.push(r.momentum.metrics.sortino);
      momDD.push(r.momentum.metrics.maxDrawdownPct);
      if (Number.isFinite(r.trendvol.metrics.sortino)) tvS.push(r.trendvol.metrics.sortino);
      tvDD.push(r.trendvol.metrics.maxDrawdownPct);
    }
    console.log(`  ${name.padEnd(32)}${fmt(mean(momS))}  ${fmt(worst(momDD), 1)}    ${fmt(mean(tvS))} ${fmt(worst(tvDD), 1)}`);
  }
  console.log(
    '\n  Decision rule (vault 43 §3): adopt only if trendvol rolling mean Sortino > incumbent by >0.05, worst DD no worse (±1pp), walk-forward stays adds_value/matches, and full-window DSR not lower.',
  );
}

const ONLY_ROTATION = process.argv.includes('--only-rotation');
const WITH_ROTATION = ONLY_ROTATION || process.argv.includes('--rotation');
const ONLY_SWEEP2 = process.argv.includes('--only-sweep2');

async function run(): Promise<void> {
  if (process.argv.includes('--only-ensemble')) {
    await ensembleStudy();
    return;
  }
  if (process.argv.includes('--only-profitprotect')) {
    await profitProtectStudy();
    return;
  }
  if (process.argv.includes('--only-volume')) {
    await volumeStudy();
    return;
  }
  if (process.argv.includes('--only-montecarlo')) {
    await monteCarloStudy();
    return;
  }
  if (process.argv.includes('--only-holdout')) {
    await holdoutStudy();
    return;
  }
  if (ONLY_SWEEP2) {
    await sweep2Study();
    return;
  }
  if (!ONLY_ROTATION) await main();
  if (WITH_ROTATION) await rotationStudy();
  if (process.argv.includes('--sweep2')) await sweep2Study();
  if (process.argv.includes('--holdout')) await holdoutStudy();
}

void run();
