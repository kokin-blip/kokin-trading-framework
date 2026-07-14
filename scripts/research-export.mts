#!/usr/bin/env tsx

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import {
  PYTHON_RESEARCH_SCHEMA_VERSION,
  sanitizeResearchDataset,
  type PythonResearchClose,
  type PythonResearchDataset,
  type PythonResearchOhlc,
  type PythonResearchStrategyMetrics,
  type PythonResearchTrackMetric,
} from '../src/core/research/python-toolchain';
import { backtestStrategies, type TrackResult } from '../src/core/execution/strategy-backtest';
import { DEFAULT_VENUE_COST_PROFILE, tradeCostConfigFromVenue, resolveVenueCostProfile } from '../src/core/execution';
import { DEFAULT_LONG_TERM_PARAMS, evaluateLongTerm } from '../src/core/market/longterm';

const DEFAULT_DB = 'data/kokincrypto-lab.db';
const DEFAULT_OUT = 'research/output/latest-input.json';
const WARMUP = DEFAULT_LONG_TERM_PARAMS.trendPeriod;
const REBALANCE_EVERY_DAYS = 7;
const ACCOUNT_SIZES_USD = [100, 250, 500, 1_000];
const MAJOR_FALLBACK = ['BTC', 'ETH', 'SOL', 'LINK', 'LTC'];

interface SettingRow {
  key: string;
  value: string;
}

interface CloseRow {
  asset_id: string;
  time_s: number;
  close: number;
}

