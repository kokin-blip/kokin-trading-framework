import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import Decimal from 'decimal.js';
import { migrations as defaultMigrations, type Migration } from './migrations';
import type { AllocationPolicy, AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types';
import type { PortfolioSnapshot } from '../portfolio/performance';
import { dayKey } from '../portfolio/performance';
import type {
  CoinGeckoUsage,
  GlobalMarketPoint,
  HistoricalMarketPoint,
} from '../market/coingecko-research';
import {
  canTransitionPaperOrderV3,
  type PaperFillV3,
  type PaperLedgerEntryV3,
  type PaperOrderEventV3,
  type PaperOrderV3,
  type ProductRuleSnapshot,
} from '../execution/paper-orders';

export type { Migration } from './migrations';
export { migrations } from './migrations';

/** A live database handle. */
export type Db = Database.Database;

/** Options for {@link openDatabase}. */
export interface OpenDatabaseOptions {
  /** Override the migration set (mainly for tests). */
  migrations?: Migration[];
  /** Open without running migrations. */
  skipMigrations?: boolean;
}

/**
 * Open (creating if needed) the SQLite database at `path`, ensuring its parent
 * directory exists, then run any pending migrations. Pass `':memory:'` for an
 * ephemeral in-process DB in tests.
 */
export function openDatabase(path: string, options: OpenDatabaseOptions = {}): Db {
  const existedBefore = path !== ':memory:' && existsSync(path);
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  if (options.skipMigrations !== true) {
    const pending = options.migrations ?? defaultMigrations;
    const current = Number(db.pragma('user_version', { simple: true }));
    const target = Math.max(current, ...pending.map((migration) => migration.version));
    if (existedBefore && current > 0 && target > current) {
      const backupPath = `${path}.pre-migration-v${current}-${Date.now()}.bak`;
      try {
        db.prepare('VACUUM INTO ?').run(backupPath);
      } catch (error) {
        db.close();
        throw new Error(
          `Database migration backup failed; the original database was not changed. ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    }
    runMigrations(db, pending);
  }
  return db;
}

/**
 * Apply every migration whose version is greater than the DB's current
 * `user_version`, in ascending order, then advance `user_version` to match.
 * Safe to call repeatedly — already-applied migrations are skipped — and runs
 * inside a transaction so a failure leaves the version untouched. Returns the
 * resulting schema version.
 */
export function runMigrations(db: Db, list: Migration[] = defaultMigrations): number {
  const ordered = [...list].sort((a, b) => a.version - b.version);
  const startVersion = Number(db.pragma('user_version', { simple: true }));

  const apply = db.transaction((): number => {
    let version = startVersion;
    for (const migration of ordered) {
      if (migration.version > version) {
        migration.up(db);
        version = migration.version;
      }
    }
    db.pragma(`user_version = ${version}`);
    return version;
  });

  return apply();
}

// ---------------------------------------------------------------------------
// App settings — small key-value store for persisted runtime toggles
// ---------------------------------------------------------------------------

/** Read a persisted setting, or `null` if unset. */
export function getSetting(key: string, db: Db): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

/** Persist a setting (upsert). */
export function setSetting(key: string, value: string, db: Db): void {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

// ---------------------------------------------------------------------------
// kokincrypto lot ledger — tax_lots / disposals / allocation_targets (migration 9)
//
// (The old aggregate "holdings" book — migration 8's table + its CRUD — was
// retired when the app moved to the lot-accurate ledger below. Migration 8 stays
// as append-only history; the table is simply no longer read or written.)
// ---------------------------------------------------------------------------

/** The denormalized AssetRef columns shared by the lot + disposal tables. */
interface AssetCols {
  asset_id: string;
  asset_symbol: string;
  asset_name: string;
  coinbase_product_id: string | null;
  coingecko_id: string | null;
}

const assetCols = (a: AssetRef): AssetCols => ({
  asset_id: a.id,
  asset_symbol: a.symbol,
  asset_name: a.name,
  coinbase_product_id: a.coinbaseProductId,
  coingecko_id: a.coingeckoId,
});

const assetFromRow = (r: AssetCols): AssetRef => ({
  id: r.asset_id,
  symbol: r.asset_symbol,
  name: r.asset_name,
  coinbaseProductId: r.coinbase_product_id,
  coingeckoId: r.coingecko_id,
});

interface TaxLotRow extends AssetCols {
  id: string;
  quantity: number;
  remaining: number;
  cost_usd: number;
  acquired_at: number;
  source: string;
  external_id: string | null;
}

const toTaxLot = (r: TaxLotRow): TaxLot => ({
  id: r.id,
  asset: assetFromRow(r),
  quantity: r.quantity,
  remaining: r.remaining,
  costUsd: r.cost_usd,
  acquiredAt: r.acquired_at,
  source: r.source as TaxLot['source'],
  externalId: r.external_id,
});

/**
 * Insert or update a {@link TaxLot}, keyed on `id`. On conflict only `remaining`
 * is updated (a lot's acquisition facts are immutable; what changes is how much
 * is still open after disposals). Idempotent re-sync upserts by the same id.
 */
export function upsertTaxLot(lot: TaxLot, db: Db): void {
  db.prepare(
    `INSERT INTO tax_lots
       (id, asset_id, asset_symbol, asset_name, coinbase_product_id, coingecko_id,
        quantity, remaining, cost_usd, acquired_at, source, external_id)
     VALUES
       (@id, @asset_id, @asset_symbol, @asset_name, @coinbase_product_id, @coingecko_id,
        @quantity, @remaining, @cost_usd, @acquired_at, @source, @external_id)
     ON CONFLICT(id) DO UPDATE SET remaining = excluded.remaining`,
  ).run({
    id: lot.id,
    ...assetCols(lot.asset),
    quantity: lot.quantity,
    remaining: lot.remaining,
    cost_usd: lot.costUsd,
    acquired_at: lot.acquiredAt,
    source: lot.source,
    external_id: lot.externalId,
  });
}

/** Upsert many lots in one transaction (e.g. persisting a disposal's aftermath). */
export function saveTaxLots(lots: TaxLot[], db: Db): void {
  const save = db.transaction((rows: TaxLot[]) => {
    for (const l of rows) upsertTaxLot(l, db);
  });
  save(lots);
}

/** All lots (`openOnly` → only those with `remaining > 0`), oldest acquisition first. */
export function listTaxLots(db: Db, openOnly = false): TaxLot[] {
  const where = openOnly ? 'WHERE remaining > 0' : '';
  const rows = db
    .prepare(`SELECT * FROM tax_lots ${where} ORDER BY acquired_at ASC`)
    .all() as TaxLotRow[];
  return rows.map(toTaxLot);
}

/** Update just the open `remaining` of a lot. */
export function updateLotRemaining(id: string, remaining: number, db: Db): void {
  db.prepare('UPDATE tax_lots SET remaining = ? WHERE id = ?').run(remaining, id);
}

/** Delete a lot by id (e.g. a fully-consumed lot the caller chooses to prune). */
export function deleteTaxLot(id: string, db: Db): void {
  db.prepare('DELETE FROM tax_lots WHERE id = ?').run(id);
}

/** Delete all lots from one acquisition source (e.g. replacing synced 'coinbase' lots). */
export function deleteLotsBySource(source: TaxLot['source'], db: Db): void {
  db.prepare('DELETE FROM tax_lots WHERE source = ?').run(source);
}

interface DisposalRow extends AssetCols {
  id: string;
  quantity: number;
  proceeds_usd: number;
  cost_basis_usd: number;
  realized_pnl_usd: number;
  long_term: number;
  disposed_at: number;
  method: string;
  source: string;
}

const toDisposal = (r: DisposalRow): Disposal => ({
  id: r.id,
  asset: assetFromRow(r),
  quantity: r.quantity,
  proceedsUsd: r.proceeds_usd,
  costBasisUsd: r.cost_basis_usd,
  realizedPnlUsd: r.realized_pnl_usd,
  longTerm: r.long_term === 1,
  disposedAt: r.disposed_at,
  method: r.method as CostBasisMethod,
  source: r.source as Disposal['source'],
});

/** Record a realized {@link Disposal}. Idempotent on its id (INSERT OR IGNORE). */
export function insertDisposal(d: Disposal, db: Db): void {
  db.prepare(
    `INSERT OR IGNORE INTO disposals
       (id, asset_id, asset_symbol, asset_name, coinbase_product_id, coingecko_id,
        quantity, proceeds_usd, cost_basis_usd, realized_pnl_usd, long_term, disposed_at, method, source)
     VALUES
       (@id, @asset_id, @asset_symbol, @asset_name, @coinbase_product_id, @coingecko_id,
        @quantity, @proceeds_usd, @cost_basis_usd, @realized_pnl_usd, @long_term, @disposed_at, @method, @source)`,
  ).run({
    id: d.id,
    ...assetCols(d.asset),
    quantity: d.quantity,
    proceeds_usd: d.proceedsUsd,
    cost_basis_usd: d.costBasisUsd,
    realized_pnl_usd: d.realizedPnlUsd,
    long_term: d.longTerm ? 1 : 0,
    disposed_at: d.disposedAt,
    method: d.method,
    source: d.source,
  });
}

/** Delete all disposals from one source (e.g. replacing synced 'coinbase' disposals). */
export function deleteDisposalsBySource(source: Disposal['source'], db: Db): void {
  db.prepare('DELETE FROM disposals WHERE source = ?').run(source);
}

/** Delete a single disposal by id (e.g. undoing a mistakenly-recorded manual sale). */
export function deleteDisposal(id: string, db: Db): void {
  db.prepare('DELETE FROM disposals WHERE id = ?').run(id);
}

/** Insert many disposals in one transaction. */
export function insertDisposals(disposals: Disposal[], db: Db): void {
  const save = db.transaction((rows: Disposal[]) => {
    for (const d of rows) insertDisposal(d, db);
  });
  save(disposals);
}

/** Disposals, newest-first; pass `assetId` to scope to one asset. */
export function listDisposals(db: Db, assetId?: string): Disposal[] {
  const rows = (
    assetId === undefined
      ? db.prepare('SELECT * FROM disposals ORDER BY disposed_at DESC').all()
      : db.prepare('SELECT * FROM disposals WHERE asset_id = ? ORDER BY disposed_at DESC').all(assetId)
  ) as DisposalRow[];
  return rows.map(toDisposal);
}

// ---------------------------------------------------------------------------
// Portfolio snapshots — forward-only daily value history (migration 11)
// ---------------------------------------------------------------------------

interface SnapshotRow {
  at: number;
  value_usd: number;
  cost_usd: number;
  realized_pnl_usd: number;
}

const toSnapshot = (r: SnapshotRow): PortfolioSnapshot => ({
  at: r.at,
  valueUsd: r.value_usd,
  costUsd: r.cost_usd,
  realizedPnlUsd: r.realized_pnl_usd,
});

/**
 * Record one daily {@link PortfolioSnapshot}. The timestamp is normalized to its
 * day-start, so multiple recordings within a day upsert (last write that day
 * wins) rather than appending — one row per day.
 */
export function upsertPortfolioSnapshot(snapshot: PortfolioSnapshot, db: Db): void {
  db.prepare(
    `INSERT INTO portfolio_snapshots (at, value_usd, cost_usd, realized_pnl_usd)
     VALUES (@at, @value_usd, @cost_usd, @realized_pnl_usd)
     ON CONFLICT(at) DO UPDATE SET
       value_usd = excluded.value_usd,
       cost_usd = excluded.cost_usd,
       realized_pnl_usd = excluded.realized_pnl_usd`,
  ).run({
    at: dayKey(snapshot.at),
    value_usd: snapshot.valueUsd,
    cost_usd: snapshot.costUsd,
    realized_pnl_usd: snapshot.realizedPnlUsd,
  });
}

/** All snapshots, oldest-first; pass `sinceMs` to scope to recent history. */
export function listPortfolioSnapshots(db: Db, sinceMs?: number): PortfolioSnapshot[] {
  const rows = (
    sinceMs === undefined
      ? db.prepare('SELECT * FROM portfolio_snapshots ORDER BY at ASC').all()
      : db.prepare('SELECT * FROM portfolio_snapshots WHERE at >= ? ORDER BY at ASC').all(sinceMs)
  ) as SnapshotRow[];
  return rows.map(toSnapshot);
}

/**
 * Upsert a batch of daily closes for one asset (idempotent — re-fetching an
 * overlapping window is harmless). `timeS` is the candle's UTC-midnight open
 * time in seconds, matching the Coinbase deep-history fetcher.
 */
export function upsertDailyCloses(
  assetId: string,
  rows: { timeS: number; close: number }[],
  db: Db,
): void {
  const stmt = db.prepare(
    `INSERT INTO daily_closes (asset_id, time_s, close) VALUES (?, ?, ?)
     ON CONFLICT(asset_id, time_s) DO UPDATE SET close = excluded.close`,
  );
  const insertAll = db.transaction((batch: { timeS: number; close: number }[]) => {
    for (const r of batch) stmt.run(assetId, r.timeS, r.close);
  });
  insertAll(rows);
}

/** All cached daily closes for an asset, oldest-first. */
export function listDailyCloses(assetId: string, db: Db): { timeS: number; close: number }[] {
  const rows = db
    .prepare('SELECT time_s, close FROM daily_closes WHERE asset_id = ? ORDER BY time_s ASC')
    .all(assetId) as { time_s: number; close: number }[];
  return rows.map((r) => ({ timeS: r.time_s, close: r.close }));
}

/** Newest cached close time (seconds) for an asset, or null when none cached. */
export function latestDailyCloseTime(assetId: string, db: Db): number | null {
  const row = db
    .prepare('SELECT MAX(time_s) AS t FROM daily_closes WHERE asset_id = ?')
    .get(assetId) as { t: number | null };
  return row?.t ?? null;
}

export interface StoredMarketBarV2 {
  source: 'coinbase' | 'coingecko' | 'fixture';
  assetId: string;
  providerAssetId: string;
  interval: '1d';
  startTimeMs: number;
  endTimeMs: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
  isComplete: boolean;
  quality: 'reported_ohlc' | 'close_only_legacy' | 'synthetic_ohlc';
  retrievedAtMs: number;
}

/** Persist source-aware OHLCV without converting decimal text through SQLite REAL. */
export function upsertMarketBarsV2(rows: StoredMarketBarV2[], db: Db): void {
  const stmt = db.prepare(
    `INSERT INTO market_bars_v2 (
       source, asset_id, provider_asset_id, interval, start_time_ms, end_time_ms,
       open_text, high_text, low_text, close_text, volume_text, is_complete,
       quality, retrieved_at_ms
     ) VALUES (
       @source, @asset_id, @provider_asset_id, @interval, @start_time_ms, @end_time_ms,
       @open_text, @high_text, @low_text, @close_text, @volume_text, @is_complete,
       @quality, @retrieved_at_ms
     )
     ON CONFLICT(source, asset_id, interval, start_time_ms) DO UPDATE SET
       provider_asset_id = excluded.provider_asset_id,
       end_time_ms = excluded.end_time_ms,
       open_text = excluded.open_text,
       high_text = excluded.high_text,
       low_text = excluded.low_text,
       close_text = excluded.close_text,
       volume_text = excluded.volume_text,
       is_complete = excluded.is_complete,
       quality = excluded.quality,
       retrieved_at_ms = excluded.retrieved_at_ms`,
  );
  const save = db.transaction((batch: StoredMarketBarV2[]) => {
    for (const row of batch) {
      stmt.run({
        source: row.source,
        asset_id: row.assetId,
        provider_asset_id: row.providerAssetId,
        interval: row.interval,
        start_time_ms: row.startTimeMs,
        end_time_ms: row.endTimeMs,
        open_text: row.open,
        high_text: row.high,
        low_text: row.low,
        close_text: row.close,
        volume_text: row.volume,
        is_complete: row.isComplete ? 1 : 0,
        quality: row.quality,
        retrieved_at_ms: row.retrievedAtMs,
      });
    }
  });
  save(rows);
}

/** Source-aware OHLCV, oldest first. */
export function listMarketBarsV2(
  assetId: string,
  db: Db,
  source = 'coinbase',
): StoredMarketBarV2[] {
  const rows = db
    .prepare(
      `SELECT * FROM market_bars_v2
       WHERE asset_id = ? AND source = ? AND interval = '1d'
       ORDER BY start_time_ms ASC`,
    )
    .all(assetId, source) as Array<{
    source: StoredMarketBarV2['source'];
    asset_id: string;
    provider_asset_id: string;
    interval: '1d';
    start_time_ms: number;
    end_time_ms: number;
    open_text: string;
    high_text: string;
    low_text: string;
    close_text: string;
    volume_text: string | null;
    is_complete: number;
    quality: StoredMarketBarV2['quality'];
    retrieved_at_ms: number;
  }>;
  return rows.map((row) => ({
    source: row.source,
    assetId: row.asset_id,
    providerAssetId: row.provider_asset_id,
    interval: row.interval,
    startTimeMs: row.start_time_ms,
    endTimeMs: row.end_time_ms,
    open: row.open_text,
    high: row.high_text,
    low: row.low_text,
    close: row.close_text,
    volume: row.volume_text,
    isComplete: row.is_complete === 1,
    quality: row.quality,
    retrievedAtMs: row.retrieved_at_ms,
  }));
}

export function upsertCanonicalAssetMapping(
  asset: {
    id: string;
    symbol: string;
    name: string;
    coinbaseCurrencyId?: string | null;
    coinbaseProductId?: string | null;
    coingeckoId?: string | null;
    platform?: string | null;
    network?: string | null;
    contractAddress?: string | null;
    decimals?: number | null;
  },
  provider: string,
  providerAssetId: string,
  status: 'verified' | 'ambiguous' | 'retired',
  now: number,
  db: Db,
  evidence: Record<string, string | number | boolean | null> = {},
): void {
  const stored = {
    ...asset,
    coinbaseCurrencyId: asset.coinbaseCurrencyId ?? null,
    coinbaseProductId: asset.coinbaseProductId ?? null,
    coingeckoId: asset.coingeckoId ?? null,
    platform: asset.platform ?? null,
    network: asset.network ?? null,
    contractAddress: asset.contractAddress ?? null,
    decimals: asset.decimals ?? null,
    mappingStatus: status === 'verified' ? 'verified' : status,
    evidenceJson: JSON.stringify(evidence),
    now,
  };
  db.prepare(
    `INSERT INTO canonical_assets
     (id, symbol, name, created_at, updated_at, coinbase_currency_id,
      coinbase_product_id, coingecko_id, platform, network, contract_address,
      decimals, mapping_status, verification_evidence_json)
     VALUES
     (@id, @symbol, @name, @now, @now, @coinbaseCurrencyId,
      @coinbaseProductId, @coingeckoId, @platform, @network, @contractAddress,
      @decimals, @mappingStatus, @evidenceJson)
     ON CONFLICT(id) DO UPDATE SET
       symbol = excluded.symbol,
       name = excluded.name,
       coinbase_currency_id = COALESCE(excluded.coinbase_currency_id, coinbase_currency_id),
       coinbase_product_id = COALESCE(excluded.coinbase_product_id, coinbase_product_id),
       coingecko_id = COALESCE(excluded.coingecko_id, coingecko_id),
       platform = COALESCE(excluded.platform, platform),
       network = COALESCE(excluded.network, network),
       contract_address = COALESCE(excluded.contract_address, contract_address),
       decimals = COALESCE(excluded.decimals, decimals),
       mapping_status = excluded.mapping_status,
       verification_evidence_json = excluded.verification_evidence_json,
       updated_at = excluded.updated_at`,
  ).run(stored);
  db.prepare(
    `INSERT INTO asset_provider_mappings
     (provider, provider_asset_id, canonical_asset_id, status, updated_at,
      platform, network, contract_address, evidence_json, verified_at)
     VALUES (@provider, @providerAssetId, @canonicalAssetId, @status, @now,
      @platform, @network, @contractAddress, @evidenceJson, @verifiedAt)
     ON CONFLICT(provider, provider_asset_id) DO UPDATE SET
       canonical_asset_id = excluded.canonical_asset_id,
       status = excluded.status,
       platform = COALESCE(excluded.platform, platform),
       network = COALESCE(excluded.network, network),
       contract_address = COALESCE(excluded.contract_address, contract_address),
       evidence_json = excluded.evidence_json,
       verified_at = excluded.verified_at,
       updated_at = excluded.updated_at`,
  ).run({
    provider,
    providerAssetId,
    canonicalAssetId: asset.id,
    status,
    now,
    platform: stored.platform,
    network: stored.network,
    contractAddress: stored.contractAddress,
    evidenceJson: stored.evidenceJson,
    verifiedAt: status === 'verified' ? now : null,
  });
  const eventInput = JSON.stringify({
    canonicalAssetId: asset.id,
    provider,
    providerAssetId,
    status,
    evidence,
    now,
  });
  db.prepare(
    `INSERT OR IGNORE INTO asset_mapping_events
     (id, canonical_asset_id, provider, provider_asset_id, action, status,
      evidence_json, at)
     VALUES (?, ?, ?, ?, 'upsert', ?, ?, ?)`,
  ).run(
    createHash('sha256').update(eventInput).digest('hex'),
    asset.id,
    provider,
    providerAssetId,
    status,
    stored.evidenceJson,
    now,
  );
}

export interface StoredCoinbaseImportDiscrepancy {
  id: string;
  jobId: string;
  currency: string;
  kind: 'unexplained_balance' | 'unseen_outflow';
  quantity: string;
  resolution: string | null;
  resolvedAt: number | null;
}

export interface StoredCoinbaseImportJob {
  id: string;
  profileId: string;
  status: 'staging' | 'needs_resolution' | 'promoted' | 'failed' | 'cancelled';
  costBasisMethod: CostBasisMethod;
  startedAt: number;
  completedAt: number | null;
  discrepancyCount: number;
  error: string | null;
  accountPageCount?: number;
  accountRowCount?: number;
  fillPageCount?: number;
  fillRowCount?: number;
  completionState?: 'unknown' | 'complete' | 'failed';
  datasetHash?: string | null;
  failureReason?: string | null;
}

export function stageCoinbaseImport(
  job: StoredCoinbaseImportJob,
  lots: TaxLot[],
  disposals: Disposal[],
  discrepancies: StoredCoinbaseImportDiscrepancy[],
  db: Db,
): void {
  const storedJob = {
    ...job,
    accountPageCount: job.accountPageCount ?? 0,
    accountRowCount: job.accountRowCount ?? 0,
    fillPageCount: job.fillPageCount ?? 0,
    fillRowCount: job.fillRowCount ?? 0,
    completionState: job.completionState ?? 'unknown',
    datasetHash: job.datasetHash ?? null,
    failureReason: job.failureReason ?? null,
  };
  const save = db.transaction(() => {
    db.prepare(
      `INSERT INTO coinbase_import_jobs
       (id, profile_id, status, cost_basis_method, started_at, completed_at,
        discrepancy_count, error, account_page_count, account_row_count,
        fill_page_count, fill_row_count, completion_state, dataset_hash, failure_reason)
       VALUES (@id, @profileId, @status, @costBasisMethod, @startedAt, @completedAt,
        @discrepancyCount, @error, @accountPageCount, @accountRowCount,
        @fillPageCount, @fillRowCount, @completionState, @datasetHash, @failureReason)`,
    ).run(storedJob);
    const lotStmt = db.prepare(
      `INSERT INTO coinbase_import_stage_lots (job_id, row_id, row_json) VALUES (?, ?, ?)`,
    );
    for (const lot of lots) lotStmt.run(job.id, lot.id, JSON.stringify(lot));
    const disposalStmt = db.prepare(
      `INSERT INTO coinbase_import_stage_disposals (job_id, row_id, row_json) VALUES (?, ?, ?)`,
    );
    for (const disposal of disposals) disposalStmt.run(job.id, disposal.id, JSON.stringify(disposal));
    const discrepancyStmt = db.prepare(
      `INSERT INTO coinbase_import_discrepancies
       (id, job_id, currency, kind, quantity_text, resolution, resolved_at)
       VALUES (@id, @jobId, @currency, @kind, @quantity, @resolution, @resolvedAt)`,
    );
    for (const discrepancy of discrepancies) discrepancyStmt.run(discrepancy);
  });
  save();
}

export function listCoinbaseImportDiscrepancies(
  profileId: string,
  db: Db,
): StoredCoinbaseImportDiscrepancy[] {
  const rows = db
    .prepare(
      `SELECT d.* FROM coinbase_import_discrepancies d
       JOIN coinbase_import_jobs j ON j.id = d.job_id
       WHERE j.profile_id = ? AND j.status = 'needs_resolution'
       ORDER BY j.started_at DESC, d.currency`,
    )
    .all(profileId) as Array<{
    id: string;
    job_id: string;
    currency: string;
    kind: StoredCoinbaseImportDiscrepancy['kind'];
    quantity_text: string;
    resolution: string | null;
    resolved_at: number | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    currency: row.currency,
    kind: row.kind,
    quantity: row.quantity_text,
    resolution: row.resolution,
    resolvedAt: row.resolved_at,
  }));
}

export function loadStagedCoinbaseImport(
  jobId: string,
  db: Db,
): { job: StoredCoinbaseImportJob; lots: TaxLot[]; disposals: Disposal[] } | null {
  const row = db.prepare('SELECT * FROM coinbase_import_jobs WHERE id = ?').get(jobId) as
    | {
        id: string;
        profile_id: string;
        status: StoredCoinbaseImportJob['status'];
        cost_basis_method: CostBasisMethod;
        started_at: number;
        completed_at: number | null;
        discrepancy_count: number;
        error: string | null;
        account_page_count: number;
        account_row_count: number;
        fill_page_count: number;
        fill_row_count: number;
        completion_state: StoredCoinbaseImportJob['completionState'];
        dataset_hash: string | null;
        failure_reason: string | null;
      }
    | undefined;
  if (!row) return null;
  const parseRows = <T>(table: string): T[] =>
    (
      db.prepare(`SELECT row_json FROM ${table} WHERE job_id = ? ORDER BY row_id`).all(jobId) as {
        row_json: string;
      }[]
    ).map((item) => JSON.parse(item.row_json) as T);
  return {
    job: {
      id: row.id,
      profileId: row.profile_id,
      status: row.status,
      costBasisMethod: row.cost_basis_method,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      discrepancyCount: row.discrepancy_count,
      error: row.error,
      accountPageCount: row.account_page_count,
      accountRowCount: row.account_row_count,
      fillPageCount: row.fill_page_count,
      fillRowCount: row.fill_row_count,
      completionState: row.completion_state ?? 'unknown',
      datasetHash: row.dataset_hash,
      failureReason: row.failure_reason,
    },
    lots: parseRows<TaxLot>('coinbase_import_stage_lots'),
    disposals: parseRows<Disposal>('coinbase_import_stage_disposals'),
  };
}

export function finalizeCoinbaseImportJob(
  jobId: string,
  status: 'promoted' | 'failed' | 'cancelled',
  completedAt: number,
  error: string | null,
  db: Db,
): void {
  db.prepare(
    `UPDATE coinbase_import_jobs SET status = ?, completed_at = ?, error = ? WHERE id = ?`,
  ).run(status, completedAt, error, jobId);
}

export function resolveCoinbaseImportDiscrepancies(
  jobId: string,
  resolution: string,
  resolvedAt: number,
  db: Db,
): void {
  db.prepare(
    `UPDATE coinbase_import_discrepancies
     SET resolution = ?, resolved_at = ?
     WHERE job_id = ? AND resolution IS NULL`,
  ).run(resolution, resolvedAt, jobId);
}

// ---------------------------------------------------------------------------
// Source-aware CoinGecko research history
// ---------------------------------------------------------------------------

export function upsertMarketHistory(points: HistoricalMarketPoint[], db: Db): void {
  const stmt = db.prepare(
    `INSERT INTO market_history_daily
       (source, asset_id, day_s, open, high, low, close, market_cap_usd, volume_24h_usd, fetched_at)
     VALUES (@source, @assetId, @dayS, @open, @high, @low, @close, @marketCapUsd, @volume24hUsd, @fetchedAt)
     ON CONFLICT(source, asset_id, day_s) DO UPDATE SET
       open = excluded.open,
       high = excluded.high,
       low = excluded.low,
       close = excluded.close,
       market_cap_usd = excluded.market_cap_usd,
       volume_24h_usd = excluded.volume_24h_usd,
       fetched_at = excluded.fetched_at`,
  );
  db.transaction((rows: HistoricalMarketPoint[]) => {
    for (const point of rows) stmt.run(point);
  })(points);
}

export function listMarketHistory(
  assetId: string,
  db: Db,
  source = 'coingecko',
): HistoricalMarketPoint[] {
  const rows = db
    .prepare(
      `SELECT asset_id, day_s, open, high, low, close, market_cap_usd, volume_24h_usd, source, fetched_at
       FROM market_history_daily WHERE source = ? AND asset_id = ? ORDER BY day_s ASC`,
    )
    .all(source, assetId) as Array<{
    asset_id: string;
    day_s: number;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number;
    market_cap_usd: number | null;
    volume_24h_usd: number | null;
    source: 'coingecko';
    fetched_at: number;
  }>;
  return rows.map((row) => ({
    assetId: row.asset_id,
    dayS: row.day_s,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    marketCapUsd: row.market_cap_usd,
    volume24hUsd: row.volume_24h_usd,
    source: row.source,
    fetchedAt: row.fetched_at,
  }));
}

export function latestMarketHistoryDay(
  assetId: string,
  db: Db,
  source = 'coingecko',
): number | null {
  const row = db
    .prepare(
      'SELECT MAX(day_s) AS day_s FROM market_history_daily WHERE source = ? AND asset_id = ?',
    )
    .get(source, assetId) as { day_s: number | null } | undefined;
  return row?.day_s ?? null;
}

export function upsertGlobalMarketHistory(points: GlobalMarketPoint[], db: Db): void {
  const stmt = db.prepare(
    `INSERT INTO global_market_history_daily
       (source, day_s, market_cap_usd, volume_24h_usd, fetched_at)
     VALUES (@source, @dayS, @marketCapUsd, @volume24hUsd, @fetchedAt)
     ON CONFLICT(source, day_s) DO UPDATE SET
       market_cap_usd = excluded.market_cap_usd,
       volume_24h_usd = excluded.volume_24h_usd,
       fetched_at = excluded.fetched_at`,
  );
  db.transaction((rows: GlobalMarketPoint[]) => {
    for (const point of rows) stmt.run(point);
  })(points);
}

export function listGlobalMarketHistory(db: Db, source = 'coingecko'): GlobalMarketPoint[] {
  const rows = db
    .prepare(
      `SELECT day_s, market_cap_usd, volume_24h_usd, source, fetched_at
       FROM global_market_history_daily WHERE source = ? ORDER BY day_s ASC`,
    )
    .all(source) as Array<{
    day_s: number;
    market_cap_usd: number;
    volume_24h_usd: number | null;
    source: 'coingecko';
    fetched_at: number;
  }>;
  return rows.map((row) => ({
    dayS: row.day_s,
    marketCapUsd: row.market_cap_usd,
    volume24hUsd: row.volume_24h_usd,
    source: row.source,
    fetchedAt: row.fetched_at,
  }));
}

export interface StoredCoinGeckoConnection extends CoinGeckoUsage {
  connected: boolean;
  checkedAt: number;
}

export function saveCoinGeckoConnection(usage: CoinGeckoUsage, checkedAt: number, db: Db): void {
  db.prepare(
    `INSERT INTO coingecko_connection
       (singleton_id, connected, plan, rate_limit_per_minute, monthly_credits,
        remaining_credits, current_monthly_calls, maximum_history_years, checked_at)
     VALUES (1, 1, @plan, @rateLimitPerMinute, @monthlyCredits, @remainingCredits,
             @currentMonthlyCalls, @maximumHistoryYears, @checkedAt)
     ON CONFLICT(singleton_id) DO UPDATE SET
       connected = 1, plan = excluded.plan,
       rate_limit_per_minute = excluded.rate_limit_per_minute,
       monthly_credits = excluded.monthly_credits,
       remaining_credits = excluded.remaining_credits,
       current_monthly_calls = excluded.current_monthly_calls,
       maximum_history_years = excluded.maximum_history_years,
       checked_at = excluded.checked_at`,
  ).run({ ...usage, checkedAt });
}

export function getCoinGeckoConnection(db: Db): StoredCoinGeckoConnection | null {
  const row = db.prepare('SELECT * FROM coingecko_connection WHERE singleton_id = 1').get() as
    | {
        connected: number;
        plan: string;
        rate_limit_per_minute: number | null;
        monthly_credits: number | null;
        remaining_credits: number | null;
        current_monthly_calls: number | null;
        maximum_history_years: number | null;
        checked_at: number;
      }
    | undefined;
  return row
    ? {
        connected: row.connected === 1,
        plan: row.plan,
        rateLimitPerMinute: row.rate_limit_per_minute,
        monthlyCredits: row.monthly_credits,
        remainingCredits: row.remaining_credits,
        currentMonthlyCalls: row.current_monthly_calls,
        maximumHistoryYears: row.maximum_history_years,
        checkedAt: row.checked_at,
      }
    : null;
}

export function clearCoinGeckoConnection(db: Db): void {
  db.prepare('DELETE FROM coingecko_connection WHERE singleton_id = 1').run();
}

export interface StoredResearchRun {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  createdAt: number;
  completedAt: number | null;
  manifestJson: string;
  resultJson: string | null;
  error: string | null;
}

export function saveResearchRun(run: StoredResearchRun, db: Db): void {
  db.prepare(
    `INSERT INTO research_runs (id, status, created_at, completed_at, manifest_json, result_json, error)
     VALUES (@id, @status, @createdAt, @completedAt, @manifestJson, @resultJson, @error)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, completed_at = excluded.completed_at,
       manifest_json = excluded.manifest_json, result_json = excluded.result_json, error = excluded.error`,
  ).run(run);
}

export function listResearchRuns(db: Db, limit = 20): StoredResearchRun[] {
  const rows = db
    .prepare('SELECT * FROM research_runs ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, Math.floor(limit)))) as Array<{
    id: string;
    status: StoredResearchRun['status'];
    created_at: number;
    completed_at: number | null;
    manifest_json: string;
    result_json: string | null;
    error: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    manifestJson: row.manifest_json,
    resultJson: row.result_json,
    error: row.error,
  }));
}

/** A process exit cannot leave an active worker; close stale run rows on next launch. */
export function finalizeInterruptedResearchRuns(now: number, db: Db): number {
  return db
    .prepare(
      `UPDATE research_runs SET status = 'failed', completed_at = ?,
       error = 'The app closed before this research run finished.' WHERE status = 'running'`,
    )
    .run(now).changes;
}

export interface StoredResearchJob {
  id: string;
  kind: 'matrix' | 'stress';
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  requestJson: string;
  snapshotJson: string | null;
  progressJson: string;
  resultJson: string | null;
  error: string | null;
  formatVersion?: number;
  snapshotHash?: string | null;
  resultHash?: string | null;
  attemptCount?: number;
  deadlineAt?: number | null;
  errorCode?: string | null;
}

interface ResearchJobRow {
  id: string;
  kind: StoredResearchJob['kind'];
  status: StoredResearchJob['status'];
  created_at: number;
  started_at: number | null;
  completed_at: number | null;
  request_json: string;
  snapshot_json: string | null;
  progress_json: string;
  result_json: string | null;
  error: string | null;
  format_version: number;
  snapshot_hash: string | null;
  result_hash: string | null;
  attempt_count: number;
  deadline_at: number | null;
  error_code: string | null;
}

function researchJobFromRow(row: ResearchJobRow): StoredResearchJob {
  const job: StoredResearchJob = {
    id: row.id,
    kind: row.kind,
    status: row.status,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    requestJson: row.request_json,
    snapshotJson: row.snapshot_json,
    progressJson: row.progress_json,
    resultJson: row.result_json,
    error: row.error,
    formatVersion: row.format_version,
    snapshotHash: row.snapshot_hash,
    resultHash: row.result_hash,
    attemptCount: row.attempt_count,
    deadlineAt: row.deadline_at,
    errorCode: row.error_code,
  };
  const snapshotMismatch =
    row.snapshot_json !== null &&
    row.snapshot_hash !== null &&
    createHash('sha256').update(row.snapshot_json).digest('hex') !== row.snapshot_hash;
  const resultMismatch =
    row.result_json !== null &&
    row.result_hash !== null &&
    createHash('sha256').update(row.result_json).digest('hex') !== row.result_hash;
  if (snapshotMismatch || resultMismatch) {
    return {
      ...job,
      status: 'failed',
      resultJson: null,
      error: `Stored research ${snapshotMismatch ? 'snapshot' : 'result'} integrity validation failed.`,
      errorCode: 'integrity_mismatch',
    };
  }
  return job;
}

export function saveResearchJob(job: StoredResearchJob, db: Db): void {
  const stored = {
    ...job,
    formatVersion: job.formatVersion ?? 2,
    snapshotHash:
      job.snapshotHash ??
      (job.snapshotJson
        ? createHash('sha256').update(job.snapshotJson).digest('hex')
        : null),
    resultHash:
      job.resultHash ??
      (job.resultJson ? createHash('sha256').update(job.resultJson).digest('hex') : null),
    attemptCount: job.attemptCount ?? 0,
    deadlineAt: job.deadlineAt ?? null,
    errorCode: job.errorCode ?? null,
  };
  db.prepare(
    `INSERT INTO research_jobs
       (id, kind, status, created_at, started_at, completed_at, request_json, snapshot_json,
        progress_json, result_json, error, format_version, snapshot_hash, result_hash,
        attempt_count, deadline_at, error_code)
     VALUES
       (@id, @kind, @status, @createdAt, @startedAt, @completedAt, @requestJson, @snapshotJson,
        @progressJson, @resultJson, @error, @formatVersion, @snapshotHash, @resultHash,
        @attemptCount, @deadlineAt, @errorCode)
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       started_at = excluded.started_at,
       completed_at = excluded.completed_at,
       snapshot_json = excluded.snapshot_json,
       progress_json = excluded.progress_json,
       result_json = excluded.result_json,
       error = excluded.error,
       format_version = excluded.format_version,
       snapshot_hash = excluded.snapshot_hash,
       result_hash = excluded.result_hash,
       attempt_count = excluded.attempt_count,
       deadline_at = excluded.deadline_at,
       error_code = excluded.error_code`,
  ).run(stored);
}

export function getResearchJob(id: string, db: Db): StoredResearchJob | null {
  const row = db.prepare('SELECT * FROM research_jobs WHERE id = ?').get(id) as
    | ResearchJobRow
    | undefined;
  return row ? researchJobFromRow(row) : null;
}

export function listResearchJobs(db: Db, limit = 100): StoredResearchJob[] {
  const rows = db
    .prepare('SELECT * FROM research_jobs ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(500, Math.floor(limit)))) as ResearchJobRow[];
  return rows.map(researchJobFromRow);
}

export function appendResearchJobEvent(
  jobId: string,
  event: string,
  detailJson: string | null,
  at: number,
  db: Db,
): void {
  db.prepare(
    'INSERT INTO research_job_events (job_id, at, event, detail_json) VALUES (?, ?, ?, ?)',
  ).run(jobId, at, event, detailJson);
}

/**
 * Running jobs have immutable snapshots, so an app restart can safely queue
 * them again. A missing snapshot cannot be resumed and is failed explicitly.
 */
export function recoverInterruptedResearchJobs(now: number, db: Db): {
  requeued: number;
  failed: number;
} {
  const requeued = db
    .prepare(
      `UPDATE research_jobs
       SET status = 'queued', started_at = NULL, progress_json = ?, error = NULL
       WHERE status = 'running' AND snapshot_json IS NOT NULL`,
    )
    .run(
      JSON.stringify({
        completed: 0,
        total: 1,
        percent: 0,
        phase: 'queued',
        message: 'Recovered after app restart.',
      }),
    ).changes;
  const failed = db
    .prepare(
      `UPDATE research_jobs
       SET status = 'failed', completed_at = ?, error = ?
       WHERE status = 'running' AND snapshot_json IS NULL`,
    )
    .run(now, 'The app closed before the research snapshot was prepared.').changes;
  return { requeued, failed };
}

export interface StoredWalletScheduleLease {
  profileId: string;
  ownerId: string | null;
  leasedUntil: number | null;
  nextRunAt: number;
  lastRunAt: number | null;
  state: 'idle' | 'running' | 'stopped' | 'error';
  error: string | null;
}

interface WalletScheduleLeaseRow {
  profile_id: string;
  owner_id: string | null;
  leased_until: number | null;
  next_run_at: number;
  last_run_at: number | null;
  state: StoredWalletScheduleLease['state'];
  error: string | null;
}

function walletScheduleLeaseFromRow(row: WalletScheduleLeaseRow): StoredWalletScheduleLease {
  return {
    profileId: row.profile_id,
    ownerId: row.owner_id,
    leasedUntil: row.leased_until,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    state: row.state,
    error: row.error,
  };
}

export function ensureWalletSchedule(
  profileId: string,
  nextRunAt: number,
  db: Db,
): StoredWalletScheduleLease {
  db.prepare(
    `INSERT INTO wallet_schedule_lease
       (profile_id, owner_id, leased_until, next_run_at, last_run_at, state, error)
     VALUES (?, NULL, NULL, ?, NULL, 'idle', NULL)
     ON CONFLICT(profile_id) DO NOTHING`,
  ).run(profileId, nextRunAt);
  return getWalletSchedule(profileId, db)!;
}

export function getWalletSchedule(
  profileId: string,
  db: Db,
): StoredWalletScheduleLease | null {
  const row = db
    .prepare('SELECT * FROM wallet_schedule_lease WHERE profile_id = ?')
    .get(profileId) as WalletScheduleLeaseRow | undefined;
  return row ? walletScheduleLeaseFromRow(row) : null;
}

export function acquireWalletScheduleLease(
  profileId: string,
  ownerId: string,
  now: number,
  leaseMs: number,
  db: Db,
): StoredWalletScheduleLease | null {
  const acquire = db.transaction(() => {
    const current = getWalletSchedule(profileId, db);
    if (!current || current.nextRunAt > now) return null;
    if (
      current.ownerId &&
      current.ownerId !== ownerId &&
      current.leasedUntil !== null &&
      current.leasedUntil > now
    ) {
      return null;
    }
    db.prepare(
      `UPDATE wallet_schedule_lease
       SET owner_id = ?, leased_until = ?, state = 'running', error = NULL
       WHERE profile_id = ?`,
    ).run(ownerId, now + leaseMs, profileId);
    return getWalletSchedule(profileId, db);
  });
  return acquire();
}

export function releaseWalletScheduleLease(
  profileId: string,
  ownerId: string,
  nextRunAt: number,
  state: StoredWalletScheduleLease['state'],
  error: string | null,
  now: number,
  db: Db,
): boolean {
  return (
    db
      .prepare(
        `UPDATE wallet_schedule_lease
         SET owner_id = NULL, leased_until = NULL, next_run_at = ?, last_run_at = ?,
             state = ?, error = ?
         WHERE profile_id = ? AND owner_id = ?`,
      )
      .run(nextRunAt, now, state, error, profileId, ownerId).changes === 1
  );
}

export interface StoredWalletRiskState {
  profileId: string;
  stage: string;
  dailyPeakUsd: number | null;
  rollingPeakUsd: number | null;
  lifetimePeakUsd: number | null;
  hardStopped: boolean;
  reason: string | null;
  updatedAt: number;
}

export function saveWalletRiskState(state: StoredWalletRiskState, db: Db): void {
  db.prepare(
    `INSERT INTO wallet_risk_state
       (profile_id, stage, daily_peak_usd, rolling_peak_usd, lifetime_peak_usd,
        hard_stopped, reason, updated_at)
     VALUES
       (@profileId, @stage, @dailyPeakUsd, @rollingPeakUsd, @lifetimePeakUsd,
        @hardStopped, @reason, @updatedAt)
     ON CONFLICT(profile_id) DO UPDATE SET
       stage = excluded.stage,
       daily_peak_usd = excluded.daily_peak_usd,
       rolling_peak_usd = excluded.rolling_peak_usd,
       lifetime_peak_usd = excluded.lifetime_peak_usd,
       hard_stopped = excluded.hard_stopped,
       reason = excluded.reason,
       updated_at = excluded.updated_at`,
  ).run({ ...state, hardStopped: state.hardStopped ? 1 : 0 });
}

export function getWalletRiskState(profileId: string, db: Db): StoredWalletRiskState | null {
  const row = db
    .prepare('SELECT * FROM wallet_risk_state WHERE profile_id = ?')
    .get(profileId) as
    | {
        profile_id: string;
        stage: string;
        daily_peak_usd: number | null;
        rolling_peak_usd: number | null;
        lifetime_peak_usd: number | null;
        hard_stopped: number;
        reason: string | null;
        updated_at: number;
      }
    | undefined;
  return row
    ? {
        profileId: row.profile_id,
        stage: row.stage,
        dailyPeakUsd: row.daily_peak_usd,
        rollingPeakUsd: row.rolling_peak_usd,
        lifetimePeakUsd: row.lifetime_peak_usd,
        hardStopped: row.hard_stopped === 1,
        reason: row.reason,
        updatedAt: row.updated_at,
      }
    : null;
}

export interface StoredWalletSafetyStop {
  profileId: string;
  active: boolean;
  kind: string;
  reason: string;
  triggeredAt: number;
  acknowledgedAt: number | null;
  acknowledgementReason: string | null;
  updatedAt: number;
}

export interface StoredWalletSafetyStopEvent {
  id: string;
  profileId: string;
  action: 'activated' | 'acknowledged';
  kind: string;
  reason: string;
  at: number;
  runId: string | null;
}

export function getWalletSafetyStop(
  profileId: string,
  db: Db,
): StoredWalletSafetyStop | null {
  const row = db
    .prepare('SELECT * FROM wallet_safety_stop_state WHERE profile_id = ?')
    .get(profileId) as
    | {
        profile_id: string;
        active: number;
        kind: string;
        reason: string;
        triggered_at: number;
        acknowledged_at: number | null;
        acknowledgement_reason: string | null;
        updated_at: number;
      }
    | undefined;
  return row
    ? {
        profileId: row.profile_id,
        active: row.active === 1,
        kind: row.kind,
        reason: row.reason,
        triggeredAt: row.triggered_at,
        acknowledgedAt: row.acknowledged_at,
        acknowledgementReason: row.acknowledgement_reason,
        updatedAt: row.updated_at,
      }
    : null;
}

export function listWalletSafetyStopEvents(
  profileId: string,
  limit: number,
  db: Db,
): StoredWalletSafetyStopEvent[] {
  const rows = db
    .prepare(
      `SELECT * FROM wallet_safety_stop_events
       WHERE profile_id = ? ORDER BY at DESC, id DESC LIMIT ?`,
    )
    .all(profileId, Math.max(1, Math.min(500, Math.floor(limit)))) as Array<{
    id: string;
    profile_id: string;
    action: StoredWalletSafetyStopEvent['action'];
    kind: string;
    reason: string;
    at: number;
    run_id: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    profileId: row.profile_id,
    action: row.action,
    kind: row.kind,
    reason: row.reason,
    at: row.at,
    runId: row.run_id,
  }));
}

/**
 * Activating an already-active stop is idempotent by event id and never clears
 * the original trigger timestamp.
 */
export function activateWalletSafetyStop(
  stop: {
    eventId: string;
    profileId: string;
    kind: string;
    reason: string;
    at: number;
    runId?: string | null;
  },
  db: Db,
): StoredWalletSafetyStop {
  if (!stop.reason.trim()) throw new Error('A safety-stop reason is required.');
  db.transaction(() => {
    db.prepare(
      `INSERT INTO wallet_safety_stop_state
       (profile_id, active, kind, reason, triggered_at, acknowledged_at,
        acknowledgement_reason, updated_at)
       VALUES (@profileId, 1, @kind, @reason, @at, NULL, NULL, @at)
       ON CONFLICT(profile_id) DO UPDATE SET
         active = 1,
         kind = excluded.kind,
         reason = excluded.reason,
         triggered_at = CASE
           WHEN wallet_safety_stop_state.active = 1
             THEN wallet_safety_stop_state.triggered_at
           ELSE excluded.triggered_at
         END,
         acknowledged_at = NULL,
         acknowledgement_reason = NULL,
         updated_at = excluded.updated_at`,
    ).run({ ...stop, reason: stop.reason.trim() });
    db.prepare(
      `INSERT OR IGNORE INTO wallet_safety_stop_events
       (id, profile_id, action, kind, reason, at, run_id)
       VALUES (@eventId, @profileId, 'activated', @kind, @reason, @at, @runId)`,
    ).run({ ...stop, reason: stop.reason.trim(), runId: stop.runId ?? null });
  })();
  return getWalletSafetyStop(stop.profileId, db)!;
}

export function acknowledgeWalletSafetyStop(
  acknowledgement: {
    eventId: string;
    profileId: string;
    reason: string;
    at: number;
  },
  db: Db,
): StoredWalletSafetyStop {
  const reason = acknowledgement.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new Error('A safety-stop acknowledgement reason between 3 and 500 characters is required.');
  }
  const current = getWalletSafetyStop(acknowledgement.profileId, db);
  if (!current?.active) throw new Error('There is no active safety stop to acknowledge.');
  db.transaction(() => {
    const changed = db
      .prepare(
        `UPDATE wallet_safety_stop_state
         SET active = 0, acknowledged_at = @at, acknowledgement_reason = @reason,
             updated_at = @at
         WHERE profile_id = @profileId AND active = 1`,
      )
      .run({ ...acknowledgement, reason }).changes;
    if (changed !== 1) throw new Error('The safety stop changed before it could be acknowledged.');
    db.prepare(
      `INSERT INTO wallet_safety_stop_events
       (id, profile_id, action, kind, reason, at, run_id)
       VALUES (@eventId, @profileId, 'acknowledged', @kind, @reason, @at, NULL)`,
    ).run({ ...acknowledgement, reason, kind: current.kind });
  })();
  return getWalletSafetyStop(acknowledgement.profileId, db)!;
}

export interface RuntimeIncident {
  id: string;
  profileId: string;
  runId: string | null;
  kind:
    | 'stale_data'
    | 'sequence_gap'
    | 'reconciliation'
    | 'scheduler_failure'
    | 'risk_stop'
    | 'execution_fault'
    | 'provider_invalid'
    | 'worker_failure';
  severity: 'warning' | 'blocking' | 'critical';
  source: string;
  detailJson: string;
  occurredAt: number;
  resolvedAt: number | null;
  resolution: string | null;
}

export function appendRuntimeIncident(incident: RuntimeIncident, db: Db): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO runtime_incidents
         (id, profile_id, run_id, kind, severity, source, detail_json,
          occurred_at, resolved_at, resolution)
         VALUES
         (@id, @profileId, @runId, @kind, @severity, @source, @detailJson,
          @occurredAt, @resolvedAt, @resolution)`,
      )
      .run(incident).changes === 1
  );
}

export function listRuntimeIncidents(
  profileId: string,
  unresolvedOnly: boolean,
  limit: number,
  db: Db,
): RuntimeIncident[] {
  const rows = db
    .prepare(
      `SELECT * FROM runtime_incidents
       WHERE profile_id = ? AND (? = 0 OR resolved_at IS NULL)
       ORDER BY occurred_at DESC, id DESC LIMIT ?`,
    )
    .all(profileId, unresolvedOnly ? 1 : 0, Math.max(1, Math.min(500, Math.floor(limit)))) as Array<{
    id: string;
    profile_id: string;
    run_id: string | null;
    kind: RuntimeIncident['kind'];
    severity: RuntimeIncident['severity'];
    source: string;
    detail_json: string;
    occurred_at: number;
    resolved_at: number | null;
    resolution: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    profileId: row.profile_id,
    runId: row.run_id,
    kind: row.kind,
    severity: row.severity,
    source: row.source,
    detailJson: row.detail_json,
    occurredAt: row.occurred_at,
    resolvedAt: row.resolved_at,
    resolution: row.resolution,
  }));
}

export interface StoredWalletRiskProfile {
  profileId: string;
  version: string;
  profileJson: string;
  updatedAt: number;
}

export function saveWalletRiskProfile(profile: StoredWalletRiskProfile, db: Db): void {
  db.prepare(
    `INSERT INTO wallet_risk_profiles (profile_id, version, profile_json, updated_at)
     VALUES (@profileId, @version, @profileJson, @updatedAt)
     ON CONFLICT(profile_id) DO UPDATE SET
       version = excluded.version,
       profile_json = excluded.profile_json,
       updated_at = excluded.updated_at`,
  ).run(profile);
}

export function getWalletRiskProfile(
  profileId: string,
  db: Db,
): StoredWalletRiskProfile | null {
  const row = db
    .prepare('SELECT * FROM wallet_risk_profiles WHERE profile_id = ?')
    .get(profileId) as
    | { profile_id: string; version: string; profile_json: string; updated_at: number }
    | undefined;
  return row
    ? {
        profileId: row.profile_id,
        version: row.version,
        profileJson: row.profile_json,
        updatedAt: row.updated_at,
      }
    : null;
}

export interface StoredWalletDecisionRun {
  id: string;
  profileId: string;
  scheduledFor: number;
  strategyVersion: string;
  snapshotHash: string;
  snapshotJson: string;
  status: 'prepared' | 'applied' | 'completed' | 'failed';
  createdAt: number;
  updatedAt: number;
  error: string | null;
}

export function saveWalletDecisionRun(run: StoredWalletDecisionRun, db: Db): void {
  db.prepare(
    `INSERT INTO wallet_decision_runs (
       id, profile_id, scheduled_for, strategy_version, snapshot_hash, snapshot_json,
       status, created_at, updated_at, error
     ) VALUES (
       @id, @profileId, @scheduledFor, @strategyVersion, @snapshotHash, @snapshotJson,
       @status, @createdAt, @updatedAt, @error
     )
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status, updated_at = excluded.updated_at, error = excluded.error`,
  ).run(run);
}

export function getWalletDecisionRun(
  id: string,
  db: Db,
): StoredWalletDecisionRun | null {
  const row = db.prepare('SELECT * FROM wallet_decision_runs WHERE id = ?').get(id) as
    | {
        id: string;
        profile_id: string;
        scheduled_for: number;
        strategy_version: string;
        snapshot_hash: string;
        snapshot_json: string;
        status: StoredWalletDecisionRun['status'];
        created_at: number;
        updated_at: number;
        error: string | null;
      }
    | undefined;
  return row
    ? {
        id: row.id,
        profileId: row.profile_id,
        scheduledFor: row.scheduled_for,
        strategyVersion: row.strategy_version,
        snapshotHash: row.snapshot_hash,
        snapshotJson: row.snapshot_json,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        error: row.error,
      }
    : null;
}

export interface StoredWalletRunAudit {
  id: string;
  profileId: string;
  runId: string;
  at: number;
  kind: string;
  status: string;
  detailJson: string;
}

export function appendWalletRunAudit(audit: StoredWalletRunAudit, db: Db): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO wallet_execution_journal
           (id, profile_id, run_id, at, kind, status, detail_json)
         VALUES (@id, @profileId, @runId, @at, @kind, @status, @detailJson)`,
      )
      .run(audit).changes === 1
  );
}

export function listWalletRunAudits(
  profileId: string,
  limit: number,
  db: Db,
): StoredWalletRunAudit[] {
  const rows = db
    .prepare(
      `SELECT id, profile_id, run_id, at, kind, status, detail_json
       FROM wallet_execution_journal WHERE profile_id = ?
       ORDER BY at DESC LIMIT ?`,
    )
    .all(profileId, Math.max(1, Math.min(500, Math.floor(limit)))) as Array<{
    id: string;
    profile_id: string;
    run_id: string;
    at: number;
    kind: string;
    status: string;
    detail_json: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    profileId: row.profile_id,
    runId: row.run_id,
    at: row.at,
    kind: row.kind,
    status: row.status,
    detailJson: row.detail_json,
  }));
}

export interface StoredPaperOrder {
  id: string;
  profileId: string;
  runId: string;
  assetId: string;
  side: 'buy' | 'sell';
  quantity: number;
  notionalUsd: number;
  state: 'submitted' | 'filled' | 'rejected';
  reason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StoredPaperFill {
  id: string;
  orderId: string;
  profileId: string;
  filledAt: number;
  quantity: number;
  priceUsd: number;
  feeUsd: number;
}

export function savePaperOrder(order: StoredPaperOrder, db: Db): void {
  db.prepare(
    `INSERT INTO paper_orders
       (id, profile_id, run_id, asset_id, side, quantity, notional_usd, state,
        reason, created_at, updated_at)
     VALUES
       (@id, @profileId, @runId, @assetId, @side, @quantity, @notionalUsd, @state,
        @reason, @createdAt, @updatedAt)
     ON CONFLICT(id) DO UPDATE SET
       state = excluded.state, reason = excluded.reason, updated_at = excluded.updated_at`,
  ).run(order);
}

export function savePaperFill(fill: StoredPaperFill, db: Db): void {
  db.prepare(
    `INSERT OR IGNORE INTO paper_fills
       (id, order_id, profile_id, filled_at, quantity, price_usd, fee_usd)
     VALUES
       (@id, @orderId, @profileId, @filledAt, @quantity, @priceUsd, @feeUsd)`,
  ).run(fill);
}

export function countPaperOrders(profileId: string, db: Db): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM paper_orders WHERE profile_id = ?')
    .get(profileId) as { count: number };
  return row.count;
}

export function countPaperFills(profileId: string, db: Db): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM paper_fills WHERE profile_id = ?')
    .get(profileId) as { count: number };
  return row.count;
}

export interface StoredPaperOrderV2 {
  id: string;
  profileId: string;
  runId: string;
  assetId: string;
  productId: string;
  side: 'buy' | 'sell';
  requestedQuantity: string;
  requestedUsd: string;
  state:
    | 'created'
    | 'accepted'
    | 'partially_filled'
    | 'filled'
    | 'cancelled'
    | 'expired'
    | 'rejected';
  reason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StoredPaperOrderEvent {
  id: string;
  orderId: string;
  profileId: string;
  sequence: number;
  state: StoredPaperOrderV2['state'];
  at: number;
  detailJson: string;
}

export interface StoredPaperFillV2 {
  id: string;
  orderId: string;
  profileId: string;
  quantity: string;
  priceUsd: string;
  feeUsd: string;
  filledAt: number;
}

export interface StoredPaperLedgerEntry {
  id: string;
  profileId: string;
  runId: string;
  fillId: string | null;
  account: 'cash' | 'inventory' | 'cost' | 'opening';
  assetId: string | null;
  amountUsd: string;
  quantity: string | null;
  at: number;
}

export function savePaperOrderV2(order: StoredPaperOrderV2, db: Db): void {
  db.prepare(
    `INSERT INTO paper_orders_v2 (
       id, profile_id, run_id, asset_id, product_id, side, requested_qty_text,
       requested_usd_text, state, reason, created_at, updated_at
     ) VALUES (
       @id, @profileId, @runId, @assetId, @productId, @side, @requestedQuantity,
       @requestedUsd, @state, @reason, @createdAt, @updatedAt
     )
     ON CONFLICT(id) DO UPDATE SET
       state = excluded.state, reason = excluded.reason, updated_at = excluded.updated_at`,
  ).run(order);
}

export function appendPaperOrderEvent(event: StoredPaperOrderEvent, db: Db): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO paper_order_events
         (id, order_id, profile_id, sequence, state, at, detail_json)
         VALUES (@id, @orderId, @profileId, @sequence, @state, @at, @detailJson)`,
      )
      .run(event).changes === 1
  );
}

