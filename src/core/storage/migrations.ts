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
  {
    version: 16,
    name: 'coingecko_research',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS market_history_daily (
          source          TEXT    NOT NULL,
          asset_id        TEXT    NOT NULL,
          day_s           INTEGER NOT NULL,
          open            REAL,
          high            REAL,
          low             REAL,
          close           REAL    NOT NULL,
          market_cap_usd  REAL,
          volume_24h_usd  REAL,
          fetched_at      INTEGER NOT NULL,
          PRIMARY KEY (source, asset_id, day_s)
        );

        CREATE INDEX IF NOT EXISTS idx_market_history_asset_day
          ON market_history_daily (asset_id, day_s);

        CREATE TABLE IF NOT EXISTS global_market_history_daily (
          source          TEXT    NOT NULL,
          day_s           INTEGER NOT NULL,
          market_cap_usd  REAL    NOT NULL,
          volume_24h_usd  REAL,
          fetched_at      INTEGER NOT NULL,
          PRIMARY KEY (source, day_s)
        );

        CREATE TABLE IF NOT EXISTS coingecko_connection (
          singleton_id          INTEGER PRIMARY KEY CHECK (singleton_id = 1),
          connected             INTEGER NOT NULL,
          plan                  TEXT    NOT NULL,
          rate_limit_per_minute INTEGER,
          monthly_credits       INTEGER,
          remaining_credits     INTEGER,
          current_monthly_calls INTEGER,
          maximum_history_years INTEGER,
          checked_at            INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS research_runs (
          id          TEXT    PRIMARY KEY,
          status      TEXT    NOT NULL,
          created_at  INTEGER NOT NULL,
          completed_at INTEGER,
          manifest_json TEXT  NOT NULL,
          result_json   TEXT,
          error         TEXT
        );
      `);
    },
  },
  {
    version: 17,
    name: 'durable_research_jobs',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_jobs (
          id            TEXT    PRIMARY KEY,
          kind          TEXT    NOT NULL CHECK (kind IN ('matrix', 'stress')),
          status        TEXT    NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'cancelled', 'failed')),
          created_at    INTEGER NOT NULL,
          started_at    INTEGER,
          completed_at  INTEGER,
          request_json  TEXT    NOT NULL,
          snapshot_json TEXT,
          progress_json TEXT    NOT NULL,
          result_json   TEXT,
          error         TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_research_jobs_status_created
          ON research_jobs (status, created_at);

        CREATE TABLE IF NOT EXISTS research_job_events (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id      TEXT    NOT NULL,
          at          INTEGER NOT NULL,
          event       TEXT    NOT NULL,
          detail_json TEXT,
          FOREIGN KEY (job_id) REFERENCES research_jobs(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_research_job_events_job_at
          ON research_job_events (job_id, at);
      `);
    },
  },
  {
    version: 18,
    name: 'wallet_scheduler_and_execution_journal',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS wallet_schedule_lease (
          profile_id    TEXT PRIMARY KEY,
          owner_id      TEXT,
          leased_until  INTEGER,
          next_run_at   INTEGER NOT NULL,
          last_run_at   INTEGER,
          state         TEXT NOT NULL,
          error         TEXT
        );

        CREATE TABLE IF NOT EXISTS wallet_risk_state (
          profile_id       TEXT PRIMARY KEY,
          stage            TEXT NOT NULL,
          daily_peak_usd   REAL,
          rolling_peak_usd REAL,
          lifetime_peak_usd REAL,
          hard_stopped     INTEGER NOT NULL DEFAULT 0,
          reason           TEXT,
          updated_at       INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_execution_journal (
          id           TEXT PRIMARY KEY,
          profile_id   TEXT NOT NULL,
          run_id       TEXT NOT NULL,
          at           INTEGER NOT NULL,
          kind         TEXT NOT NULL,
          status       TEXT NOT NULL,
          detail_json  TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_execution_run_kind
          ON wallet_execution_journal (run_id, kind);
        CREATE INDEX IF NOT EXISTS idx_wallet_execution_profile_at
          ON wallet_execution_journal (profile_id, at DESC);

        CREATE TABLE IF NOT EXISTS paper_orders (
          id            TEXT PRIMARY KEY,
          profile_id    TEXT NOT NULL,
          run_id        TEXT NOT NULL,
          asset_id      TEXT NOT NULL,
          side          TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
          quantity      REAL NOT NULL,
          notional_usd  REAL NOT NULL,
          state         TEXT NOT NULL CHECK (state IN ('submitted', 'filled', 'rejected')),
          reason        TEXT,
          created_at    INTEGER NOT NULL,
          updated_at    INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS paper_fills (
          id            TEXT PRIMARY KEY,
          order_id      TEXT NOT NULL,
          profile_id    TEXT NOT NULL,
          filled_at     INTEGER NOT NULL,
          quantity      REAL NOT NULL,
          price_usd     REAL NOT NULL,
          fee_usd       REAL NOT NULL,
          FOREIGN KEY (order_id) REFERENCES paper_orders(id)
        );

        CREATE INDEX IF NOT EXISTS idx_paper_orders_profile_created
          ON paper_orders (profile_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_paper_fills_profile_filled
          ON paper_fills (profile_id, filled_at DESC);
      `);
    },
  },
  {
    version: 19,
    name: 'timestamped_market_bars_v2',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS market_bars_v2 (
          source             TEXT    NOT NULL,
          asset_id           TEXT    NOT NULL,
          provider_asset_id  TEXT    NOT NULL,
          interval           TEXT    NOT NULL,
          start_time_ms      INTEGER NOT NULL,
          end_time_ms        INTEGER NOT NULL,
          open_text          TEXT    NOT NULL,
          high_text          TEXT    NOT NULL,
          low_text           TEXT    NOT NULL,
          close_text         TEXT    NOT NULL,
          volume_text        TEXT,
          is_complete        INTEGER NOT NULL CHECK (is_complete IN (0, 1)),
          quality            TEXT    NOT NULL CHECK (
            quality IN ('reported_ohlc', 'close_only_legacy', 'synthetic_ohlc')
          ),
          retrieved_at_ms    INTEGER NOT NULL,
          PRIMARY KEY (source, asset_id, interval, start_time_ms)
        );

        CREATE INDEX IF NOT EXISTS idx_market_bars_v2_asset_interval_time
          ON market_bars_v2 (asset_id, interval, start_time_ms);
      `);
    },
  },
  {
    version: 20,
    name: 'paper_order_events_and_ledger',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS paper_orders_v2 (
          id                 TEXT PRIMARY KEY,
          profile_id         TEXT NOT NULL,
          run_id             TEXT NOT NULL,
          asset_id           TEXT NOT NULL,
          product_id         TEXT NOT NULL,
          side               TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
          requested_qty_text TEXT NOT NULL,
          requested_usd_text TEXT NOT NULL,
          state              TEXT NOT NULL CHECK (
            state IN ('created', 'accepted', 'partially_filled', 'filled', 'cancelled', 'expired', 'rejected')
          ),
          reason             TEXT,
          created_at         INTEGER NOT NULL,
          updated_at         INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS paper_order_events (
          id          TEXT PRIMARY KEY,
          order_id    TEXT NOT NULL,
          profile_id  TEXT NOT NULL,
          sequence    INTEGER NOT NULL,
          state       TEXT NOT NULL,
          at          INTEGER NOT NULL,
          detail_json TEXT NOT NULL,
          UNIQUE (order_id, sequence),
          FOREIGN KEY (order_id) REFERENCES paper_orders_v2(id)
        );

        CREATE TABLE IF NOT EXISTS paper_fills_v2 (
          id             TEXT PRIMARY KEY,
          order_id       TEXT NOT NULL,
          profile_id     TEXT NOT NULL,
          quantity_text  TEXT NOT NULL,
          price_usd_text TEXT NOT NULL,
          fee_usd_text   TEXT NOT NULL,
          filled_at      INTEGER NOT NULL,
          FOREIGN KEY (order_id) REFERENCES paper_orders_v2(id)
        );

        CREATE TABLE IF NOT EXISTS paper_ledger_entries (
          id              TEXT PRIMARY KEY,
          profile_id      TEXT NOT NULL,
          run_id          TEXT NOT NULL,
          fill_id         TEXT,
          account         TEXT NOT NULL CHECK (account IN ('cash', 'inventory', 'cost', 'opening')),
          asset_id        TEXT,
          amount_usd_text TEXT NOT NULL,
          quantity_text   TEXT,
          at              INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS paper_balances (
          profile_id    TEXT NOT NULL,
          asset_id      TEXT NOT NULL,
          quantity_text TEXT NOT NULL,
          updated_at    INTEGER NOT NULL,
          PRIMARY KEY (profile_id, asset_id)
        );

        CREATE TABLE IF NOT EXISTS paper_product_rules (
          product_id          TEXT PRIMARY KEY,
          base_increment_text TEXT NOT NULL,
          quote_increment_text TEXT NOT NULL,
          base_min_size_text  TEXT NOT NULL,
          quote_min_size_text TEXT NOT NULL,
          source              TEXT NOT NULL,
          retrieved_at        INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_paper_orders_v2_profile_created
          ON paper_orders_v2 (profile_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_paper_order_events_order_sequence
          ON paper_order_events (order_id, sequence);
        CREATE INDEX IF NOT EXISTS idx_paper_ledger_profile_at
          ON paper_ledger_entries (profile_id, at);
      `);
    },
  },
  {
    version: 21,
    name: 'wallet_risk_profiles_and_decision_runs',
    up: (db) => {
      db.exec(`
        DROP INDEX IF EXISTS idx_wallet_execution_run_kind;

        CREATE INDEX IF NOT EXISTS idx_wallet_execution_run_at
          ON wallet_execution_journal (run_id, at);

        CREATE TABLE IF NOT EXISTS wallet_risk_profiles (
          profile_id   TEXT PRIMARY KEY,
          version      TEXT NOT NULL,
          profile_json TEXT NOT NULL,
          updated_at   INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_decision_runs (
          id               TEXT PRIMARY KEY,
          profile_id       TEXT NOT NULL,
          scheduled_for    INTEGER NOT NULL,
          strategy_version TEXT NOT NULL,
          snapshot_hash    TEXT NOT NULL,
          snapshot_json    TEXT NOT NULL,
          status           TEXT NOT NULL CHECK (
            status IN ('prepared', 'applied', 'completed', 'failed')
          ),
          created_at       INTEGER NOT NULL,
          updated_at       INTEGER NOT NULL,
          error            TEXT,
          UNIQUE (profile_id, scheduled_for, strategy_version)
        );

        CREATE INDEX IF NOT EXISTS idx_wallet_decision_profile_scheduled
          ON wallet_decision_runs (profile_id, scheduled_for DESC);
      `);
    },
  },
  {
    version: 22,
    name: 'canonical_asset_registry',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS canonical_assets (
          id          TEXT PRIMARY KEY,
          symbol      TEXT NOT NULL,
          name        TEXT NOT NULL,
          created_at  INTEGER NOT NULL,
          updated_at  INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS asset_provider_mappings (
          provider          TEXT NOT NULL,
          provider_asset_id TEXT NOT NULL,
          canonical_asset_id TEXT NOT NULL,
          status            TEXT NOT NULL CHECK (status IN ('verified', 'ambiguous', 'retired')),
          updated_at        INTEGER NOT NULL,
          PRIMARY KEY (provider, provider_asset_id),
          FOREIGN KEY (canonical_asset_id) REFERENCES canonical_assets(id)
        );

        CREATE TABLE IF NOT EXISTS asset_aliases (
          alias              TEXT NOT NULL,
          canonical_asset_id TEXT NOT NULL,
          source             TEXT NOT NULL,
          updated_at         INTEGER NOT NULL,
          PRIMARY KEY (alias, source),
          FOREIGN KEY (canonical_asset_id) REFERENCES canonical_assets(id)
        );
      `);
    },
  },
  {
    version: 23,
    name: 'staged_coinbase_imports',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS coinbase_import_jobs (
          id                    TEXT PRIMARY KEY,
          profile_id            TEXT NOT NULL,
          status                TEXT NOT NULL CHECK (
            status IN ('staging', 'needs_resolution', 'promoted', 'failed', 'cancelled')
          ),
          cost_basis_method     TEXT NOT NULL,
          started_at            INTEGER NOT NULL,
          completed_at          INTEGER,
          discrepancy_count     INTEGER NOT NULL DEFAULT 0,
          error                 TEXT
        );

        CREATE TABLE IF NOT EXISTS coinbase_import_stage_lots (
          job_id    TEXT NOT NULL,
          row_id    TEXT NOT NULL,
          row_json  TEXT NOT NULL,
          PRIMARY KEY (job_id, row_id),
          FOREIGN KEY (job_id) REFERENCES coinbase_import_jobs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS coinbase_import_stage_disposals (
          job_id    TEXT NOT NULL,
          row_id    TEXT NOT NULL,
          row_json  TEXT NOT NULL,
          PRIMARY KEY (job_id, row_id),
          FOREIGN KEY (job_id) REFERENCES coinbase_import_jobs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS coinbase_import_discrepancies (
          id              TEXT PRIMARY KEY,
          job_id          TEXT NOT NULL,
          currency        TEXT NOT NULL,
          kind            TEXT NOT NULL,
          quantity_text   TEXT NOT NULL,
          resolution      TEXT,
          resolved_at     INTEGER,
          FOREIGN KEY (job_id) REFERENCES coinbase_import_jobs(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_coinbase_import_profile_started
          ON coinbase_import_jobs (profile_id, started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_coinbase_discrepancy_job
          ON coinbase_import_discrepancies (job_id);
      `);
    },
  },
  {
    version: 24,
    name: 'research_job_integrity_metadata',
    up: (db) => {
      db.exec(`
        ALTER TABLE research_jobs ADD COLUMN format_version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE research_jobs ADD COLUMN snapshot_hash TEXT;
        ALTER TABLE research_jobs ADD COLUMN result_hash TEXT;
        ALTER TABLE research_jobs ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE research_jobs ADD COLUMN deadline_at INTEGER;
        ALTER TABLE research_jobs ADD COLUMN error_code TEXT;
      `);
    },
  },
  {
    version: 25,
    name: 'durable_safety_stops_and_coinbase_import_completion',
    up: (db) => {
      db.exec(`
        ALTER TABLE coinbase_import_jobs ADD COLUMN account_page_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE coinbase_import_jobs ADD COLUMN account_row_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE coinbase_import_jobs ADD COLUMN fill_page_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE coinbase_import_jobs ADD COLUMN fill_row_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE coinbase_import_jobs ADD COLUMN completion_state TEXT NOT NULL DEFAULT 'unknown';
        ALTER TABLE coinbase_import_jobs ADD COLUMN dataset_hash TEXT;
        ALTER TABLE coinbase_import_jobs ADD COLUMN failure_reason TEXT;

        CREATE TABLE IF NOT EXISTS wallet_safety_stop_state (
          profile_id             TEXT PRIMARY KEY,
          active                 INTEGER NOT NULL CHECK (active IN (0, 1)),
          kind                   TEXT NOT NULL,
          reason                 TEXT NOT NULL,
          triggered_at           INTEGER NOT NULL,
          acknowledged_at        INTEGER,
          acknowledgement_reason TEXT,
          updated_at             INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS wallet_safety_stop_events (
          id             TEXT PRIMARY KEY,
          profile_id     TEXT NOT NULL,
          action         TEXT NOT NULL CHECK (action IN ('activated', 'acknowledged')),
          kind           TEXT NOT NULL,
          reason         TEXT NOT NULL,
          at             INTEGER NOT NULL,
          run_id         TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_wallet_safety_stop_events_profile_at
          ON wallet_safety_stop_events (profile_id, at DESC);

        INSERT OR IGNORE INTO wallet_safety_stop_state
          (profile_id, active, kind, reason, triggered_at, acknowledged_at,
           acknowledgement_reason, updated_at)
        SELECT
          profile_id, 1, 'legacy_hard_stop',
          COALESCE(NULLIF(reason, ''), 'Preserved from the pre-v25 wallet risk state.'),
          updated_at, NULL, NULL, updated_at
        FROM wallet_risk_state
        WHERE hard_stopped = 1;

        INSERT OR IGNORE INTO wallet_safety_stop_events
          (id, profile_id, action, kind, reason, at, run_id)
        SELECT
          'migration-v25:' || profile_id, profile_id, 'activated', 'legacy_hard_stop',
          COALESCE(NULLIF(reason, ''), 'Preserved from the pre-v25 wallet risk state.'),
          updated_at, NULL
        FROM wallet_risk_state
        WHERE hard_stopped = 1;

        INSERT OR IGNORE INTO wallet_safety_stop_state
          (profile_id, active, kind, reason, triggered_at, acknowledged_at,
           acknowledgement_reason, updated_at)
        SELECT
          'legacy', 1, 'manual_kill',
          'Preserved from the pre-v25 kill switch.', CAST(strftime('%s','now') AS INTEGER) * 1000,
          NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000
        FROM app_settings
        WHERE key = 'kill_switch' AND value = '1';

        INSERT OR IGNORE INTO wallet_safety_stop_events
          (id, profile_id, action, kind, reason, at, run_id)
        SELECT
          'migration-v25:legacy-kill', 'legacy', 'activated', 'manual_kill',
          'Preserved from the pre-v25 kill switch.',
          CAST(strftime('%s','now') AS INTEGER) * 1000, NULL
        FROM app_settings
        WHERE key = 'kill_switch' AND value = '1';
      `);
    },
  },
  {
    version: 26,
    name: 'fill_driven_decimal_paper_execution_v3',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS paper_orders_v3 (
          id                     TEXT PRIMARY KEY,
          profile_id             TEXT NOT NULL,
          run_id                 TEXT NOT NULL,
          product_id             TEXT NOT NULL,
          canonical_asset_id     TEXT NOT NULL,
          side                   TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
          requested_quantity_text TEXT NOT NULL,
          requested_notional_text TEXT NOT NULL,
          state                  TEXT NOT NULL CHECK (
            state IN (
              'proposed', 'risk_approved', 'risk_rejected', 'submission_pending',
              'submitted', 'acknowledged', 'open', 'partially_filled', 'filled',
              'cancel_pending', 'cancelled', 'expired', 'unknown', 'reconciled'
            )
          ),
          product_rule_snapshot_id TEXT NOT NULL,
          decision_snapshot_hash TEXT NOT NULL,
          reason                 TEXT,
          created_at             INTEGER NOT NULL,
          updated_at             INTEGER NOT NULL,
          UNIQUE (profile_id, run_id, product_id, side)
        );

        CREATE TABLE IF NOT EXISTS paper_order_events_v3 (
          id          TEXT PRIMARY KEY,
          order_id    TEXT NOT NULL,
          profile_id  TEXT NOT NULL,
          sequence    INTEGER NOT NULL,
          state       TEXT NOT NULL,
          at          INTEGER NOT NULL,
          detail_json TEXT NOT NULL,
          UNIQUE (order_id, sequence),
          FOREIGN KEY (order_id) REFERENCES paper_orders_v3(id)
        );

        CREATE TABLE IF NOT EXISTS paper_fills_v3 (
          id                    TEXT PRIMARY KEY,
          order_id              TEXT NOT NULL,
          profile_id            TEXT NOT NULL,
          quantity_text         TEXT NOT NULL,
          execution_price_text  TEXT NOT NULL,
          notional_text         TEXT NOT NULL,
          venue_fee_text        TEXT NOT NULL,
          spread_cost_text      TEXT NOT NULL,
          slippage_cost_text    TEXT NOT NULL,
          impact_cost_text      TEXT NOT NULL,
          filled_at             INTEGER NOT NULL,
          market_snapshot_hash  TEXT NOT NULL,
          UNIQUE (order_id, id),
          FOREIGN KEY (order_id) REFERENCES paper_orders_v3(id)
        );

        CREATE TABLE IF NOT EXISTS paper_ledger_entries_v3 (
          id              TEXT PRIMARY KEY,
          profile_id      TEXT NOT NULL,
          run_id          TEXT NOT NULL,
          order_id        TEXT,
          fill_id         TEXT,
          account         TEXT NOT NULL CHECK (
            account IN ('cash', 'asset', 'venue_fee', 'opening', 'reconciliation')
          ),
          asset_id        TEXT,
          amount_usd_text TEXT NOT NULL,
          quantity_text   TEXT NOT NULL,
          at              INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS paper_balances_v3 (
          profile_id      TEXT NOT NULL,
          asset_id        TEXT NOT NULL,
          quantity_text   TEXT NOT NULL,
          updated_at      INTEGER NOT NULL,
          PRIMARY KEY (profile_id, asset_id)
        );

        CREATE TABLE IF NOT EXISTS paper_product_rule_snapshots_v3 (
          id                       TEXT PRIMARY KEY,
          product_id               TEXT NOT NULL,
          product_type             TEXT NOT NULL,
          status                   TEXT NOT NULL,
          trading_disabled         INTEGER NOT NULL CHECK (trading_disabled IN (0, 1)),
          cancel_only              INTEGER NOT NULL CHECK (cancel_only IN (0, 1)),
          limit_only               INTEGER NOT NULL CHECK (limit_only IN (0, 1)),
          post_only                INTEGER NOT NULL CHECK (post_only IN (0, 1)),
          view_only                INTEGER NOT NULL CHECK (view_only IN (0, 1)),
          base_increment_text      TEXT NOT NULL,
          quote_increment_text     TEXT NOT NULL,
          price_increment_text     TEXT NOT NULL,
          base_min_size_text       TEXT NOT NULL,
          base_max_size_text       TEXT,
          quote_min_size_text      TEXT NOT NULL,
          quote_max_size_text      TEXT,
          source                   TEXT NOT NULL,
          retrieved_at             INTEGER NOT NULL,
          response_hash            TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_paper_orders_v3_profile_created
          ON paper_orders_v3 (profile_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_paper_orders_v3_open
          ON paper_orders_v3 (profile_id, state, updated_at);
        CREATE INDEX IF NOT EXISTS idx_paper_order_events_v3_order_sequence
          ON paper_order_events_v3 (order_id, sequence);
        CREATE INDEX IF NOT EXISTS idx_paper_fills_v3_profile_at
          ON paper_fills_v3 (profile_id, filled_at DESC);
        CREATE INDEX IF NOT EXISTS idx_paper_ledger_v3_profile_at
          ON paper_ledger_entries_v3 (profile_id, at);
      `);
    },
  },
  {
    version: 27,
    name: 'canonical_asset_identity_evidence',
    up: (db) => {
      db.exec(`
        ALTER TABLE canonical_assets ADD COLUMN coinbase_currency_id TEXT;
        ALTER TABLE canonical_assets ADD COLUMN coinbase_product_id TEXT;
        ALTER TABLE canonical_assets ADD COLUMN coingecko_id TEXT;
        ALTER TABLE canonical_assets ADD COLUMN platform TEXT;
        ALTER TABLE canonical_assets ADD COLUMN network TEXT;
        ALTER TABLE canonical_assets ADD COLUMN contract_address TEXT;
        ALTER TABLE canonical_assets ADD COLUMN decimals INTEGER;
        ALTER TABLE canonical_assets ADD COLUMN mapping_status TEXT NOT NULL DEFAULT 'unresolved';
        ALTER TABLE canonical_assets ADD COLUMN verification_evidence_json TEXT NOT NULL DEFAULT '{}';

        ALTER TABLE asset_provider_mappings ADD COLUMN platform TEXT;
        ALTER TABLE asset_provider_mappings ADD COLUMN network TEXT;
        ALTER TABLE asset_provider_mappings ADD COLUMN contract_address TEXT;
        ALTER TABLE asset_provider_mappings ADD COLUMN evidence_json TEXT NOT NULL DEFAULT '{}';
        ALTER TABLE asset_provider_mappings ADD COLUMN verified_at INTEGER;

        CREATE TABLE IF NOT EXISTS asset_mapping_events (
          id                 TEXT PRIMARY KEY,
          canonical_asset_id TEXT NOT NULL,
          provider           TEXT NOT NULL,
          provider_asset_id  TEXT NOT NULL,
          action             TEXT NOT NULL,
          status             TEXT NOT NULL,
          evidence_json      TEXT NOT NULL,
          at                 INTEGER NOT NULL,
          FOREIGN KEY (canonical_asset_id) REFERENCES canonical_assets(id)
        );

        CREATE INDEX IF NOT EXISTS idx_asset_mapping_events_asset_at
          ON asset_mapping_events (canonical_asset_id, at DESC);
      `);
    },
  },
  {
    version: 28,
    name: 'append_only_runtime_incidents',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS runtime_incidents (
          id          TEXT PRIMARY KEY,
          profile_id  TEXT NOT NULL,
          run_id      TEXT,
          kind        TEXT NOT NULL CHECK (
            kind IN (
              'stale_data', 'sequence_gap', 'reconciliation', 'scheduler_failure',
              'risk_stop', 'execution_fault', 'provider_invalid', 'worker_failure'
            )
          ),
          severity    TEXT NOT NULL CHECK (severity IN ('warning', 'blocking', 'critical')),
          source      TEXT NOT NULL,
          detail_json TEXT NOT NULL,
          occurred_at INTEGER NOT NULL,
          resolved_at INTEGER,
          resolution  TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_runtime_incidents_profile_at
          ON runtime_incidents (profile_id, occurred_at DESC);
        CREATE INDEX IF NOT EXISTS idx_runtime_incidents_unresolved
          ON runtime_incidents (profile_id, resolved_at, severity);
      `);
    },
  },
];
