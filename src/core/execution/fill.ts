/**
 * Realistic fill model (BUILD_PLAN 5.2) — the trust-critical piece.
 *
 * Given an intended {@link OrderRequest} and live market state, compute how the
 * order would REALLY fill: the price impact of *your own size* against the
 * actual pool, the route commission plus the priority-fee / Jito tip, simulated
 * latency (price as of when the order would land, not when it was decided), and
 * partial-or-failed fills on thin markets. The bias is deliberately PESSIMISTIC
 * — an optimistic paper trader manufactures false confidence (CLAUDE.md §5/§6).
 *
 * ## Market model — constant-product AMM
 * pump.fun curves and PumpSwap/Raydium pools are modeled as a constant-product
 * pool `x · y = k`, where `x` is the SOL-side reserve ({@link MarketState.liquiditySol},
 * = DexScreener `liquidity.quote`) and `y = x / price` is the token reserve.
 * This is an approximation (real curves use virtual reserves) but a conservative
 * one. For a buy of `dx` SOL the average fill price is `spot · (1 + dx/x)`, so
 * the size-driven price impact is `dx/x`; for a sell of `dt` tokens the impact
 * is `dt/(y + dt)`. Both grow with order size — exactly the effect a naive
 * single-quote fill misses.
 *
 * ## Units (single source of truth)
 *  - prices are SOL per **whole** token;
 *  - `liquiditySol` is the SOL reserve (whole SOL);
 *  - {@link OrderRequest.tokenAmount} and {@link FillResult.tokenAmount} are RAW
 *    integer strings (base units); convert with {@link MarketState.decimals};
 *  - all `*Pct` values are PERCENT numbers (`0.25` = 0.25%, `10` = 10%).
 */

import type { OrderRequest, TradeSide } from '../types/trade';
import type { FillModel } from '../types/simulation';
import type { TokenSnapshot } from '../types/token';

/**
 * Live market state a fill is computed against. The caller derives this from a
 * {@link TokenSnapshot} (plus the mint's decimals) — the fill engine stays pure.
 */
export interface MarketState {
  /** Spot price (SOL per whole token) at decision time. */
  spotPriceSol: number;
  /** SOL-side pool reserve — drives price impact (DexScreener `liquidity.quote`). */
  liquiditySol: number;
  /** Mint decimals, to convert between whole tokens and raw base units. */
  decimals: number;
  /**
   * Price (SOL/token) at decision time + {@link FillModel.latencyMs}, i.e. when
   * the order would actually land. Defaults to {@link spotPriceSol} when no
   * finer data exists (e.g. backtest at snapshot granularity). Supplying a worse
   * price here is how latency adversely shifts the fill.
   */
  fillPriceSol?: number;
}

/**
 * Decimals for a pump.fun mint. Every pump.fun token uses 6, so this is the safe
 * default when a snapshot does not carry its own decimals (TokenSnapshot has no
 * decimals field yet — callers with on-chain mint info should pass it explicitly).
 */
export const PUMP_FUN_DECIMALS = 6;

/**
 * Build a {@link MarketState} from a live {@link TokenSnapshot}, or `null` when
 * the snapshot lacks the price/liquidity a fill needs. `fillPriceSol` defaults to
 * spot — callers modeling latency can override it.
 */
export function marketStateFromSnapshot(
  snapshot: TokenSnapshot,
  decimals = PUMP_FUN_DECIMALS,
): MarketState | null {
  if (snapshot.priceSol === null || snapshot.liquiditySol === null) return null;
  return { spotPriceSol: snapshot.priceSol, liquiditySol: snapshot.liquiditySol, decimals };
}

/** Outcome of a simulated fill. */
export type FillStatus = 'filled' | 'partial' | 'failed';

/** What the {@link computeFill} produced — an intermediate the adapter turns into a `Trade`. */
export interface FillResult {
  /** Whether the order filled fully, partially (size-capped), or not at all. */
  status: FillStatus;
  /** Buy or sell. */
  side: TradeSide;
  /** Tokens received (buy) or sold (sell), as a RAW integer string (0 when failed). */
  tokenAmount: string;
  /** SOL that moved on the curve, excluding fees (0 when failed). */
  notionalSol: number;
  /** Average executed price, SOL per whole token (0 when failed). */
  avgPriceSol: number;
  /** Adverse size-driven price impact of THIS order, percent (>= 0). */
  priceImpactPct: number;
  /** Total fees in SOL: commission + priority / Jito tip (0 when failed). */
  feeSol: number;
  /** Signed change to wallet cash: negative on a buy, positive on a sell. */
  cashFlowSol: number;
  /** Why the fill was partial or failed; null on a clean full fill. */
  reason: string | null;
}

