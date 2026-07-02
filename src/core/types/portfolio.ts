/**
 * kokintrader — v1 portfolio data model (THE single source of truth).
 *
 * A long-term, Coinbase-centric portfolio & allocation tool. Slow cadence
 * (minutes → daily), USD-denominated, no edge/timing claims in the default path.
 *
 * Three layers:
 *   1. Stored ledger  — `TaxLot` / `Disposal`: lot-accurate cost basis. Source of truth.
 *   2. Derived views  — `Holding` / `Allocation` / `RebalancePlan`: computed from
 *                       lots + live prices, never stored independently.
 *   3. Forward seams  — `PriceSource` / `AccountSource` / `AssetCatalog` /
 *                       `ExecutionIntent` / `Executor`: interfaces defined now so
 *                       v2 (rules + execution) is additive, not a rewrite.
 *
 * Discipline (CLAUDE.md §2): `core` never imports a concrete provider or an
 * Electron/React symbol — adapters are constructed in the shell and injected.
 */

// ─── Asset identity ──────────────────────────────────────────────────────────

/**
 * A reference to one Coinbase-vetted asset.
 *
 * The universe IS the set of coins Coinbase has vetted (hundreds, via Coinbase
 * `/products`) — surfaced by search + pagination, never all at once. Coinbase is
 * canonical (it is the price + trade venue); CoinGecko is an optional fallback
 * for pricing/metadata when a coin isn't conveniently on Coinbase.
 */
export interface AssetRef {
  /** Canonical id = the Coinbase base currency, e.g. `'BTC'`. Unique in-universe. */
  id: string;
  /** Ticker for display, e.g. `'BTC'` (usually equal to `id`). */
  symbol: string;
  /** Human name, e.g. `'Bitcoin'`. */
  name: string;
  /** Coinbase product for spot price + trading, e.g. `'BTC-USD'`. `null` if not on Coinbase. */
  coinbaseProductId: string | null;
  /** CoinGecko id for fallback pricing / metadata, e.g. `'bitcoin'`. `null` if unmapped. */
  coingeckoId: string | null;
}

// ─── Layer 1: stored ledger (source of truth) ────────────────────────────────

/** Cost-basis accounting method used to match disposals against open lots. */
export type CostBasisMethod = 'fifo' | 'lifo' | 'hifo' | 'average';

/** How a lot entered the book — drives trust + auto-sync. */
export type AcquisitionSource = 'coinbase' | 'manual' | 'onchain';

/**
 * One acquisition of an asset — the atom of cost basis and tax.
 *
 * A position is the sum of its open lots; disposals consume lots by the chosen
 * method. SINGLE SOURCE OF TRUTH for quantity + cost; `Holding` is derived from it.
 */
export interface TaxLot {
  id: string;
  asset: AssetRef;
  /** Units acquired. */
  quantity: number;
  /** Units still open (`<= quantity`); reduced as disposals consume the lot. */
  remaining: number;
  /** Total USD paid, fees included. */
  costUsd: number;
  /** Unix ms — starts the holding-period clock (long- vs short-term). */
  acquiredAt: number;
  source: AcquisitionSource;
  /** Provider fill id (e.g. Coinbase) for idempotent sync; `null` for manual entries. */
  externalId: string | null;
}

/** A realized disposal (sale / transfer-out) matched against lots — the tax event. */
export interface Disposal {
  id: string;
  asset: AssetRef;
  quantity: number;
  /** Proceeds net of fees. */
  proceedsUsd: number;
  /** Cost basis from the consumed lots. */
  costBasisUsd: number;
  /** `proceedsUsd − costBasisUsd`. */
  realizedPnlUsd: number;
  /** True when the consumed lots were held > 1 year. */
  longTerm: boolean;
  disposedAt: number;
  method: CostBasisMethod;
  /** Where the disposal came from — `manual` entry or a synced source (e.g. `coinbase`). */
  source: AcquisitionSource;
}

// ─── Layer 2: derived views (computed from lots + prices) ─────────────────────

/** Per-asset aggregate: open quantity, blended cost, live value + P&L. */
export interface Holding {
  asset: AssetRef;
  /** Σ open-lot `remaining`. */
  quantity: number;
  /** Σ open cost ÷ quantity. */
  avgCostUsd: number;
  /** Live spot; `null` when unpriced. */
  priceUsd: number | null;
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
  unrealizedPnlPct: number | null;
}

