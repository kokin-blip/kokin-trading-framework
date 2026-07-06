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
  {
    version: 2,
    name: 'risk_reports_and_timestamp_indexes',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS risk_reports (
          mint        TEXT NOT NULL,
          score       REAL NOT NULL,
          tier        TEXT NOT NULL,
          sources     TEXT NOT NULL DEFAULT '[]',
          checks      TEXT NOT NULL DEFAULT '[]',
          computed_at INTEGER NOT NULL,
          PRIMARY KEY (mint, computed_at)
        );

        CREATE INDEX IF NOT EXISTS idx_risk_reports_mint ON risk_reports (mint);
        CREATE INDEX IF NOT EXISTS idx_tokens_observed_at ON tokens (observed_at);
        CREATE INDEX IF NOT EXISTS idx_tokens_created_at ON tokens (created_at);
        CREATE INDEX IF NOT EXISTS idx_deployers_risk_score ON deployers (risk_score);
      `);
    },
  },
  {
    version: 3,
    name: 'token_history',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS token_history (
          mint           TEXT NOT NULL,
          observed_at    INTEGER NOT NULL,
          price_sol      REAL,
          market_cap_sol REAL,
          liquidity_sol  REAL,
          risk_score     REAL,
          PRIMARY KEY (mint, observed_at)
        );

        CREATE INDEX IF NOT EXISTS idx_token_history_mint ON token_history (mint);
      `);
    },
  },
  {
    version: 4,
    name: 'signals',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS signals (
          id         TEXT PRIMARY KEY,
          mint       TEXT NOT NULL,
          type       TEXT NOT NULL,
          reason     TEXT NOT NULL,
          confidence REAL NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_signals_mint ON signals (mint);
        CREATE INDEX IF NOT EXISTS idx_signals_created_at ON signals (created_at);
      `);
    },
  },
  {
    version: 5,
    name: 'sim_accounts',
    // Paper-trading state lives in its own tables so simulated P&L can never
    // contaminate live accounting (design notes §7). Trades stay in the shared
    // `trades` table — already tagged with `mode` — gaining an `account_id` link.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS sim_accounts (
          id                   TEXT PRIMARY KEY,
          mode                 TEXT NOT NULL,
          starting_balance_sol REAL NOT NULL,
          cash_sol             REAL NOT NULL,
          realized_pnl_sol     REAL NOT NULL DEFAULT 0,
          unrealized_pnl_sol   REAL NOT NULL DEFAULT 0,
          updated_at           INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sim_positions (
          account_id    TEXT NOT NULL,
          mint          TEXT NOT NULL,
          token_amount  TEXT NOT NULL,
          avg_entry_sol REAL NOT NULL,
          decimals      INTEGER NOT NULL,
          PRIMARY KEY (account_id, mint)
        );

        CREATE TABLE IF NOT EXISTS sim_equity (
          account_id TEXT NOT NULL,
          t          INTEGER NOT NULL,
          equity_sol REAL NOT NULL,
          PRIMARY KEY (account_id, t)
        );

        ALTER TABLE trades ADD COLUMN account_id TEXT;

        CREATE INDEX IF NOT EXISTS idx_sim_positions_account ON sim_positions (account_id);
        CREATE INDEX IF NOT EXISTS idx_sim_equity_account ON sim_equity (account_id);
        CREATE INDEX IF NOT EXISTS idx_trades_account ON trades (account_id);
      `);
    },
  },
  {
    version: 6,
    name: 'tracked_wallets',
    // The "famous person" watchlist and the trades those wallets make. Mirrors
    // the TrackedWallet / WalletHit source-of-truth types (CLAUDE.md §5). Hits
    // denormalize the wallet label so a recorded hit renders correctly even
    // after the wallet is relabeled or removed.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS tracked_wallets (
          address   TEXT PRIMARY KEY,
          label     TEXT NOT NULL,
          category  TEXT NOT NULL,
          twitter   TEXT,
          notes     TEXT,
          added_at  INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_hits (
          id             TEXT PRIMARY KEY,
          address        TEXT NOT NULL,
          label          TEXT NOT NULL,
          mint           TEXT NOT NULL,
          token_name     TEXT,
          token_symbol   TEXT,
          side           TEXT NOT NULL,
          amount_sol     REAL NOT NULL,
          token_amount   REAL,
          market_cap_sol REAL,
          tx_signature   TEXT,
          at             INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_wallet_hits_at ON wallet_hits (at);
        CREATE INDEX IF NOT EXISTS idx_wallet_hits_address ON wallet_hits (address);
        CREATE INDEX IF NOT EXISTS idx_wallet_hits_mint ON wallet_hits (mint);
      `);
    },
  },
  {
    version: 7,
    name: 'app_settings',
    // Small key-value store for persisted UI/runtime toggles (e.g. whether the
    // auto-trader is armed). Plain strings; callers own (de)serialization.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 8,
    name: 'holdings',
    // Manual portfolio tracker — one row per coin (CoinGecko id), with the
    // quantity held and the average USD cost basis. No wallet sync; this is the
    // user's hand-entered book, priced live off the market providers.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS holdings (
          coin_id      TEXT PRIMARY KEY,
          symbol       TEXT NOT NULL,
          name         TEXT NOT NULL,
          amount       REAL NOT NULL,
          avg_cost_usd REAL NOT NULL,
          added_at     INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 9,
    name: 'kokintrader_lot_ledger',
    // The pivot's lot-accurate ledger (CLAUDE.md §5): tax_lots is the source of
    // truth for quantity + cost basis; disposals are the realized tax events;
    // allocation_targets holds the user's target mix. The AssetRef is denormalized
    // onto each row so a lot/disposal renders correctly on its own. The earlier
    // memecoin tables (1–8) are untouched and retire separately.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS tax_lots (
          id                  TEXT PRIMARY KEY,
          asset_id            TEXT NOT NULL,
          asset_symbol        TEXT NOT NULL,
          asset_name          TEXT NOT NULL,
          coinbase_product_id TEXT,
          coingecko_id        TEXT,
          quantity            REAL NOT NULL,
          remaining           REAL NOT NULL,
          cost_usd            REAL NOT NULL,
          acquired_at         INTEGER NOT NULL,
          source              TEXT NOT NULL,
          external_id         TEXT
        );

        CREATE TABLE IF NOT EXISTS disposals (
          id                  TEXT PRIMARY KEY,
          asset_id            TEXT NOT NULL,
          asset_symbol        TEXT NOT NULL,
          asset_name          TEXT NOT NULL,
          coinbase_product_id TEXT,
          coingecko_id        TEXT,
          quantity            REAL NOT NULL,
          proceeds_usd        REAL NOT NULL,
          cost_basis_usd      REAL NOT NULL,
          realized_pnl_usd    REAL NOT NULL,
          long_term           INTEGER NOT NULL,
          disposed_at         INTEGER NOT NULL,
          method              TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS allocation_targets (
          asset_id TEXT PRIMARY KEY,
          weight   REAL NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tax_lots_asset ON tax_lots (asset_id);
        CREATE INDEX IF NOT EXISTS idx_tax_lots_open ON tax_lots (remaining);
        CREATE INDEX IF NOT EXISTS idx_tax_lots_external ON tax_lots (external_id);
        CREATE INDEX IF NOT EXISTS idx_disposals_asset ON disposals (asset_id);
        CREATE INDEX IF NOT EXISTS idx_disposals_disposed_at ON disposals (disposed_at);
      `);
    },
  },
  {
    version: 10,
    name: 'disposal_source',
    // Tag each disposal with how it entered the ledger ('manual' vs a synced
    // source like 'coinbase') so a re-sync can replace synced disposals without
    // clobbering manually-recorded ones. Existing rows default to 'manual'.
    up: (db) => {
      db.exec(`ALTER TABLE disposals ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';`);
    },
  },
  {
    version: 11,
    name: 'portfolio_snapshots',
    // Forward-only daily value history (CLAUDE.md §5): one row per day holding
    // the live market value + cost basis + cumulative realized P&L of the lot
    // ledger at that moment. `at` is a day-start (UTC midnight) so re-recording
    // within a day upserts the latest value rather than appending. Lets the
    // Performance view chart value over time and split growth from contributions.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS portfolio_snapshots (
          at               INTEGER PRIMARY KEY,
          value_usd        REAL NOT NULL,
          cost_usd         REAL NOT NULL,
          realized_pnl_usd REAL NOT NULL DEFAULT 0
        );
      `);
    },
  },
  {
    version: 12,
    name: 'drop_memecoin_tables',
    // Housekeeping: the pivot to kokincrypto retired the memecoin engine, but its
    // tables (migrations 1–6) lingered as empty/inert schema. Drop them now. The
    // app DB keeps its original filename for local-data continuity. These legacy
    // tables never held kokincrypto portfolio data; old memecoin data lives on
    // `archive/memecoin`.
    // We KEEP `holdings` (migration 8) as append-only history and the lot ledger.
    up: (db) => {
      db.exec(`
        DROP TABLE IF EXISTS wallet_hits;
        DROP TABLE IF EXISTS tracked_wallets;
        DROP TABLE IF EXISTS sim_equity;
        DROP TABLE IF EXISTS sim_positions;
        DROP TABLE IF EXISTS sim_accounts;
        DROP TABLE IF EXISTS signals;
        DROP TABLE IF EXISTS token_history;
        DROP TABLE IF EXISTS risk_reports;
        DROP TABLE IF EXISTS trades;
        DROP TABLE IF EXISTS deployers;
        DROP TABLE IF EXISTS tokens;
      `);
    },
  },
  {
    version: 13,
    name: 'user_disclaimer_acceptances',
    // Local audit record for safety/compliance acknowledgements. Desktop builds
    // do not always have a server user, IP, or browser UA, so those fields are
    // nullable while preserving the web-ready shape.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_disclaimer_acceptances (
          id                 TEXT PRIMARY KEY,
          user_id            TEXT,
          disclaimer_version TEXT NOT NULL,
          accepted_at        INTEGER NOT NULL,
          ip_address         TEXT,
          user_agent         TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_disclaimer_acceptances_user ON user_disclaimer_acceptances (user_id);
        CREATE INDEX IF NOT EXISTS idx_disclaimer_acceptances_version ON user_disclaimer_acceptances (disclaimer_version);
        CREATE INDEX IF NOT EXISTS idx_disclaimer_acceptances_accepted_at ON user_disclaimer_acceptances (accepted_at);
      `);
    },
  },
  {
    version: 14,
    name: 'daily_closes',
    // Deep daily-close history cache (Coinbase paginated fetch). One row per
    // asset per UTC day; refreshes only pull the missing tail, so years of
    // backtest history cost one cheap delta request per day per coin.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS daily_closes (
          asset_id TEXT    NOT NULL,
          time_s   INTEGER NOT NULL,
          close    REAL    NOT NULL,
          PRIMARY KEY (asset_id, time_s)
        );
      `);
    },
  },
  {
    version: 15,
    name: 'evidence_snapshots',
    // Daily trail of the scoreboard's honest verdicts (DSR/PSR, walk-forward,
    // leader vs benchmarks) — the visible path toward the LIVE evidence gate.
    // One row per day, upserted on each cadence-7 scoreboard run.
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS evidence_snapshots (
          day_ms          INTEGER PRIMARY KEY,
          leader          TEXT    NOT NULL,
          dsr             REAL,
          psr             REAL,
          sig_verdict     TEXT    NOT NULL,
          wf_verdict      TEXT    NOT NULL,
          leader_sortino  REAL,
          hold_sortino    REAL,
          passive_sortino REAL,
          sample_days     INTEGER NOT NULL
        );
      `);
    },
  },
];