function arg(name: string, fallback: string): string {
  const idx = process.argv.indexOf(name);
  const value = idx >= 0 ? process.argv[idx + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function readJson<T>(settings: Map<string, string>, key: string, fallback: T): T {
  const raw = settings.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function groupedCloses(rows: CloseRow[]): Record<string, PythonResearchClose[]> {
  const out: Record<string, PythonResearchClose[]> = {};
  for (const row of rows) {
    if (!Number.isFinite(row.close) || row.close <= 0) continue;
    const assetId = row.asset_id.toUpperCase();
    out[assetId] ??= [];
    out[assetId]!.push({ timeS: row.time_s, close: row.close });
  }
  for (const rowsForAsset of Object.values(out)) rowsForAsset.sort((a, b) => a.timeS - b.timeS);
  return out;
}

function syntheticDailyOhlc(dailyCloses: Record<string, PythonResearchClose[]>): Record<string, PythonResearchOhlc[]> {
  return Object.fromEntries(
    Object.entries(dailyCloses).map(([assetId, rows]) => [
      assetId,
      rows.map((r, idx) => {
        const previous = rows[idx - 1]?.close ?? r.close;
        const open = previous > 0 ? previous : r.close;
        return {
          timeS: r.timeS,
          open,
          high: Math.max(open, r.close),
          low: Math.min(open, r.close),
          close: r.close,
          volume: null,
        };
      }),
    ]),
  );
}

function normalizeMix(rows: { assetId: string; weight: number }[]): { assetId: string; weight: number }[] {
  const positive = rows.filter((r) => r.assetId && Number.isFinite(r.weight) && r.weight > 0);
  const sum = positive.reduce((acc, r) => acc + r.weight, 0);
  return sum > 0 ? positive.map((r) => ({ assetId: r.assetId.toUpperCase(), weight: r.weight / sum })) : [];
}

function deriveBaseMix(
  db: Database.Database | null,
  dailyCloses: Record<string, PythonResearchClose[]>,
): { assetId: string; weight: number }[] {
  if (db) {
    const targets = db
      .prepare('SELECT asset_id, weight FROM allocation_targets WHERE weight > 0 ORDER BY weight DESC')
      .all() as { asset_id: string; weight: number }[];
    const saved = normalizeMix(
      targets
        .map((r) => ({ assetId: r.asset_id, weight: r.weight }))
        .filter((r) => (dailyCloses[r.assetId.toUpperCase()]?.length ?? 0) >= WARMUP + 10),
    );
    if (saved.length > 0) return saved;
  }

  const fallbackMajors = MAJOR_FALLBACK.filter((id) => (dailyCloses[id]?.length ?? 0) >= WARMUP + 10);
  if (fallbackMajors.length > 0) {
    return fallbackMajors.map((assetId) => ({ assetId, weight: 1 / fallbackMajors.length }));
  }

  const byDepth = Object.entries(dailyCloses)
    .filter(([, rows]) => rows.length >= WARMUP + 10)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 5)
    .map(([assetId]) => assetId);
  return byDepth.map((assetId) => ({ assetId, weight: 1 / byDepth.length }));
}

function trackMetric(track: TrackResult): PythonResearchTrackMetric {
  return {
    metrics: track.metrics,
    turnoverUsd: track.costs.turnoverUsd,
    costUsd: track.costs.totalCostUsd,
    events: track.costs.events,
    equity: track.equity,
  };
}

function strategyMetrics(
  dailyCloses: Record<string, PythonResearchClose[]>,
  baseMix: { assetId: string; weight: number }[],
  costProfile: typeof DEFAULT_VENUE_COST_PROFILE,
): PythonResearchStrategyMetrics | null {
  const closesById = Object.fromEntries(
    baseMix.map((t) => [t.assetId, (dailyCloses[t.assetId] ?? []).map((r) => r.close)]),
  );
  if (baseMix.length === 0 || Object.values(closesById).some((rows) => rows.length < WARMUP + 10)) return null;

  const bt = backtestStrategies(closesById, baseMix, {
    warmup: WARMUP,
    rebalanceEveryDays: REBALANCE_EVERY_DAYS,
    tradeCosts: tradeCostConfigFromVenue(costProfile),
    evalSignal: (closes) => {
      const read = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS);
      return { action: read.action, rsi: read.rsi, regime: read.regime };
    },
  });

  return {
    days: bt.days,
    assets: bt.assets,
    rebalanceEveryDays: bt.rebalanceEveryDays,
    tracks: {
      hold: trackMetric(bt.hold),
      passive: trackMetric(bt.passive),
      signal: trackMetric(bt.signal),
      momentum: trackMetric(bt.momentum),
      voltarget: trackMetric(bt.voltarget),
      trendvol: trackMetric(bt.trendvol),
    },
    significance: bt.significance,
    walkForward: bt.walkForward,
  };
}

function emptyDataset(dbPath: string): PythonResearchDataset {
  return {
    schemaVersion: PYTHON_RESEARCH_SCHEMA_VERSION,
    exportedAt: Date.now(),
    source: {
      buildChannel: 'lab',
      dbPath,
      dataSource: 'local_lab_db',
      secretsIncluded: false,
    },
    assets: [],
    dailyCloses: {},
    timeframes: { available: ['1d'], preferred: ['15m', '1h', '4h', '1d'], strategyTimeframe: '1d', tags: [] },
    ohlcByTimeframe: { '1d': {} },
    baseMix: [],
    costProfile: DEFAULT_VENUE_COST_PROFILE,
    simulationSettings: { warmup: WARMUP, rebalanceEveryDays: REBALANCE_EVERY_DAYS, accountSizesUsd: ACCOUNT_SIZES_USD },
    strategyMetrics: null,
    researchInbox: null,
    workerState: { proposals: [], runs: [] },
  };
}

function exportDataset(dbPath: string): PythonResearchDataset {
  if (!existsSync(dbPath)) return emptyDataset(dbPath);
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const settingsRows = db.prepare('SELECT key, value FROM app_settings').all() as SettingRow[];
    const settings = new Map(settingsRows.map((r) => [r.key, r.value]));
    const closeRows = db.prepare('SELECT asset_id, time_s, close FROM daily_closes ORDER BY asset_id, time_s').all() as CloseRow[];
    const dailyCloses = groupedCloses(closeRows);
    const baseMix = deriveBaseMix(db, dailyCloses);
    const userSettings = readJson<{ venueCostProfile?: Partial<typeof DEFAULT_VENUE_COST_PROFILE> }>(settings, 'user_settings', {});
    const costProfile = resolveVenueCostProfile(userSettings.venueCostProfile ?? DEFAULT_VENUE_COST_PROFILE);
    const researchInbox = readJson(settings, 'lab_research_inbox_state', null);
    const workerState = readJson(settings, 'kokibot_worker_state', { proposals: [], runs: [] });
    const assets = Object.entries(dailyCloses).map(([assetId, rows]) => ({
      assetId,
      points: rows.length,
      firstTimeS: rows[0]?.timeS ?? null,
      lastTimeS: rows.at(-1)?.timeS ?? null,
    }));

    return sanitizeResearchDataset({
      schemaVersion: PYTHON_RESEARCH_SCHEMA_VERSION,
      exportedAt: Date.now(),
      source: {
        buildChannel: 'lab',
        dbPath,
        dataSource: 'local_lab_db',
        secretsIncluded: false,
      },
      assets,
      dailyCloses,
      timeframes: { available: ['1d'], preferred: ['15m', '1h', '4h', '1d'], strategyTimeframe: '1d', tags: [] },
      ohlcByTimeframe: { '1d': syntheticDailyOhlc(dailyCloses) },
      baseMix,
      costProfile,
      simulationSettings: { warmup: WARMUP, rebalanceEveryDays: REBALANCE_EVERY_DAYS, accountSizesUsd: ACCOUNT_SIZES_USD },
      strategyMetrics: strategyMetrics(dailyCloses, baseMix, costProfile),
      researchInbox,
      workerState,
    });
  } finally {
    db.close();
  }
}

const dbPath = resolve(arg('--db', DEFAULT_DB));
const outPath = resolve(arg('--out', DEFAULT_OUT));
const dataset = exportDataset(dbPath);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');
console.log(`Exported Python research dataset: ${outPath}`);
console.log(`Assets=${dataset.assets.length}, baseMix=${dataset.baseMix.map((t) => `${t.assetId}:${t.weight.toFixed(2)}`).join(', ') || 'none'}, strategyMetrics=${dataset.strategyMetrics ? 'yes' : 'no'}`);
