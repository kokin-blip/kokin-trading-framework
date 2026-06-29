import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { migrations as defaultMigrations, type Migration } from './migrations';
import type { AllocationPolicy, AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types';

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
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  if (options.skipMigrations !== true) {
    runMigrations(db, options.migrations ?? defaultMigrations);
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
// Holdings — the manual portfolio book (migration 8)
// ---------------------------------------------------------------------------

/** One hand-entered holding: a quantity of a coin at an average USD cost. */
export interface Holding {
  /** Coin id (stable identity). */
  coinId: string;
  symbol: string;
  name: string;
  /** Quantity held (whole coins). */
  amount: number;
  /** Average cost basis, USD per coin. */
  avgCostUsd: number;
  /** Unix ms the holding was first added. */
  addedAt: number;
}

interface HoldingRow {
  coin_id: string;
  symbol: string;
  name: string;
  amount: number;
  avg_cost_usd: number;
  added_at: number;
}

const toHolding = (r: HoldingRow): Holding => ({
  coinId: r.coin_id,
  symbol: r.symbol,
  name: r.name,
  amount: r.amount,
  avgCostUsd: r.avg_cost_usd,
  addedAt: r.added_at,
});

/** All holdings, newest first. */
export function listHoldings(db: Db): Holding[] {
  const rows = db.prepare('SELECT * FROM holdings ORDER BY added_at DESC').all() as HoldingRow[];
  return rows.map(toHolding);
}

/** Add or update a holding (keyed by coin id); preserves the original `addedAt`. */
export function upsertHolding(h: Holding, db: Db): void {
  db.prepare(
    `INSERT INTO holdings (coin_id, symbol, name, amount, avg_cost_usd, added_at)
     VALUES (@coinId, @symbol, @name, @amount, @avgCostUsd, @addedAt)
     ON CONFLICT(coin_id) DO UPDATE SET
       symbol = excluded.symbol,
       name = excluded.name,
       amount = excluded.amount,
       avg_cost_usd = excluded.avg_cost_usd`,
  ).run(h);
}

/** Remove a holding by coin id. */
export function removeHolding(coinId: string, db: Db): void {
  db.prepare('DELETE FROM holdings WHERE coin_id = ?').run(coinId);
}

// ---------------------------------------------------------------------------
// kokintrader lot ledger — tax_lots / disposals / allocation_targets (migration 9)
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
