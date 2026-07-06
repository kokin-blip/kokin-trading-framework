/**
 * Reality-check notices — honest, situation-aware disclaimers (CLAUDE.md §1:
 * "surface risk; never promise returns"). Pure.
 *
 * The strategy scoreboard can make automation look like a money printer; these
 * notices say the quiet parts out loud for THIS user's actual situation: a
 * portfolio too small for fees/minimums to leave real profit, an edge that
 * hasn't cleared the statistics bar, concentration, thin history, the paper→
 * live gap, and tax friction. They are advisory only — nothing here blocks or
 * changes execution (the guard layer does that).
 */

export type RealityNoticeKind =
  | 'portfolio_too_small'
  | 'fee_drag'
  | 'edge_unproven'
  | 'short_history'
  | 'concentration'
  | 'paper_vs_live'
  | 'tax_friction';

export type RealityNoticeSeverity = 'warn' | 'info';

export interface RealityNotice {
  kind: RealityNoticeKind;
  severity: RealityNoticeSeverity;
  title: string;
  body: string;
}

export interface RealityCheckInput {
  /** Live value of the REAL portfolio (not the paper wallet), USD. */
  portfolioValueUsd: number;
  /** Guardrail minimum useful trade size, USD (trades below it are skipped). */
  minTradeUsd: number;
  /** Round-trip cost assumption in basis points (fee + spread + slippage). */
  roundTripCostBps: number;
  /** Rebalance cadence in days (cost cadence). */
  rebalanceEveryDays: number;
  /** Largest single-asset weight in the real portfolio, 0–1; null if unknown/empty. */
  topAssetWeight: number | null;
  /** Symbol of that largest asset (display). */
  topAssetSymbol: string | null;
  /** Backtest significance verdict for the leading strategy; null when unknown. */
  significanceVerdict: 'significant' | 'inconclusive' | 'no_edge' | 'insufficient_data' | null;
  /** Tradeable days the scoreboard judged; null when unknown. */
  backtestDays: number | null;
  /** True when auto/paper trading is armed (sharpens the paper-vs-live note). */
  paperArmed: boolean;
}

/**
 * Below this many dollars, a typical rebalance leg (~5% of the book) is under
 * the minimum useful trade, so the strategies literally cannot act.
 */
export function smallPortfolioFloorUsd(minTradeUsd: number): number {
  return minTradeUsd / 0.05;
}

const CONCENTRATION_WARN_WEIGHT = 0.7;
const SHORT_HISTORY_DAYS = 365;

const round = (n: number): number => Math.round(n);

/** Build the notices for the user's current situation, most severe first. */
export function realityCheckNotices(input: RealityCheckInput): RealityNotice[] {
  const notices: RealityNotice[] = [];
  const value = Math.max(0, input.portfolioValueUsd);
  const floor = smallPortfolioFloorUsd(Math.max(1, input.minTradeUsd));

  if (value > 0 && value < floor) {
    notices.push({
      kind: 'portfolio_too_small',
      severity: 'warn',
      title: `At $${round(value)}, no strategy can make real money here yet`,
      body:
        `A typical rebalance trade on this portfolio is under the $${round(input.minTradeUsd)} minimum useful size, ` +
        `so most moves get skipped — and the ones that fire lose ~${(input.roundTripCostBps / 100).toFixed(1)}% to fees/spread each way. ` +
        `Below roughly $${round(floor)}, regular contributions (DCA) grow the account far more than any strategy choice. ` +
        `The paper wallet is still great for learning which strategy you'd trust later.`,
    });
  } else if (value > 0) {
    // Fee drag matters even at healthy sizes: a weekly full-band rebalance costs real bps/yr.
    const eventsPerYear = 365 / Math.max(1, input.rebalanceEveryDays);
    // Assume ~10% of the book turns over per rebalance event (typical for the tactical tracks).
    const estAnnualDragPct = (0.1 * eventsPerYear * input.roundTripCostBps) / 100;
    if (estAnnualDragPct >= 2) {
      notices.push({
        kind: 'fee_drag',
        severity: 'info',
        title: `Trading costs could eat ~${estAnnualDragPct.toFixed(1)}%/yr at this cadence`,
        body:
          `Rebalancing every ${input.rebalanceEveryDays}d at ~${(input.roundTripCostBps / 100).toFixed(1)}% per trade adds up. ` +
          `The backtests charge these costs, but a live edge has to beat them first — slower cadences and the drift band exist to keep this down.`,
      });
    }
  }

  if (input.significanceVerdict && input.significanceVerdict !== 'significant') {
    notices.push({
      kind: 'edge_unproven',
      severity: 'warn',
      title: 'The leading strategy is not yet proven to be a real edge',
      body:
        'The scoreboard leader has not cleared the deflated-Sharpe bar (≥95%), so its lead could still be luck from racing several strategies. ' +
        'That is exactly why live trading stays off: paper results accumulate evidence, they do not promise profit.',
    });
  }

  if (input.backtestDays !== null && input.backtestDays > 0 && input.backtestDays < SHORT_HISTORY_DAYS) {
    notices.push({
      kind: 'short_history',
      severity: 'info',
      title: `Only ${input.backtestDays} days of aligned history for your mix`,
      body:
        'One of your coins has a short Coinbase price history, so every strategy is judged on a window that may not include both a bull and a bear market. ' +
        'Treat the rankings as provisional until the window spans a full cycle.',
    });
  }

  if (
    input.topAssetWeight !== null &&
    input.topAssetWeight >= CONCENTRATION_WARN_WEIGHT &&
    input.topAssetSymbol
  ) {
    notices.push({
      kind: 'concentration',
      severity: 'info',
      title: `${input.topAssetSymbol} is ${Math.round(input.topAssetWeight * 100)}% of your portfolio`,
      body:
        'With one asset dominating, your results are mostly that coin\'s results — diversification and the strategy overlays can only do so much. ' +
        'The Allocation tab\'s risk-parity/HRP suggestions spread risk more evenly if that\'s what you want.',
    });
  }

  if (input.paperArmed) {
    notices.push({
      kind: 'paper_vs_live',
      severity: 'info',
      title: 'Paper fills are estimates — live results would differ',
      body:
        'The simulator charges conservative fees, spread, and slippage, but real orders face real order books, partial fills, and timing gaps. ' +
        'A strategy that wins on paper by less than its cost assumptions might not win live.',
    });
  }

  if (value >= smallPortfolioFloorUsd(Math.max(1, input.minTradeUsd))) {
    notices.push({
      kind: 'tax_friction',
      severity: 'info',
      title: 'Every live sell would be a taxable event',
      body:
        'Tactical strategies trade more than buy-and-hold, and gains on positions held under a year are taxed at the higher short-term rate. ' +
        'What matters is after-tax return — the Tax tab tracks lots and harvestable losses for exactly this reason.',
    });
  }

  // warn before info, stable within each severity.
  return notices.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warn' ? -1 : 1));
}