/**
 * Pessimistic-but-reasonable defaults. `commissionPct` matches the ~0.25%
 * PumpSwap/AMM route fee called out in BUILD_PLAN 5.2; tune per venue.
 */
export const DEFAULT_FILL_MODEL: FillModel = {
  commissionPct: 0.25,
  priorityFeeSol: 0.001,
  latencyMs: 1500,
  maxPriceImpactPct: 10,
  failOnThinLiquidity: false,
};

const FAILED = (side: TradeSide, reason: string): FillResult => ({
  status: 'failed',
  side,
  tokenAmount: '0',
  notionalSol: 0,
  avgPriceSol: 0,
  priceImpactPct: 0,
  feeSol: 0,
  cashFlowSol: 0,
  reason,
});

/** Convert a whole-token amount to a raw integer string, truncating sub-unit dust. */
function toRaw(whole: number, decimals: number): string {
  return BigInt(Math.floor(whole * 10 ** decimals)).toString();
}

/** Convert a raw integer string to a whole-token number. */
function toWhole(raw: string, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

/**
 * Compute a realistic fill for one order against the given market and model.
 * Pure: a function of its inputs only. Never throws on bad market data — it
 * returns a `failed` {@link FillResult} (degrade safe, like the rest of core).
 */
export function computeFill(
  order: OrderRequest,
  market: MarketState,
  model: FillModel = DEFAULT_FILL_MODEL,
): FillResult {
  const x = market.liquiditySol;
  const price = market.fillPriceSol ?? market.spotPriceSol;

  if (!(x > 0) || !(price > 0)) {
    return FAILED(order.side, 'no live price / liquidity for this market');
  }

  const m = model.maxPriceImpactPct / 100; // impact cap as a fraction
  const commissionFrac = model.commissionPct / 100;

  if (order.side === 'buy') {
    const budget = order.amountSol;
    if (!(budget > model.priorityFeeSol)) {
      return FAILED('buy', `budget ${budget} SOL does not cover the priority fee ${model.priorityFeeSol} SOL`);
    }
    // Reserve the fixed priority fee, then split the rest into curve spend + commission.
    let curveSpend = (budget - model.priorityFeeSol) / (1 + commissionFrac);
    let impactFrac = curveSpend / x; // avg-price impact = dx/x
    let status: FillStatus = 'filled';
    let reason: string | null = null;

    if (impactFrac > m) {
      if (model.failOnThinLiquidity) {
        return FAILED('buy', `price impact ${(impactFrac * 100).toFixed(2)}% exceeds cap ${model.maxPriceImpactPct}%`);
      }
      // Partial: shrink the order to the largest size that stays at the cap.
      curveSpend = x * m;
      impactFrac = m;
      status = 'partial';
      reason = `size capped at ${model.maxPriceImpactPct}% price impact`;
    }

    const avgPriceSol = price * (1 + curveSpend / x);
    const tokensWhole = curveSpend / avgPriceSol;
    const commission = curveSpend * commissionFrac;
    const feeSol = commission + model.priorityFeeSol;

    return {
      status,
      side: 'buy',
      tokenAmount: toRaw(tokensWhole, market.decimals),
      notionalSol: curveSpend,
      avgPriceSol,
      priceImpactPct: impactFrac * 100,
      feeSol,
      cashFlowSol: -(curveSpend + feeSol),
      reason,
    };
  }

  // ---- sell ----
  if (order.tokenAmount === undefined) {
    return FAILED('sell', 'sell order is missing tokenAmount');
  }
  const y = x / price; // token reserve (whole)
  let dt = toWhole(order.tokenAmount, market.decimals);
  if (!(dt > 0)) return FAILED('sell', 'sell amount is zero');

  let impactFrac = dt / (y + dt);
  let status: FillStatus = 'filled';
  let reason: string | null = null;

  if (impactFrac > m) {
    if (model.failOnThinLiquidity) {
      return FAILED('sell', `price impact ${(impactFrac * 100).toFixed(2)}% exceeds cap ${model.maxPriceImpactPct}%`);
    }
    // Largest dt with dt/(y+dt) = m  =>  dt = m·y/(1−m).
    dt = (m * y) / (1 - m);
    impactFrac = m;
    status = 'partial';
    reason = `size capped at ${model.maxPriceImpactPct}% price impact`;
  }

  const solOut = (x * dt) / (y + dt); // constant-product proceeds
  const avgPriceSol = solOut / dt;
  const commission = solOut * commissionFrac;
  const feeSol = commission + model.priorityFeeSol;

  return {
    status,
    side: 'sell',
    tokenAmount: toRaw(dt, market.decimals),
    notionalSol: solOut,
    avgPriceSol,
    priceImpactPct: impactFrac * 100,
    feeSol,
    cashFlowSol: solOut - feeSol,
    reason,
  };
}
