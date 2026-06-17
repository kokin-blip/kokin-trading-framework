import type Database from 'better-sqlite3';

/** A single forward-only schema migration. */
export interface Migration {
  /** 1-based version this migration brings the DB *to*. */
  version: number;
  /** Short description for logs. */
  name: string;
  /** DDL/DML to apply when advancing to {@link version}. */
  up: (db: Database.Database) => void;
}

/**
 * Ordered migrations. The DB's `PRAGMA user_version` tracks the highest applied
 * version; {@link import('./index').runMigrations} applies any with a higher
 * version, in order.
 *
 * Tables mirror the core data model (CLAUDE.md §5) so storage is a faithful
 * projection of the same source-of-truth types — no display-only columns.
 */
export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS tokens (
          mint            TEXT PRIMARY KEY,
          name            TEXT NOT NULL,
          symbol          TEXT NOT NULL,
          created_at      INTEGER NOT NULL,
          observed_at     INTEGER NOT NULL,
          price_sol       REAL,
          market_cap_sol  REAL,
          liquidity_sol   REAL,
          total_supply     TEXT NOT NULL,
          deployer_wallet  TEXT,
          mint_authority   TEXT,
          freeze_authority TEXT,
          token_program    TEXT,
          risky_extensions TEXT,
          source           TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS deployers (
          wallet          TEXT PRIMARY KEY,
          first_seen      INTEGER NOT NULL,
          tokens_launched INTEGER NOT NULL DEFAULT 0,
          known_rugs      INTEGER NOT NULL DEFAULT 0,
          linked_wallets  TEXT NOT NULL DEFAULT '[]',
          risk_score      REAL NOT NULL DEFAULT 0,
          notes           TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE IF NOT EXISTS trades (
          id           TEXT PRIMARY KEY,
          mode         TEXT NOT NULL,
          side         TEXT NOT NULL,
          mint         TEXT NOT NULL,
          amount_sol   REAL NOT NULL,
          token_amount TEXT NOT NULL,
          fee_sol      REAL NOT NULL,
          status       TEXT NOT NULL,
          tx_signature TEXT,
          signal_id    TEXT,
          created_at   INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tokens_deployer ON tokens (deployer_wallet);
        CREATE INDEX IF NOT EXISTS idx_trades_mint ON trades (mint);
        CREATE INDEX IF NOT EXISTS idx_trades_created_at ON trades (created_at);
      `);
    },
  },
];
