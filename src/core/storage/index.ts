import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { migrations as defaultMigrations, type Migration } from './migrations';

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