export function savePaperFillV2(fill: StoredPaperFillV2, db: Db): void {
  db.prepare(
    `INSERT OR IGNORE INTO paper_fills_v2
     (id, order_id, profile_id, quantity_text, price_usd_text, fee_usd_text, filled_at)
     VALUES (@id, @orderId, @profileId, @quantity, @priceUsd, @feeUsd, @filledAt)`,
  ).run(fill);
}

export function appendPaperLedgerEntry(entry: StoredPaperLedgerEntry, db: Db): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO paper_ledger_entries
         (id, profile_id, run_id, fill_id, account, asset_id, amount_usd_text, quantity_text, at)
         VALUES (@id, @profileId, @runId, @fillId, @account, @assetId, @amountUsd, @quantity, @at)`,
      )
      .run(entry).changes === 1
  );
}

export function replacePaperBalances(
  profileId: string,
  balances: Array<{ assetId: string; quantity: string }>,
  updatedAt: number,
  db: Db,
): void {
  db.prepare('DELETE FROM paper_balances WHERE profile_id = ?').run(profileId);
  const stmt = db.prepare(
    `INSERT INTO paper_balances (profile_id, asset_id, quantity_text, updated_at)
     VALUES (?, ?, ?, ?)`,
  );
  for (const balance of balances) {
    stmt.run(profileId, balance.assetId, balance.quantity, updatedAt);
  }
}

export function listPaperBalances(
  profileId: string,
  db: Db,
): Array<{ assetId: string; quantity: string; updatedAt: number }> {
  const rows = db
    .prepare(
      `SELECT asset_id, quantity_text, updated_at FROM paper_balances
       WHERE profile_id = ? ORDER BY asset_id`,
    )
    .all(profileId) as Array<{
    asset_id: string;
    quantity_text: string;
    updated_at: number;
  }>;
  return rows.map((row) => ({
    assetId: row.asset_id,
    quantity: row.quantity_text,
    updatedAt: row.updated_at,
  }));
}

export function countPaperFillsV2(profileId: string, sinceMs: number, db: Db): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM paper_fills_v2
       WHERE profile_id = ? AND filled_at >= ?`,
    )
    .get(profileId, sinceMs) as { count: number };
  return row.count;
}

