/**
 * Protective submission layer — anti-sandwich (BUILD_PLAN 5.7, CLAUDE.md §6A).
 *
 * Wraps all **live** execution so that every live trade goes out defensively:
 * slippage is **computed per trade** from live market state (never a static
 * default), submission prefers Jito `dontfront` / a private relay, and routing
 * avoids known-malicious validators. The app's users are MEV *prey*, not
 * predators — this layer exists to stop their own orders from being sandwiched.
 *
 * It is a {@link TradeAdapter} decorator that sits between the risk guard (5.6)
 * and the live adapter (5.8): it computes a {@link SubmissionPlan}, attaches it
 * to the order, and delegates. Paper / backtest never use it. If the market is
 * unpriced it **fails safe and refuses** — submitting live without a computed
 * slippage would violate the "never static" rule.
 */

import { randomUUID } from 'node:crypto';
import type { OrderRequest, Trade, SubmissionPlan } from '../types/trade';
import type { MarketState } from './fill';
import type { TradeAdapter } from './index';
import type { MarketResolver } from './paper';

/** Tunables for the protective layer. */
export interface ProtectionPolicy {
  /** Force private-relay-only submission (the config flag, §6A). */
  privateRelayOnly: boolean;
  /** Lower clamp on computed slippage (bps). */
  minSlippageBps: number;
  /** Upper clamp on computed slippage (bps) — a hard ceiling against bad fills. */
  maxSlippageBps: number;
  /** Multiplier applied to this order's price impact when sizing slippage. */
  impactMultiplier: number;
  /** Flat latency/volatility buffer added to slippage (bps). */
  bufferBps: number;
  /** Known-malicious validator identities to avoid routing through. */
  maliciousLeaders: string[];
}

/** Conservative defaults; callers override `privateRelayOnly` from config. */
export const DEFAULT_PROTECTION_POLICY: ProtectionPolicy = {
  privateRelayOnly: false,
  minSlippageBps: 50, // 0.5% floor — never submit with zero tolerance
  maxSlippageBps: 500, // 5% ceiling — refuse to chase a runaway price
  impactMultiplier: 1.5,
  bufferBps: 50,
  maliciousLeaders: [],
};

/** Adverse price impact (%) this order would cause against the pool (cf. 5.2). */
function priceImpactPct(order: OrderRequest, market: MarketState): number {
  const x = market.liquiditySol;
  const p = market.fillPriceSol ?? market.spotPriceSol;
  if (!(x > 0) || !(p > 0)) return 0;
  if (order.side === 'buy') {
    return (order.amountSol / x) * 100; // dx/x
  }
  if (order.tokenAmount === undefined) return 0;
  const y = x / p;
  const dt = Number(order.tokenAmount) / 10 ** market.decimals;
  if (!(dt > 0)) return 0;
  return (dt / (y + dt)) * 100; // dt/(y+dt)
}

/**
 * Compute the per-trade slippage tolerance (bps) from live market state. Scales
 * with this order's price impact plus a buffer, clamped to the policy's bounds —
 * so it is always derived, never a fixed number.
 */
export function computeSlippageBps(
  order: OrderRequest,
  market: MarketState,
  policy: ProtectionPolicy = DEFAULT_PROTECTION_POLICY,
): number {
  const impactBps = priceImpactPct(order, market) * 100; // 1% = 100 bps
  const raw = Math.round(impactBps * policy.impactMultiplier + policy.bufferBps);
  return Math.min(policy.maxSlippageBps, Math.max(policy.minSlippageBps, raw));
}

/** Build the full defensive submission plan for one order. */
export function planSubmission(
  order: OrderRequest,
  market: MarketState,
  policy: ProtectionPolicy = DEFAULT_PROTECTION_POLICY,
): SubmissionPlan {
  return {
    slippageBps: computeSlippageBps(order, market, policy),
    relay: policy.privateRelayOnly ? 'private' : 'jito',
    dontFront: true, // always — never let our own tx be front-run
    avoidLeaders: [...policy.maliciousLeaders],
  };
}

export interface ProtectedAdapterOptions {
  /** The live adapter to protect. */
  inner: TradeAdapter;
  /** Current market state per mint — slippage is sized from it. */
  getMarket: MarketResolver;
  /** Policy; defaults to {@link DEFAULT_PROTECTION_POLICY}. */
  policy?: ProtectionPolicy;
  /** Injectable clock (unix ms); defaults to `Date.now`. */
  now?: () => number;
  /** Injectable id generator; defaults to `randomUUID`. */
  generateId?: () => string;
  /** Notified when an order is refused because it cannot be protected. */
  onBlocked?: (order: OrderRequest, detail: string) => void;
}

/**
 * Wrap a live adapter so every order is submitted with a computed
 * {@link SubmissionPlan}. Refuses (fails safe) when the mint is unpriced, since
 * a live order must never go out without a per-trade slippage.
 */
export function createProtectedAdapter(opts: ProtectedAdapterOptions): TradeAdapter {
  const { inner, getMarket, onBlocked } = opts;
  const policy = opts.policy ?? DEFAULT_PROTECTION_POLICY;
  const now = opts.now ?? Date.now;
  const generateId = opts.generateId ?? randomUUID;

  function execute(order: OrderRequest): Promise<Trade> {
    const market = getMarket(order.mint);
    if (market === null) {
      onBlocked?.(order, 'no live market data — cannot compute slippage; refusing to submit unprotected');
      return Promise.resolve({
        id: generateId(),
        mode: inner.mode,
        side: order.side,
        mint: order.mint,
        amountSol: order.amountSol,
        tokenAmount: '0',
        feeSol: 0,
        status: 'failed',
        ...(order.signalId !== undefined ? { signalId: order.signalId } : {}),
        createdAt: now(),
      });
    }
    const protection = planSubmission(order, market, policy);
    return inner.execute({ ...order, protection });
  }

  return { mode: inner.mode, execute };
}
