import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { migrations as defaultMigrations, type Migration } from './migrations';
import type { TokenSnapshot, RiskReport } from '../types';
import type { Signal } from '../types/signal';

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

/**
 * Upsert a `TokenSnapshot` into the `tokens` table. On conflict, updates
 * market data and the observation timestamp but preserves the first `created_at`
 * and any already-resolved `deployer_wallet`.
 */
export function upsertTokenSnapshot(snapshot: TokenSnapshot, db: Db): void {
  db.prepare(`
    INSERT INTO tokens (mint, name, symbol, created_at, observed_at, price_sol,
      market_cap_sol, liquidity_sol, total_supply, deployer_wallet, mint_authority,
      freeze_authority, token_program, risky_extensions, source)
    VALUES (@mint, @name, @symbol, @created_at, @observed_at, @price_sol,
      @market_cap_sol, @liquidity_sol, @total_supply, @deployer_wallet,
      @mint_authority, @freeze_authority, @token_program, @risky_extensions, @source)
    ON CONFLICT (mint) DO UPDATE SET
      observed_at     = excluded.observed_at,
      price_sol       = excluded.price_sol,
      market_cap_sol  = excluded.market_cap_sol,
      liquidity_sol   = excluded.liquidity_sol,
      deployer_wallet = COALESCE(tokens.deployer_wallet, excluded.deployer_wallet),
      mint_authority  = excluded.mint_authority,
      freeze_authority = excluded.freeze_authority,
      risky_extensions = excluded.risky_extensions
  `).run({
    mint: snapshot.mint,
    name: snapshot.name,
    symbol: snapshot.symbol,
    created_at: snapshot.createdAt,
    observed_at: snapshot.observedAt,
    price_sol: snapshot.priceSol,
    market_cap_sol: snapshot.marketCapSol,
    liquidity_sol: snapshot.liquiditySol,
    total_supply: snapshot.totalSupply,
    deployer_wallet: snapshot.deployerWallet,
    mint_authority: snapshot.mintAuthority,
    freeze_authority: snapshot.freezeAuthority,
    token_program: snapshot.tokenProgram,
    risky_extensions: JSON.stringify(snapshot.riskyExtensions),
    source: snapshot.source,
  });
}

/**
 * Insert a `RiskReport` into the `risk_reports` table. Uses INSERT OR IGNORE
 * so duplicate (mint, computed_at) pairs within the same millisecond are silently
 * dropped rather than erroring.
 */
export function insertRiskReport(report: RiskReport, db: Db): void {
  db.prepare(`
    INSERT OR IGNORE INTO risk_reports (mint, score, tier, sources, checks, computed_at)
    VALUES (@mint, @score, @tier, @sources, @checks, @computed_at)
  `).run({
    mint: report.mint,
    score: report.score,
    tier: report.tier,
    sources: JSON.stringify(report.sources),
    checks: JSON.stringify(report.checks),
    computed_at: report.computedAt,
  });
}

/** One row from the `token_history` table. */
export interface TokenHistoryPoint {
  observedAt: number;
  priceSol: number | null;
  marketCapSol: number | null;
  liquiditySol: number | null;
  riskScore: number | null;
}

/** Append one price/score data point for the price chart (migration 3). */
export function insertTokenHistory(
  mint: string,
  snapshot: TokenSnapshot,
  riskScore: number,
  db: Db,
): void {
  db.prepare(`
    INSERT OR IGNORE INTO token_history
      (mint, observed_at, price_sol, market_cap_sol, liquidity_sol, risk_score)
    VALUES (@mint, @observed_at, @price_sol, @market_cap_sol, @liquidity_sol, @risk_score)
  `).run({
    mint,
    observed_at: snapshot.observedAt,
    price_sol: snapshot.priceSol,
    market_cap_sol: snapshot.marketCapSol,
    liquidity_sol: snapshot.liquiditySol,
    risk_score: riskScore,
  });
}

/**
 * Persist an array of `Signal`s for one scoring event. Each signal gets a new
 * UUID primary key. No-ops on empty input.
 */
export function insertSignals(signals: Signal[], db: Db): void {
  if (signals.length === 0) return;
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO signals (id, mint, type, reason, confidence, created_at)
     VALUES (@id, @mint, @type, @reason, @confidence, @created_at)`,
  );
  const insert = db.transaction((rows: Signal[]) => {
    for (const s of rows) {
      stmt.run({
        id: randomUUID(),
        mint: s.mint,
        type: s.type,
        reason: s.reason,
        confidence: s.confidence,
        created_at: s.createdAt,
      });
    }
  });
  insert(signals);
}

/**
 * Fetch the most-recent `limit` signals for a mint, newest-first.
 */
export function getSignalsForMint(mint: string, db: Db, limit = 50): Signal[] {
  const rows = db
    .prepare(
      `SELECT type, reason, confidence, created_at
       FROM signals WHERE mint = ?
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(mint, limit) as {
    type: string;
    reason: string;
    confidence: number;
    created_at: number;
  }[];

  return rows.map((r) => ({
    type: r.type as Signal['type'],
    mint,
    reason: r.reason,
    confidence: r.confidence,
    createdAt: r.created_at,
  }));
}

/** Fetch up to `limit` most-recent history points for a mint, oldest-first. */
export function getTokenHistory(mint: string, db: Db, limit = 200): TokenHistoryPoint[] {
  const rows = db
    .prepare(
      `SELECT observed_at, price_sol, market_cap_sol, liquidity_sol, risk_score
       FROM token_history WHERE mint = ?
       ORDER BY observed_at DESC LIMIT ?`,
    )
    .all(mint, limit) as {
    observed_at: number;
    price_sol: number | null;
    market_cap_sol: number | null;
    liquidity_sol: number | null;
    risk_score: number | null;
  }[];

  return rows
    .reverse()
    .map((r) => ({
      observedAt: r.observed_at,
      priceSol: r.price_sol,
      marketCapSol: r.market_cap_sol,
      liquiditySol: r.liquidity_sol,
      riskScore: r.risk_score,
    }));
}