export interface PaperEvidenceCounts {
  proposed: number;
  submitted: number;
  partial: number;
  filled: number;
  rejected: number;
  cancelled: number;
  unknown: number;
  twoSidedCycles: number;
  incidentCount: number;
  slippageUsd: number;
}

export function paperEvidenceCountsV3(
  profileId: string,
  sinceMs: number,
  db: Db,
): PaperEvidenceCounts {
  const stateRows = db
    .prepare(
      `SELECT state, COUNT(*) AS count FROM paper_orders_v3
       WHERE profile_id = ? AND created_at >= ? GROUP BY state`,
    )
    .all(profileId, sinceMs) as Array<{ state: PaperOrderV3['state']; count: number }>;
  const states = new Map(stateRows.map((row) => [row.state, row.count]));
  const fills = db
    .prepare(
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(CAST(slippage_cost_text AS REAL)), 0) AS slippage
       FROM paper_fills_v3 WHERE profile_id = ? AND filled_at >= ?`,
    )
    .get(profileId, sinceMs) as { count: number; slippage: number };
  const cycles = db
    .prepare(
      `SELECT COUNT(*) AS count FROM (
         SELECT canonical_asset_id FROM paper_orders_v3
         WHERE profile_id = ? AND created_at >= ? AND state IN ('filled', 'reconciled')
         GROUP BY canonical_asset_id
         HAVING COUNT(DISTINCT side) = 2
       )`,
    )
    .get(profileId, sinceMs) as { count: number };
  const incidents = db
    .prepare(
      `SELECT COUNT(*) AS count FROM runtime_incidents
       WHERE profile_id = ? AND occurred_at >= ?`,
    )
    .get(profileId, sinceMs) as { count: number };
  return {
    proposed: [...states.values()].reduce((sum, count) => sum + count, 0),
    submitted:
      (states.get('submitted') ?? 0) +
      (states.get('acknowledged') ?? 0) +
      (states.get('open') ?? 0) +
      (states.get('partially_filled') ?? 0) +
      (states.get('filled') ?? 0) +
      (states.get('reconciled') ?? 0),
    partial: states.get('partially_filled') ?? 0,
    filled: fills.count,
    rejected: states.get('risk_rejected') ?? 0,
    cancelled: states.get('cancelled') ?? 0,
    unknown: states.get('unknown') ?? 0,
    twoSidedCycles: cycles.count,
    incidentCount: incidents.count,
    slippageUsd: fills.slippage,
  };
}

export interface PaperBalanceV3 {
  profileId: string;
  assetId: string;
  quantity: string;
  updatedAt: number;
}

export function saveProductRuleSnapshotV3(rule: ProductRuleSnapshot, db: Db): void {
  db.prepare(
    `INSERT OR IGNORE INTO paper_product_rule_snapshots_v3
     (id, product_id, product_type, status, trading_disabled, cancel_only, limit_only,
      post_only, view_only, base_increment_text, quote_increment_text,
      price_increment_text, base_min_size_text, base_max_size_text,
      quote_min_size_text, quote_max_size_text, source, retrieved_at, response_hash)
     VALUES
     (@id, @productId, @productType, @status, @tradingDisabled, @cancelOnly, @limitOnly,
      @postOnly, @viewOnly, @baseIncrement, @quoteIncrement, @priceIncrement,
      @baseMinSize, @baseMaxSize, @quoteMinSize, @quoteMaxSize, @source,
      @retrievedAt, @responseHash)`,
  ).run({
    ...rule,
    tradingDisabled: rule.tradingDisabled ? 1 : 0,
    cancelOnly: rule.cancelOnly ? 1 : 0,
    limitOnly: rule.limitOnly ? 1 : 0,
    postOnly: rule.postOnly ? 1 : 0,
    viewOnly: rule.viewOnly ? 1 : 0,
  });
}

export function savePaperOrderV3(order: PaperOrderV3, db: Db): void {
  const existing = db
    .prepare('SELECT * FROM paper_orders_v3 WHERE id = ?')
    .get(order.id) as
    | {
        profile_id: string;
        run_id: string;
        product_id: string;
        canonical_asset_id: string;
        side: PaperOrderV3['side'];
        state: PaperOrderV3['state'];
        product_rule_snapshot_id: string;
        decision_snapshot_hash: string;
      }
    | undefined;
  if (existing) {
    if (
      existing.profile_id !== order.profileId ||
      existing.run_id !== order.runId ||
      existing.product_id !== order.productId ||
      existing.canonical_asset_id !== order.canonicalAssetId ||
      existing.side !== order.side ||
      existing.product_rule_snapshot_id !== order.productRuleSnapshotId ||
      existing.decision_snapshot_hash !== order.decisionSnapshotHash
    ) {
      throw new Error('A paper order identity cannot be changed after persistence.');
    }
    if (existing.state !== order.state && !canTransitionPaperOrderV3(existing.state, order.state)) {
      throw new Error(`Illegal paper order transition: ${existing.state} -> ${order.state}.`);
    }
  } else if (order.state !== 'proposed') {
    throw new Error('A new paper order must be persisted in the proposed state.');
  }
  db.prepare(
    `INSERT INTO paper_orders_v3
     (id, profile_id, run_id, product_id, canonical_asset_id, side,
      requested_quantity_text, requested_notional_text, state,
      product_rule_snapshot_id, decision_snapshot_hash, reason, created_at, updated_at)
     VALUES
     (@id, @profileId, @runId, @productId, @canonicalAssetId, @side,
      @requestedQuantity, @requestedNotional, @state,
      @productRuleSnapshotId, @decisionSnapshotHash, @reason, @createdAt, @updatedAt)
     ON CONFLICT(id) DO UPDATE SET
       state = excluded.state, reason = excluded.reason, updated_at = excluded.updated_at`,
  ).run(order);
}

export function appendPaperOrderEventV3(event: PaperOrderEventV3, db: Db): boolean {
  const order = db
    .prepare('SELECT profile_id FROM paper_orders_v3 WHERE id = ?')
    .get(event.orderId) as { profile_id: string } | undefined;
  if (!order || order.profile_id !== event.profileId) {
    throw new Error('Paper order event profile does not match its order.');
  }
  const row = db
    .prepare('SELECT MAX(sequence) AS sequence FROM paper_order_events_v3 WHERE order_id = ?')
    .get(event.orderId) as { sequence: number | null };
  const expected = (row.sequence ?? -1) + 1;
  if (event.sequence !== expected) {
    const duplicate = db
      .prepare('SELECT id FROM paper_order_events_v3 WHERE id = ?')
      .get(event.id);
    if (duplicate) return false;
    throw new Error(`Paper order event sequence must be ${expected}.`);
  }
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO paper_order_events_v3
         (id, order_id, profile_id, sequence, state, at, detail_json)
         VALUES (@id, @orderId, @profileId, @sequence, @state, @at, @detailJson)`,
      )
      .run(event).changes === 1
  );
}