/** One row of the allocation view. */
export interface AllocationSlice {
  asset: AssetRef;
  valueUsd: number;
  /** Actual weight, 0–1 of total value. */
  actualWeight: number;
  /** Target weight, 0–1; `null` if untargeted. */
  targetWeight: number | null;
  /** `(actual − target) × 100`, in percentage points; `null` if untargeted. */
  driftPct: number | null;
}

export interface Allocation {
  slices: AllocationSlice[];
  totalValueUsd: number;
  asOf: number;
}

/** A user-defined target mix (weights ~sum to 1). */
export interface AllocationPolicy {
  targets: { assetId: string; weight: number }[];
  /** Absolute drift (pp) that flags a slice for rebalancing. */
  rebalanceBandPct: number;
}

/**
 * PROPOSED trades to move actual → target.
 *
 * v1 only computes this — an estimate, never executed (`estimateOnly` is the
 * invariant). v2 is what turns these into `ExecutionIntent`s.
 */
export interface RebalancePlan {
  trades: RebalanceTrade[];
  /** Σ |amountUsd|. */
  turnoverUsd: number;
  /** Worst drift (pp) that triggered the plan. */
  maxDriftPct: number;
  asOf: number;
  /** v1 invariant — no execution ever happens off a RebalancePlan. */
  estimateOnly: true;
}

export interface RebalanceTrade {
  asset: AssetRef;
  side: 'buy' | 'sell';
  amountUsd: number;
  /** Quantity at the reference price. */
  estimatedQty: number;
  /** Human reason, e.g. `"overweight +6.2pp vs 25% target"`. */
  reason: string;
}

// ─── Layer 3: forward seams (defined now so v2/v3 are additive) ───────────────

/** One OHLC candle (USD). */
export interface Candle {
  /** Unix ms of the candle open. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** PRICE adapter — Coinbase primary, CoinGecko fallback, behind one shape. */
export interface PriceSource {
  readonly name: string;
  /** Spot USD by canonical `AssetRef.id`. */
  spot(ids: string[]): Promise<Record<string, number>>;
  /** Optional history; `tf` is an adapter-defined timeframe token. */
  candles?(id: string, tf: string): Promise<Candle[]>;
}

/**
 * ACCOUNT adapter — where holdings come from.
 *
 * `manual` ships in v1; `coinbase` (authed real balances + fills) and a future
 * `onchain` reader implement the SAME interface, so adding them is additive.
 */
export interface AccountSource {
  readonly name: string;
  readonly kind: AcquisitionSource;
  /** Idempotent via `TaxLot.externalId`; a manual source returns `[]`. */
  syncLots(): Promise<TaxLot[]>;
}

/**
 * ASSET UNIVERSE — every Coinbase-vetted coin, surfaced by search + pagination
 * (never all at once). Coinbase `/products` is the primary catalog; CoinGecko
 * enriches / falls back. Ships in v1 — it's how the user picks what to track.
 */
export interface AssetCatalog {
  readonly name: string;
  search(query: string, limit?: number): Promise<AssetRef[]>;
  page(offset: number, limit: number): Promise<AssetRef[]>;
}

/**
 * EXECUTION seam — v1 produces only `RebalancePlan` (estimateOnly) and never
 * calls this. v2's rules turn a plan into intents; an `Executor` (paper →
 * Coinbase Advanced Trade) fulfils them, ALWAYS behind the kept guard + kill-switch.
 */
export interface ExecutionIntent {
  asset: AssetRef;
  side: 'buy' | 'sell';
  amountUsd: number;
  origin: 'manual' | 'rule' | 'rebalance';
  /** Optional reference spot for assets that are not already in holdings. */
  referencePriceUsd?: number;
  /** Human-readable trigger carried into audit logs, e.g. allocation drift. */
  reason?: string;
  /**
   * Execution cadence the ALGORITHM chose (v2). `passive` = limit/maker;
   * `fast` = market/taker reaction on a major. v1 only ever emits `passive`;
   * fast-mode fires only when the algorithm decides it's warranted.
   */
  urgency: 'passive' | 'standard' | 'fast';
}

export interface Executor {
  readonly mode: 'paper' | 'live';
  /** A sell yields a `Disposal`; a buy yields a new `TaxLot`. */
  execute(intent: ExecutionIntent): Promise<Disposal | TaxLot>;
}
