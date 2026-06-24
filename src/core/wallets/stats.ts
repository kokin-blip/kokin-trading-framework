/**
 * Wallet performance ledger — turns a tracked wallet's observed trades into a
 * realized-P&L scorecard so the dashboard can rank wallets by who actually wins
 * (BUILD_PLAN A1; the watchlist's whole point is finding smart money to follow).
 *
 * Pure and derived: it replays the recorded {@link WalletHit}s (the source of
 * truth) through average-cost position netting — the same accounting shape as
 * {@link SimAccount}, minus fees we can't observe for someone else's trade.
 *
 * ## "Since tracked" is the honest window
 * The on-chain watcher is forward-only (it seeds a wallet's cursor on first sight
 * and emits nothing for prior history), so these stats cover trades observed
 * *after* a wallet was added — not its lifetime. A sell of a mint we never saw
 * bought has no cost basis here, so it's counted as activity but never as a
 * win/loss (we can't price a round-trip we only saw half of). The UI labels this
 * accordingly.
 */

import type { WalletHit } from '../types/wallet';

/** A tracked wallet's realized-trading scorecard over the observed window. */
export interface WalletPerformance {
  /** Wallet address (stable identity). */
  address: string;
  /** Display label (denormalized from the wallet/hits). */
  label: string;
  /** Realized P&L in SOL from closed round-trips (sells matched to a known buy). */
  realizedPnlSol: number;
  /** Sells that reduced a position with known cost basis — the scored round-trips. */
  closedSells: number;
  /** Closed sells that realized a positive P&L. */
  wins: number;
  /** wins / closedSells, in [0,1]; 0 when there are no closed sells yet. */
  winRate: number;
  /** Observed buys. */
  buyCount: number;
  /** Observed sells. */
  sellCount: number;
  /** Mints still held (a buy not yet fully sold within the observed window). */
  openPositions: number;
  /** Total SOL the wallet spent on observed buys. */
  investedSol: number;
  /** Unix ms of the wallet's most recent observed trade, or null. */
  lastTradeAt: number | null;
}

interface OpenPosition {
  /** Whole tokens still held. */
  tokens: number;
  /** SOL cost basis of the tokens still held. */
  costSol: number;
}

const EPS = 1e-12;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Minimum scored round-trips before a wallet counts as "proven" either way. */
export const COPY_MIN_SAMPLE = 3;

/** Whether (and how big) to mirror a tracked wallet's buy — the selectivity call. */
export interface CopyDecision {
  /** Mirror this wallet's BUY? (Sells are always honoured to exit a held copy.) */
  copy: boolean;
  /** 0.1–1 size conviction for the copy buy, consumed by conviction sizing. */
  conviction: number;
  /** Human note for the signal reason. */
  note: string;
}

/**
 * Decide whether to copy a tracked wallet's buy, from its realized track record
 * (research: the copy edge goes to systematic wallet selection — most copiers
 * lose by mirroring unproven or losing wallets):
 *  - too few scored round-trips → mirror at a small *probe* size (we don't know yet);
 *  - enough sample but a losing record (net-negative P&L or < 40% win) → SKIP;
 *  - a proven winner → mirror, sized up by win-rate + realized P&L.
 * Pure: a function of the wallet's {@link WalletPerformance} only.
 */
export function copyDecision(perf: WalletPerformance): CopyDecision {
  const { closedSells, winRate, realizedPnlSol } = perf;

  if (closedSells < COPY_MIN_SAMPLE) {
    return {
      copy: true,
      conviction: 0.25,
      note: `unproven (${closedSells} round-trips) — probe size`,
    };
  }
  if (realizedPnlSol <= 0 || winRate < 0.4) {
    return {
      copy: false,
      conviction: 0,
      note: `losing record (${Math.round(winRate * 100)}% win, ${realizedPnlSol.toFixed(2)} SOL over ${closedSells})`,
    };
  }
  // Proven winner — size by quality: win rate (0.4→0.9 maps 0→1) + a saturating
  // realized-P&L score (caps at +10 SOL), floored so a winner always commits.
  const winScore = clamp01((winRate - 0.4) / 0.5);
  const pnlScore = clamp01(realizedPnlSol / 10);
  const conviction = clamp01(0.4 + 0.4 * winScore + 0.2 * pnlScore);
  return {
    copy: true,
    conviction: Math.max(conviction, 0.1),
    note: `proven: ${Math.round(winRate * 100)}% win over ${closedSells}, +${realizedPnlSol.toFixed(2)} SOL`,
  };
}

function emptyPerformance(address: string, label: string): WalletPerformance {
  return {
    address,
    label,
    realizedPnlSol: 0,
    closedSells: 0,
    wins: 0,
    winRate: 0,
    buyCount: 0,
    sellCount: 0,
    openPositions: 0,
    investedSol: 0,
    lastTradeAt: null,
  };
}

/**
 * Compute one wallet's performance from its hits. `hits` may be in any order and
 * may include other wallets' hits — only those matching `address` are used, and
 * they're sorted chronologically internally so netting is correct.
 */
export function computeWalletStats(
  address: string,
  label: string,
  hits: WalletHit[],
): WalletPerformance {
  const mine = hits.filter((h) => h.address === address).sort((a, b) => a.at - b.at);
  const perf = emptyPerformance(address, label);
  const positions = new Map<string, OpenPosition>();

  for (const h of mine) {
    perf.lastTradeAt = h.at;
    const tokens = h.tokenAmount;

    if (h.side === 'buy') {
      perf.buyCount += 1;
      perf.investedSol += h.amountSol;
      // Without a token amount we can't track basis per token; count it but skip netting.
      if (tokens !== null && tokens > EPS) {
        const pos = positions.get(h.mint) ?? { tokens: 0, costSol: 0 };
        pos.tokens += tokens;
        pos.costSol += h.amountSol;
        positions.set(h.mint, pos);
      }
      continue;
    }

    // sell
    perf.sellCount += 1;
    const pos = positions.get(h.mint);
    // A sell of something we never saw bought (or with no token amount) can't be
    // scored as a round-trip — it's activity, not a win or a loss.
    if (!pos || pos.tokens <= EPS || tokens === null || tokens <= EPS) continue;

    const soldTokens = Math.min(tokens, pos.tokens);
    const avgCost = pos.costSol / pos.tokens;
    const costRemoved = avgCost * soldTokens;
    // Scale proceeds if the wallet sold more than we'd recorded as held.
    const proceeds = h.amountSol * (soldTokens / tokens);
    const realized = proceeds - costRemoved;

    perf.realizedPnlSol += realized;
    perf.closedSells += 1;
    if (realized > 0) perf.wins += 1;

    pos.tokens -= soldTokens;
    pos.costSol -= costRemoved;
    if (pos.tokens <= EPS) positions.delete(h.mint);
  }

  perf.openPositions = positions.size;
  perf.winRate = perf.closedSells > 0 ? perf.wins / perf.closedSells : 0;
  return perf;
}

/**
 * Build a smart-money leaderboard: one {@link WalletPerformance} per
 * `(address,label)` pair, ranked by realized P&L descending (then win-rate, then
 * fewer open positions). Wallets with no observed trades sort to the bottom with
 * a zeroed scorecard so the watchlist is always fully represented.
 */
export function rankWallets(
  wallets: { address: string; label: string }[],
  hits: WalletHit[],
): WalletPerformance[] {
  return wallets
    .map((w) => computeWalletStats(w.address, w.label, hits))
    .sort(
      (a, b) =>
        b.realizedPnlSol - a.realizedPnlSol ||
        b.winRate - a.winRate ||
        a.openPositions - b.openPositions,
    );
}
