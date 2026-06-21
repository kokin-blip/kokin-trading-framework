/**
 * Risk-limit enforcement (BUILD_PLAN 5.6).
 *
 * A {@link TradeAdapter} decorator that wraps ANY inner adapter (paper or live)
 * and enforces hard limits before an order can reach it: a per-trade cap, a
 * rolling-24h spend cap, a total-at-risk cap, and a global kill switch. It also
 * adds an **approval mode** (design notes §6): `auto` executes immediately,
 * `semi_auto` queues entries for confirmation while letting exits through, and
 * `manual` queues everything. Because it is itself a `TradeAdapter`, the rest of
 * the system is unaware it is there — the 5.1 seam is preserved.
 *
 * Caps apply to **buys only** (they commit capital); sells reduce risk and pass
 * the SOL caps freely. The kill switch, by contrast, halts *everything* — by
 * design (AC: "kill switch halts everything"), which means an engaged kill switch
 * also blocks exits, so engage it deliberately.
 */

import { randomUUID } from 'node:crypto';
import type { OrderRequest, Trade } from '../types/trade';
import type { TradeLimits, ApprovalMode } from '../config/schema';
import type { TradeAdapter } from './index';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Why the guard refused an order. */
export type RejectReason = 'kill_switch' | 'per_trade_cap' | 'per_day_cap' | 'total_at_risk_cap';

/** An order held back for human approval (`semi_auto` / `manual`). */
export interface PendingOrder {
  id: string;
  order: OrderRequest;
  createdAt: number;
}

/** A {@link TradeAdapter} that enforces risk limits and an approval workflow. */
export interface GuardedTradeAdapter extends TradeAdapter {
  /** Orders currently awaiting approval. */
  pending(): PendingOrder[];
  /** Approve a pending order by id — re-checks limits, then executes it. */
  approve(id: string): Promise<Trade>;
  /** Drop a pending order by id without executing (no-op if unknown). */
  reject(id: string): void;
  /** Engage the global kill switch — every subsequent order is refused. */
  engageKillSwitch(): void;
  /** Release the kill switch. */
  releaseKillSwitch(): void;
  /** Whether the kill switch is currently engaged. */
  isKilled(): boolean;
}

export interface GuardOptions {
  /** The adapter to protect (e.g. a `PaperTradeAdapter` or a live adapter). */
  inner: TradeAdapter;
  /** Hard SOL caps. */
  limits: TradeLimits;
  /** Confirmation policy. */
  approvalMode: ApprovalMode;
  /**
   * Current SOL at risk across open positions (e.g. `costBasisSol(account)`).
   * When omitted, the total-at-risk cap is not enforced.
   */
  getAtRiskSol?: () => number;
  /** Injectable clock (unix ms); defaults to `Date.now`. */
  now?: () => number;
  /** Injectable id generator; defaults to `randomUUID`. */
  generateId?: () => string;
  /** Notified when an order is refused by a cap or the kill switch. */
  onReject?: (order: OrderRequest, reason: RejectReason, detail: string) => void;
  /** Notified when an order is queued for approval. */
  onPending?: (pending: PendingOrder) => void;
}

interface Refusal {
  reason: RejectReason;
  detail: string;
}