export function listPaperBalancesV3(profileId: string, db: Db): PaperBalanceV3[] {
  const rows = db
    .prepare(
      `SELECT profile_id, asset_id, quantity_text, updated_at
       FROM paper_balances_v3 WHERE profile_id = ? ORDER BY asset_id`,
    )
    .all(profileId) as Array<{
    profile_id: string;
    asset_id: string;
    quantity_text: string;
    updated_at: number;
  }>;
  return rows.map((row) => ({
    profileId: row.profile_id,
    assetId: row.asset_id,
    quantity: row.quantity_text,
    updatedAt: row.updated_at,
  }));
}

export function bootstrapPaperBalancesV3(
  profileId: string,
  balances: Array<{ assetId: string; quantity: string }>,
  runId: string,
  at: number,
  db: Db,
): 'created' | 'exists' {
  return db.transaction(() => {
    const existing = db
      .prepare('SELECT COUNT(*) AS count FROM paper_balances_v3 WHERE profile_id = ?')
      .get(profileId) as { count: number };
    if (existing.count > 0) return 'exists' as const;
    const balanceStmt = db.prepare(
      `INSERT INTO paper_balances_v3 (profile_id, asset_id, quantity_text, updated_at)
       VALUES (?, ?, ?, ?)`,
    );
    const ledgerStmt = db.prepare(
      `INSERT INTO paper_ledger_entries_v3
       (id, profile_id, run_id, order_id, fill_id, account, asset_id,
        amount_usd_text, quantity_text, at)
       VALUES (?, ?, ?, NULL, NULL, 'opening', ?, '0', ?, ?)`,
    );
    for (const balance of balances) {
      const quantity = new Decimal(balance.quantity);
      if (!quantity.isFinite() || quantity.isNegative()) {
        throw new Error(`Invalid opening paper balance for ${balance.assetId}.`);
      }
      const canonical = quantity.toFixed();
      balanceStmt.run(profileId, balance.assetId, canonical, at);
      ledgerStmt.run(
        `${runId}:opening:${balance.assetId}`,
        profileId,
        runId,
        balance.assetId,
        canonical,
        at,
      );
    }
    return 'created' as const;
  })();
}

