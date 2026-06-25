/**
 * Execution — the `TradeAdapter` seam and its implementations.
 *
 * Every execution path (paper, live-API, on-chain) is the SAME interface:
 * `OrderRequest → Trade`. The strategy/decision layers emit {@link Signal}s and
 * never know which adapter is wired in; paper-vs-live is chosen once, at the
 * adapter boundary, and never branched on inside strategy code. Risk limits,
 * the kill switch, and anti-sandwich submission (5.6–5.8) wrap adapters from
 * the outside (BUILD_PLAN 5.1; design notes §1).
 */

import { randomUUID } from 'node:crypto';
import type { OrderRequest, Trade, TradeMode } from '../types/trade';

export {
  computeFill,
  marketStateFromSnapshot,
  DEFAULT_FILL_MODEL,
  PUMP_FUN_DECIMALS,
  type MarketState,
  type FillStatus,
  type FillResult,
} from './fill';

export {
  createPaperTradeAdapter,
  type PaperTradeAdapter,
  type PaperTradeAdapterOptions,
  type MarketResolver,
} from './paper';

export {
  runBacktest,
  loadBacktestTicks,
  type BacktestTick,
  type BacktestOptions,
} from './backtest';

export {
  createGuardedAdapter,
  type GuardedTradeAdapter,
  type GuardOptions,
  type PendingOrder,
  type RejectReason,
} from './guard';

export {
  createProtectedAdapter,
  computeSlippageBps,
  planSubmission,
  DEFAULT_PROTECTION_POLICY,
  type ProtectionPolicy,
  type ProtectedAdapterOptions,
} from './protection';

export {
  createPaperSession,
  DEFAULT_PAPER_EXIT,
  type PaperSession,
  type PaperSessionOptions,
  type ExitPolicy,
} from './session';

export {
  evaluateCircuitBreaker,
  breakerAllowsBuy,
  type BreakerLevel,
  type BreakerEval,
} from './circuit-breaker';

/**
 * One interface for every execution path. An adapter takes a sized
 * {@link OrderRequest} and returns the resulting {@link Trade} record — paper
 * adapters simulate the fill, live adapters submit it. Always async: live
 * paths do network/RPC I/O, and paper paths share the signature so callers are
 * agnostic to which is wired in.
 */
export interface TradeAdapter {
  /** Whether trades from this adapter are simulated (`paper`) or real (`live`). */
  readonly mode: TradeMode;
  /** Execute one order, producing its trade record. */
  execute(order: OrderRequest): Promise<Trade>;
}

/** Construction options for {@link createNoopTradeAdapter}. */
export interface NoopTradeAdapterOptions {
  /** Injectable clock (unix ms) for deterministic tests; defaults to `Date.now`. */
  now?: () => number;
  /** Injectable id generator for deterministic tests; defaults to `randomUUID`. */
  generateId?: () => string;
}

/**
 * A no-op adapter: it touches nothing and commits no funds, but faithfully
 * round-trips an {@link OrderRequest} into a `dry_run` {@link Trade}. It is the
 * reference implementation that proves the {@link TradeAdapter} contract
 * (BUILD_PLAN 5.1 AC) and a safe default before a real fill model exists.
 */
export function createNoopTradeAdapter(opts: NoopTradeAdapterOptions = {}): TradeAdapter {
  const now = opts.now ?? Date.now;
  const generateId = opts.generateId ?? randomUUID;
  return {
    mode: 'paper',
    execute(order: OrderRequest): Promise<Trade> {
      const trade: Trade = {
        id: generateId(),
        mode: 'paper',
        side: order.side,
        mint: order.mint,
        amountSol: order.amountSol,
        // No fill model yet — a no-op cannot know tokens received on a buy.
        tokenAmount: order.tokenAmount ?? '0',
        feeSol: 0,
        status: 'dry_run',
        ...(order.signalId !== undefined ? { signalId: order.signalId } : {}),
        createdAt: now(),
      };
      return Promise.resolve(trade);
    },
  };
}