export function createGuardedAdapter(opts: GuardOptions): GuardedTradeAdapter {
  const { inner, limits, approvalMode, getAtRiskSol, onReject, onPending } = opts;
  const now = opts.now ?? Date.now;
  const generateId = opts.generateId ?? randomUUID;

  let killed = false;
  const pendingOrders: PendingOrder[] = [];
  // Rolling log of executed buys, for the per-day spend cap.
  const buyLog: { t: number; amountSol: number }[] = [];

  function daySpent(at: number): number {
    return buyLog.reduce((sum, b) => (b.t > at - DAY_MS ? sum + b.amountSol : sum), 0);
  }

  /** Check the SOL caps for a buy. Returns a refusal or null. Sells always pass. */
  function checkCaps(order: OrderRequest, at: number): Refusal | null {
    if (order.side !== 'buy') return null;
    if (order.amountSol > limits.maxSolPerTrade) {
      return {
        reason: 'per_trade_cap',
        detail: `${order.amountSol} SOL exceeds the per-trade cap of ${limits.maxSolPerTrade} SOL`,
      };
    }
    const spent = daySpent(at);
    if (spent + order.amountSol > limits.maxSolPerDay) {
      return {
        reason: 'per_day_cap',
        detail: `${(spent + order.amountSol).toFixed(4)} SOL would exceed the daily cap of ${limits.maxSolPerDay} SOL (already spent ${spent.toFixed(4)})`,
      };
    }
    if (getAtRiskSol !== undefined) {
      const atRisk = getAtRiskSol();
      if (atRisk + order.amountSol > limits.maxTotalAtRisk) {
        return {
          reason: 'total_at_risk_cap',
          detail: `${(atRisk + order.amountSol).toFixed(4)} SOL would exceed the total-at-risk cap of ${limits.maxTotalAtRisk} SOL (currently ${atRisk.toFixed(4)})`,
        };
      }
    }
    return null;
  }

  function refusedTrade(order: OrderRequest, at: number): Trade {
    return {
      id: generateId(),
      mode: inner.mode,
      side: order.side,
      mint: order.mint,
      amountSol: order.amountSol,
      tokenAmount: '0',
      feeSol: 0,
      status: 'failed',
      ...(order.signalId !== undefined ? { signalId: order.signalId } : {}),
      createdAt: at,
    };
  }

  function needsApproval(order: OrderRequest): boolean {
    if (approvalMode === 'auto') return false;
    if (approvalMode === 'manual') return true;
    return order.side === 'buy'; // semi_auto: gate entries, let exits through
  }

  /** Run the inner adapter and record a successful buy against the day cap. */
  async function passThrough(order: OrderRequest, at: number): Promise<Trade> {
    const trade = await inner.execute(order);
    if (order.side === 'buy' && trade.status !== 'failed') {
      buyLog.push({ t: at, amountSol: order.amountSol });
    }
    return trade;
  }

  function execute(order: OrderRequest): Promise<Trade> {
    const at = now();
    if (killed) {
      onReject?.(order, 'kill_switch', 'kill switch engaged — all execution halted');
      return Promise.resolve(refusedTrade(order, at));
    }
    if (needsApproval(order)) {
      const entry: PendingOrder = { id: generateId(), order, createdAt: at };
      pendingOrders.push(entry);
      onPending?.(entry);
      return Promise.resolve({
        id: entry.id,
        mode: inner.mode,
        side: order.side,
        mint: order.mint,
        amountSol: order.amountSol,
        tokenAmount: '0',
        feeSol: 0,
        status: 'pending',
        ...(order.signalId !== undefined ? { signalId: order.signalId } : {}),
        createdAt: at,
      });
    }
    const refusal = checkCaps(order, at);
    if (refusal !== null) {
      onReject?.(order, refusal.reason, refusal.detail);
      return Promise.resolve(refusedTrade(order, at));
    }
    return passThrough(order, at);
  }

  async function approve(id: string): Promise<Trade> {
    const index = pendingOrders.findIndex((p) => p.id === id);
    if (index === -1) throw new Error(`No pending order with id ${id}`);
    const [entry] = pendingOrders.splice(index, 1);
    const order = (entry as PendingOrder).order;
    const at = now();
    if (killed) {
      onReject?.(order, 'kill_switch', 'kill switch engaged — all execution halted');
      return refusedTrade(order, at);
    }
    const refusal = checkCaps(order, at);
    if (refusal !== null) {
      onReject?.(order, refusal.reason, refusal.detail);
      return refusedTrade(order, at);
    }
    return passThrough(order, at);
  }

  function reject(id: string): void {
    const index = pendingOrders.findIndex((p) => p.id === id);
    if (index !== -1) pendingOrders.splice(index, 1);
  }

  return {
    mode: inner.mode,
    execute,
    approve,
    reject,
    pending: () => pendingOrders.map((p) => ({ ...p })),
    engageKillSwitch: () => {
      killed = true;
    },
    releaseKillSwitch: () => {
      killed = false;
    },
    isKilled: () => killed,
  };
}