/**
 * Idempotently commits one simulated fill, its balanced postings, and the
 * resulting decimal balances in a single SQLite transaction.
 */
export function commitPaperFillV3(
  fill: PaperFillV3,
  runId: string,
  entries: PaperLedgerEntryV3[],
  db: Db,
): boolean {
  return db.transaction(() => {
    const order = db
      .prepare(
        `SELECT profile_id, canonical_asset_id, state
         FROM paper_orders_v3 WHERE id = ?`,
      )
      .get(fill.orderId) as
      | {
          profile_id: string;
          canonical_asset_id: string;
          state: PaperOrderV3['state'];
        }
      | undefined;
    if (!order || order.profile_id !== fill.profileId) {
      throw new Error('Paper fill profile does not match its order.');
    }
    if (!['submitted', 'acknowledged', 'open', 'partially_filled'].includes(order.state)) {
      throw new Error(`Paper order state ${order.state} cannot accept a fill.`);
    }
    const ledgerSum = entries.reduce(
      (sum, entry) => sum.add(new Decimal(entry.amountUsd)),
      new Decimal(0),
    );
    if (!ledgerSum.isZero()) throw new Error('Paper fill ledger entries are not balanced.');
    const inserted = db
      .prepare(
        `INSERT OR IGNORE INTO paper_fills_v3
         (id, order_id, profile_id, quantity_text, execution_price_text,
          notional_text, venue_fee_text, spread_cost_text, slippage_cost_text,
          impact_cost_text, filled_at, market_snapshot_hash)
         VALUES
         (@id, @orderId, @profileId, @quantity, @executionPrice, @notional,
          @venueFee, @spreadCost, @slippageCost, @impactCost, @filledAt,
          @marketSnapshotHash)`,
      )
      .run(fill).changes;
    if (inserted === 0) return false;

    const ledgerStmt = db.prepare(
      `INSERT INTO paper_ledger_entries_v3
       (id, profile_id, run_id, order_id, fill_id, account, asset_id,
        amount_usd_text, quantity_text, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const balanceDeltas = new Map<string, Decimal>();
    for (const [index, entry] of entries.entries()) {
      ledgerStmt.run(
        `${fill.id}:ledger:${index}`,
        fill.profileId,
        runId,
        fill.orderId,
        fill.id,
        entry.account,
        entry.assetId,
        entry.amountUsd,
        entry.quantity,
        fill.filledAt,
      );
      if (entry.account === 'cash') {
        balanceDeltas.set(
          'USD',
          (balanceDeltas.get('USD') ?? new Decimal(0)).add(entry.amountUsd),
        );
      } else if (entry.account === 'asset' && entry.assetId) {
        balanceDeltas.set(
          entry.assetId,
          (balanceDeltas.get(entry.assetId) ?? new Decimal(0)).add(entry.quantity),
        );
      }
    }
    const currentStmt = db.prepare(
      `SELECT quantity_text FROM paper_balances_v3
       WHERE profile_id = ? AND asset_id = ?`,
    );
    const upsertStmt = db.prepare(
      `INSERT INTO paper_balances_v3 (profile_id, asset_id, quantity_text, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(profile_id, asset_id) DO UPDATE SET
         quantity_text = excluded.quantity_text, updated_at = excluded.updated_at`,
    );
    for (const [assetId, delta] of balanceDeltas) {
      const current = currentStmt.get(fill.profileId, assetId) as
        | { quantity_text: string }
        | undefined;
      const next = new Decimal(current?.quantity_text ?? '0').add(delta);
      if (next.isNegative()) {
        throw new Error(`Paper fill would make ${assetId} balance negative.`);
      }
      upsertStmt.run(fill.profileId, assetId, next.toFixed(), fill.filledAt);
    }
    return true;
  })();
}

export function recoverInterruptedPaperOrdersV3(
  profileId: string,
  at: number,
  db: Db,
): { reconciled: number; blocked: number } {
  return db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT o.id, o.state, o.requested_quantity_text
         FROM paper_orders_v3 o
         WHERE o.profile_id = ?
           AND o.state NOT IN ('risk_rejected', 'filled', 'cancelled', 'expired', 'reconciled')
         ORDER BY o.created_at, o.id`,
      )
      .all(profileId) as Array<{
      id: string;
      state: PaperOrderV3['state'];
      requested_quantity_text: string;
    }>;
    let reconciled = 0;
    let blocked = 0;
    for (const row of rows) {
      const requested = new Decimal(row.requested_quantity_text);
      const fillRows = db
        .prepare('SELECT quantity_text FROM paper_fills_v3 WHERE order_id = ? ORDER BY id')
        .all(row.id) as Array<{ quantity_text: string }>;
      const filled = fillRows.reduce(
        (sum, fill) => sum.add(fill.quantity_text),
        new Decimal(0),
      );
      let nextState: PaperOrderV3['state'];
      if (filled.eq(requested) && filled.isPositive()) {
        nextState = 'filled';
        reconciled += 1;
      } else if (
        filled.isZero() &&
        ['proposed', 'risk_approved', 'submission_pending'].includes(row.state)
      ) {
        nextState = 'cancelled';
        reconciled += 1;
      } else {
        nextState = 'unknown';
        blocked += 1;
      }
      if (row.state === nextState) continue;
      db.prepare('UPDATE paper_orders_v3 SET state = ?, updated_at = ? WHERE id = ?').run(
        nextState,
        at,
        row.id,
      );
      const sequenceRow = db
        .prepare(
          'SELECT COALESCE(MAX(sequence), -1) + 1 AS sequence FROM paper_order_events_v3 WHERE order_id = ?',
        )
        .get(row.id) as { sequence: number };
      db.prepare(
        `INSERT INTO paper_order_events_v3
         (id, order_id, profile_id, sequence, state, at, detail_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `${row.id}:recovery:${sequenceRow.sequence}`,
        row.id,
        profileId,
        sequenceRow.sequence,
        nextState,
        at,
        JSON.stringify({
          paperOnly: true,
          recoveredAfterRestart: true,
          filledQuantity: filled.toFixed(),
          requestedQuantity: requested.toFixed(),
        }),
      );
    }
    return { reconciled, blocked };
  })();
}

export function countCompletedDecisionRuns(profileId: string, sinceMs: number, db: Db): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM wallet_decision_runs
       WHERE profile_id = ? AND scheduled_for >= ? AND status = 'completed'`,
    )
    .get(profileId, sinceMs) as { count: number };
  return row.count;
}

export function savePaperProductRules(
  rules: {
    productId: string;
    baseIncrement: string;
    quoteIncrement: string;
    baseMinSize: string;
    quoteMinSize: string;
    source: string;
    retrievedAt: number;
  },
  db: Db,
): void {
  db.prepare(
    `INSERT INTO paper_product_rules (
       product_id, base_increment_text, quote_increment_text, base_min_size_text,
       quote_min_size_text, source, retrieved_at
     ) VALUES (
       @productId, @baseIncrement, @quoteIncrement, @baseMinSize,
       @quoteMinSize, @source, @retrievedAt
     )
     ON CONFLICT(product_id) DO UPDATE SET
       base_increment_text = excluded.base_increment_text,
       quote_increment_text = excluded.quote_increment_text,
       base_min_size_text = excluded.base_min_size_text,
       quote_min_size_text = excluded.quote_min_size_text,
       source = excluded.source,
       retrieved_at = excluded.retrieved_at`,
  ).run(rules);
}

/** Shape stored per day in evidence_snapshots (mirrors core EvidenceSnapshot). */
export interface EvidenceSnapshotRow {
  dayMs: number;
  leader: string;
  dsr: number | null;
  psr: number | null;
  sigVerdict: string;
  wfVerdict: string;
  leaderSortino: number | null;
  holdSortino: number | null;
  passiveSortino: number | null;
  sampleDays: number;
}

/** Upsert the day's evidence snapshot (one row per day, last write wins). */
export function upsertEvidenceSnapshot(row: EvidenceSnapshotRow, db: Db): void {
  db.prepare(
    `INSERT INTO evidence_snapshots
       (day_ms, leader, dsr, psr, sig_verdict, wf_verdict, leader_sortino, hold_sortino, passive_sortino, sample_days)
     VALUES (@day_ms, @leader, @dsr, @psr, @sig_verdict, @wf_verdict, @leader_sortino, @hold_sortino, @passive_sortino, @sample_days)
     ON CONFLICT(day_ms) DO UPDATE SET
       leader = excluded.leader,
       dsr = excluded.dsr,
       psr = excluded.psr,
       sig_verdict = excluded.sig_verdict,
       wf_verdict = excluded.wf_verdict,
       leader_sortino = excluded.leader_sortino,
       hold_sortino = excluded.hold_sortino,
       passive_sortino = excluded.passive_sortino,
       sample_days = excluded.sample_days`,
  ).run({
    day_ms: row.dayMs,
    leader: row.leader,
    dsr: row.dsr,
    psr: row.psr,
    sig_verdict: row.sigVerdict,
    wf_verdict: row.wfVerdict,
    leader_sortino: row.leaderSortino,
    hold_sortino: row.holdSortino,
    passive_sortino: row.passiveSortino,
    sample_days: row.sampleDays,
  });
}

/** Evidence snapshots oldest-first; pass sinceMs to scope the trail. */
export function listEvidenceSnapshots(db: Db, sinceMs?: number): EvidenceSnapshotRow[] {
  const rows = (
    sinceMs === undefined
      ? db.prepare('SELECT * FROM evidence_snapshots ORDER BY day_ms ASC').all()
      : db.prepare('SELECT * FROM evidence_snapshots WHERE day_ms >= ? ORDER BY day_ms ASC').all(sinceMs)
  ) as {
    day_ms: number;
    leader: string;
    dsr: number | null;
    psr: number | null;
    sig_verdict: string;
    wf_verdict: string;
    leader_sortino: number | null;
    hold_sortino: number | null;
    passive_sortino: number | null;
    sample_days: number;
  }[];
  return rows.map((r) => ({
    dayMs: r.day_ms,
    leader: r.leader,
    dsr: r.dsr,
    psr: r.psr,
    sigVerdict: r.sig_verdict,
    wfVerdict: r.wf_verdict,
    leaderSortino: r.leader_sortino,
    holdSortino: r.hold_sortino,
    passiveSortino: r.passive_sortino,
    sampleDays: r.sample_days,
  }));
}

/** Settings key for the rebalance band, stored alongside the targets table. */
const REBALANCE_BAND_KEY = 'allocation.rebalance_band_pct';
const DEFAULT_REBALANCE_BAND_PCT = 5;

/**
 * Read the saved {@link AllocationPolicy} — the target rows plus the rebalance
 * band setting. Returns an empty-target policy at the default band when unset.
 */
export function getAllocationPolicy(db: Db): AllocationPolicy {
  const targets = db
    .prepare('SELECT asset_id, weight FROM allocation_targets ORDER BY weight DESC')
    .all() as { asset_id: string; weight: number }[];
  const band = getSetting(REBALANCE_BAND_KEY, db);
  return {
    targets: targets.map((t) => ({ assetId: t.asset_id, weight: t.weight })),
    rebalanceBandPct: band !== null ? Number(band) : DEFAULT_REBALANCE_BAND_PCT,
  };
}

/** Replace the saved policy (targets + band) wholesale, in one transaction. */
export function saveAllocationPolicy(policy: AllocationPolicy, db: Db): void {
  const save = db.transaction(() => {
    db.prepare('DELETE FROM allocation_targets').run();
    const stmt = db.prepare('INSERT INTO allocation_targets (asset_id, weight) VALUES (?, ?)');
    for (const t of policy.targets) stmt.run(t.assetId, t.weight);
    setSetting(REBALANCE_BAND_KEY, String(policy.rebalanceBandPct), db);
  });
  save();
}
