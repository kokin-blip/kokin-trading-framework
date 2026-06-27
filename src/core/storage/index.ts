import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { migrations as defaultMigrations, type Migration } from './migrations';
import type { TokenSnapshot, RiskReport, TokenProgram, TokenSource } from '../types';
import type { Signal } from '../types/signal';
import type { Trade } from '../types/trade';
import type { SimAccount, SimPosition, SimMode, EquityPoint } from '../types/simulation';
import type { TrackedWallet, WalletCategory, WalletHit, WalletTradeSide } from '../types/wallet';
import type {
  AllocationPolicy,
  AssetRef,
  CostBasisMethod,
  Disposal,
  TaxLot,
} from '../types';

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
  db.prepare(
    `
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
  `,
  ).run({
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
  db.prepare(
    `
    INSERT OR IGNORE INTO risk_reports (mint, score, tier, sources, checks, computed_at)
    VALUES (@mint, @score, @tier, @sources, @checks, @computed_at)
  `,
  ).run({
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
  db.prepare(
    `
    INSERT OR IGNORE INTO token_history
      (mint, observed_at, price_sol, market_cap_sol, liquidity_sol, risk_score)
    VALUES (@mint, @observed_at, @price_sol, @market_cap_sol, @liquidity_sol, @risk_score)
  `,
  ).run({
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

/**
 * Insert one {@link Trade} into the shared `trades` table, optionally linked to a
 * paper {@link SimAccount} via `accountId`. INSERT OR IGNORE keeps it idempotent
 * on the trade's id.
 */
export function insertTrade(trade: Trade, db: Db, accountId: string | null = null): void {
  db.prepare(
    `
    INSERT OR IGNORE INTO trades
      (id, mode, side, mint, amount_sol, token_amount, fee_sol, status, tx_signature, signal_id, account_id, created_at)
    VALUES (@id, @mode, @side, @mint, @amount_sol, @token_amount, @fee_sol, @status, @tx_signature, @signal_id, @account_id, @created_at)
  `,
  ).run({
    id: trade.id,
    mode: trade.mode,
    side: trade.side,
    mint: trade.mint,
    amount_sol: trade.amountSol,
    token_amount: trade.tokenAmount,
    fee_sol: trade.feeSol,
    status: trade.status,
    tx_signature: trade.txSignature ?? null,
    signal_id: trade.signalId ?? null,
    account_id: accountId,
    created_at: trade.createdAt,
  });
}

/**
 * Persist a {@link SimAccount} — its row, full position set, equity curve, and
 * trade log — in one transaction. Positions are replaced wholesale (the account
 * is the source of truth); equity points and trades are append-only (idempotent).
 */
export function saveSimAccount(account: SimAccount, db: Db, now = Date.now()): void {
  const save = db.transaction(() => {
    db.prepare(
      `
      INSERT INTO sim_accounts
        (id, mode, starting_balance_sol, cash_sol, realized_pnl_sol, unrealized_pnl_sol, updated_at)
      VALUES (@id, @mode, @starting, @cash, @realized, @unrealized, @updated)
      ON CONFLICT (id) DO UPDATE SET
        cash_sol           = excluded.cash_sol,
        realized_pnl_sol   = excluded.realized_pnl_sol,
        unrealized_pnl_sol = excluded.unrealized_pnl_sol,
        updated_at         = excluded.updated_at
    `,
    ).run({
      id: account.id,
      mode: account.mode,
      starting: account.startingBalanceSol,
      cash: account.cashSol,
      realized: account.realizedPnlSol,
      unrealized: account.unrealizedPnlSol,
      updated: now,
    });

    db.prepare('DELETE FROM sim_positions WHERE account_id = ?').run(account.id);
    const posStmt = db.prepare(`
      INSERT INTO sim_positions (account_id, mint, token_amount, avg_entry_sol, decimals)
      VALUES (@account_id, @mint, @token_amount, @avg_entry_sol, @decimals)
    `);
    for (const p of account.positions) {
      posStmt.run({
        account_id: account.id,
        mint: p.mint,
        token_amount: p.tokenAmount,
        avg_entry_sol: p.avgEntrySol,
        decimals: p.decimals,
      });
    }

    const eqStmt = db.prepare(
      'INSERT OR IGNORE INTO sim_equity (account_id, t, equity_sol) VALUES (?, ?, ?)',
    );
    for (const e of account.equityCurve) {
      eqStmt.run(account.id, e.t, e.equitySol);
    }

    for (const t of account.trades) {
      insertTrade(t, db, account.id);
    }
  });
  save();
}

/** Load a persisted {@link SimAccount} by id, or `null` if there is none. */
export function loadSimAccount(id: string, db: Db): SimAccount | null {
  const row = db
    .prepare(
      `SELECT mode, starting_balance_sol, cash_sol, realized_pnl_sol, unrealized_pnl_sol
       FROM sim_accounts WHERE id = ?`,
    )
    .get(id) as
    | {
        mode: string;
        starting_balance_sol: number;
        cash_sol: number;
        realized_pnl_sol: number;
        unrealized_pnl_sol: number;
      }
    | undefined;
  if (row === undefined) return null;

  const positions = (
    db
      .prepare(
        'SELECT mint, token_amount, avg_entry_sol, decimals FROM sim_positions WHERE account_id = ? ORDER BY mint',
      )
      .all(id) as { mint: string; token_amount: string; avg_entry_sol: number; decimals: number }[]
  ).map<SimPosition>((p) => ({
    mint: p.mint,
    tokenAmount: p.token_amount,
    avgEntrySol: p.avg_entry_sol,
    decimals: p.decimals,
  }));

  const equityCurve = (
    db.prepare('SELECT t, equity_sol FROM sim_equity WHERE account_id = ? ORDER BY t').all(id) as {
      t: number;
      equity_sol: number;
    }[]
  ).map<EquityPoint>((e) => ({ t: e.t, equitySol: e.equity_sol }));

  const trades = (
    db
      .prepare(
        `SELECT id, mode, side, mint, amount_sol, token_amount, fee_sol, status, tx_signature, signal_id, created_at
         FROM trades WHERE account_id = ? ORDER BY created_at`,
      )
      .all(id) as {
      id: string;
      mode: string;
      side: string;
      mint: string;
      amount_sol: number;
      token_amount: string;
      fee_sol: number;
      status: string;
      tx_signature: string | null;
      signal_id: string | null;
      created_at: number;
    }[]
  ).map<Trade>((t) => ({
    id: t.id,
    mode: t.mode as Trade['mode'],
    side: t.side as Trade['side'],
    mint: t.mint,
    amountSol: t.amount_sol,
    tokenAmount: t.token_amount,
    feeSol: t.fee_sol,
    status: t.status as Trade['status'],
    ...(t.tx_signature !== null ? { txSignature: t.tx_signature } : {}),
    ...(t.signal_id !== null ? { signalId: t.signal_id } : {}),
    createdAt: t.created_at,
  }));

  return {
    id,
    mode: row.mode as SimMode,
    startingBalanceSol: row.starting_balance_sol,
    cashSol: row.cash_sol,
    positions,
    realizedPnlSol: row.realized_pnl_sol,
    unrealizedPnlSol: row.unrealized_pnl_sol,
    trades,
    equityCurve,
  };
}

/** Reconstruct the latest persisted {@link TokenSnapshot} for a mint, or `null`. */
export function getTokenSnapshot(mint: string, db: Db): TokenSnapshot | null {
  const r = db
    .prepare(
      `SELECT mint, name, symbol, created_at, observed_at, price_sol, market_cap_sol,
              liquidity_sol, total_supply, deployer_wallet, mint_authority,
              freeze_authority, token_program, risky_extensions, source
       FROM tokens WHERE mint = ?`,
    )
    .get(mint) as
    | {
        mint: string;
        name: string;
        symbol: string;
        created_at: number;
        observed_at: number;
        price_sol: number | null;
        market_cap_sol: number | null;
        liquidity_sol: number | null;
        total_supply: string;
        deployer_wallet: string | null;
        mint_authority: string | null;
        freeze_authority: string | null;
        token_program: string | null;
        risky_extensions: string | null;
        source: string;
      }
    | undefined;
  if (r === undefined) return null;
  return {
    mint: r.mint,
    name: r.name,
    symbol: r.symbol,
    createdAt: r.created_at,
    observedAt: r.observed_at,
    priceSol: r.price_sol,
    marketCapSol: r.market_cap_sol,
    liquiditySol: r.liquidity_sol,
    totalSupply: r.total_supply,
    deployerWallet: r.deployer_wallet,
    mintAuthority: r.mint_authority,
    freezeAuthority: r.freeze_authority,
    tokenProgram: (r.token_program ?? 'token') as TokenProgram,
    riskyExtensions: r.risky_extensions ? (JSON.parse(r.risky_extensions) as string[]) : [],
    source: r.source as TokenSource,
  };
}

// ---------------------------------------------------------------------------
// Tracked wallets ("famous person" watchlist) — migration 6
// ---------------------------------------------------------------------------

/**
 * Insert or update a {@link TrackedWallet}. Keyed on `address`; on conflict the
 * label/category/twitter/notes are refreshed but the original `added_at` is
 * preserved.
 */
export function upsertTrackedWallet(wallet: TrackedWallet, db: Db): void {
  db.prepare(
    `
    INSERT INTO tracked_wallets (address, label, category, twitter, notes, added_at)
    VALUES (@address, @label, @category, @twitter, @notes, @added_at)
    ON CONFLICT (address) DO UPDATE SET
      label    = excluded.label,
      category = excluded.category,
      twitter  = excluded.twitter,
      notes    = excluded.notes
  `,
  ).run({
    address: wallet.address,
    label: wallet.label,
    category: wallet.category,
    twitter: wallet.twitter,
    notes: wallet.notes,
    added_at: wallet.addedAt,
  });
}

/** Every tracked wallet, newest-added first. */
export function listTrackedWallets(db: Db): TrackedWallet[] {
  const rows = db
    .prepare(
      `SELECT address, label, category, twitter, notes, added_at
       FROM tracked_wallets ORDER BY added_at DESC`,
    )
    .all() as {
    address: string;
    label: string;
    category: string;
    twitter: string | null;
    notes: string | null;
    added_at: number;
  }[];

  return rows.map((r) => ({
    address: r.address,
    label: r.label,
    category: r.category as WalletCategory,
    twitter: r.twitter,
    notes: r.notes,
    addedAt: r.added_at,
  }));
}

/** Remove a tracked wallet by address. Recorded hits are left intact (history). */
export function removeTrackedWallet(address: string, db: Db): void {
  db.prepare('DELETE FROM tracked_wallets WHERE address = ?').run(address);
}

/** Persist one {@link WalletHit}. Idempotent on its id. */
export function insertWalletHit(hit: WalletHit, db: Db): void {
  db.prepare(
    `
    INSERT OR IGNORE INTO wallet_hits
      (id, address, label, mint, token_name, token_symbol, side, amount_sol,
       token_amount, market_cap_sol, tx_signature, at)
    VALUES (@id, @address, @label, @mint, @token_name, @token_symbol, @side,
       @amount_sol, @token_amount, @market_cap_sol, @tx_signature, @at)
  `,
  ).run({
    id: hit.id,
    address: hit.address,
    label: hit.label,
    mint: hit.mint,
    token_name: hit.tokenName,
    token_symbol: hit.tokenSymbol,
    side: hit.side,
    amount_sol: hit.amountSol,
    token_amount: hit.tokenAmount,
    market_cap_sol: hit.marketCapSol,
    tx_signature: hit.txSignature,
    at: hit.at,
  });
}

/** The most-recent `limit` wallet hits, newest-first. */
export function getRecentWalletHits(db: Db, limit = 100): WalletHit[] {
  const rows = db
    .prepare(
      `SELECT id, address, label, mint, token_name, token_symbol, side, amount_sol,
              token_amount, market_cap_sol, tx_signature, at
       FROM wallet_hits ORDER BY at DESC LIMIT ?`,
    )
    .all(limit) as {
    id: string;
    address: string;
    label: string;
    mint: string;
    token_name: string | null;
    token_symbol: string | null;
    side: string;
    amount_sol: number;
    token_amount: number | null;
    market_cap_sol: number | null;
    tx_signature: string | null;
    at: number;
  }[];

  return rows.map((r) => ({
    id: r.id,
    address: r.address,
    label: r.label,
    mint: r.mint,
    tokenName: r.token_name,
    tokenSymbol: r.token_symbol,
    side: r.side as WalletTradeSide,
    amountSol: r.amount_sol,
    tokenAmount: r.token_amount,
    marketCapSol: r.market_cap_sol,
    txSignature: r.tx_signature,
    at: r.at,
  }));
}

/**
 * All recorded wallet hits, oldest-first — the input to the wallet-performance
 * ledger (chronological order so average-cost netting is correct).
 */
export function getAllWalletHits(db: Db): WalletHit[] {
  const rows = db
    .prepare(
      `SELECT id, address, label, mint, token_name, token_symbol, side, amount_sol,
              token_amount, market_cap_sol, tx_signature, at
       FROM wallet_hits ORDER BY at ASC`,
    )
    .all() as {
    id: string;
    address: string;
    label: string;
    mint: string;
    token_name: string | null;
    token_symbol: string | null;
    side: string;
    amount_sol: number;
    token_amount: number | null;
    market_cap_sol: number | null;
    tx_signature: string | null;
    at: number;
  }[];

  return rows.map((r) => ({
    id: r.id,
    address: r.address,
    label: r.label,
    mint: r.mint,
    tokenName: r.token_name,
    tokenSymbol: r.token_symbol,
    side: r.side as WalletTradeSide,
    amountSol: r.amount_sol,
    tokenAmount: r.token_amount,
    marketCapSol: r.market_cap_sol,
    txSignature: r.tx_signature,
    at: r.at,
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

  return rows.reverse().map((r) => ({
    observedAt: r.observed_at,
    priceSol: r.price_sol,
    marketCapSol: r.market_cap_sol,
    liquiditySol: r.liquidity_sol,
    riskScore: r.risk_score,
  }));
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
  /** CoinGecko id (stable identity). */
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

interface DisposalRow extends AssetCols {
  id: string;
  quantity: number;
  proceeds_usd: number;
  cost_basis_usd: number;
  realized_pnl_usd: number;
  long_term: number;
  disposed_at: number;
  method: string;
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
});

/** Record a realized {@link Disposal}. Idempotent on its id (INSERT OR IGNORE). */
export function insertDisposal(d: Disposal, db: Db): void {
  db.prepare(
    `INSERT OR IGNORE INTO disposals
       (id, asset_id, asset_symbol, asset_name, coinbase_product_id, coingecko_id,
        quantity, proceeds_usd, cost_basis_usd, realized_pnl_usd, long_term, disposed_at, method)
     VALUES
       (@id, @asset_id, @asset_symbol, @asset_name, @coinbase_product_id, @coingecko_id,
        @quantity, @proceeds_usd, @cost_basis_usd, @realized_pnl_usd, @long_term, @disposed_at, @method)`,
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
  });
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
