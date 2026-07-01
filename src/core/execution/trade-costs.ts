/**
 * Cost-aware execution estimates.
 *
 * This is deliberately conservative and pure: it does not know the venue's exact
 * order book or the user's current fee tier. The point is to keep paper
 * auto-trade and rebalance previews honest about friction before any live
 * execution path exists.
 */

export interface CostableTrade {
  asset?: { id: string; symbol: string };
  assetId?: string;
  symbol?: string;
  side: 'buy' | 'sell';
  amountUsd: number;
}

export interface TradeCostConfig {
  /** Exchange fee in basis points. */
  feeBps: number;
  /** Expected spread cost in basis points. */
  spreadBps: number;
  /** Extra execution/slippage buffer in basis points. */
  slippageBps: number;
  /** Small moves below this are flagged as easy to overtrade. */
  minUsefulTradeUsd: number;
}

export interface TradeCostEstimate {
  assetId: string;
  symbol: string;
  side: 'buy' | 'sell';
  amountUsd: number;
  feeUsd: number;
  spreadUsd: number;
  slippageUsd: number;
  totalCostUsd: number;
  totalCostPct: number;
  warning: string | null;
}

export interface PlanCostEstimate {
  trades: TradeCostEstimate[];
  turnoverUsd: number;
  totalCostUsd: number;
  costPctOfTurnover: number;
  warnings: string[];
}

export const DEFAULT_TRADE_COST_CONFIG: TradeCostConfig = {
  // Conservative blended assumption for Coinbase-style crypto execution.
  feeBps: 60,
  spreadBps: 10,
  slippageBps: 15,
  minUsefulTradeUsd: 25,
};

function bpsToUsd(amountUsd: number, bps: number): number {
  return Math.max(0, amountUsd) * (Math.max(0, bps) / 10_000);
}

export function totalTradeCostBps(config: TradeCostConfig = DEFAULT_TRADE_COST_CONFIG): number {
  return Math.max(0, config.feeBps) + Math.max(0, config.spreadBps) + Math.max(0, config.slippageBps);
}

export function estimateTurnoverCostUsd(
  turnoverUsd: number,
  config: TradeCostConfig = DEFAULT_TRADE_COST_CONFIG,
): number {
  return bpsToUsd(turnoverUsd, totalTradeCostBps(config));
}

function tradeIdentity(trade: CostableTrade): { assetId: string; symbol: string } {
  return {
    assetId: trade.asset?.id ?? trade.assetId ?? trade.symbol ?? 'unknown',
    symbol: trade.asset?.symbol ?? trade.symbol ?? trade.assetId ?? 'UNKNOWN',
  };
}

export function estimateTradeCost(
  trade: CostableTrade,
  config: TradeCostConfig = DEFAULT_TRADE_COST_CONFIG,
): TradeCostEstimate {
  const amountUsd = Math.max(0, trade.amountUsd);
  const feeUsd = bpsToUsd(amountUsd, config.feeBps);
  const spreadUsd = bpsToUsd(amountUsd, config.spreadBps);
  const slippageUsd = bpsToUsd(amountUsd, config.slippageBps);
  const totalCostUsd = feeUsd + spreadUsd + slippageUsd;
  const totalCostPct = amountUsd > 0 ? (totalCostUsd / amountUsd) * 100 : 0;
  const { assetId, symbol } = tradeIdentity(trade);
  const warning =
    amountUsd > 0 && amountUsd < config.minUsefulTradeUsd
      ? `${symbol} move is below the $${config.minUsefulTradeUsd.toFixed(0)} useful-trade floor`
      : null;

  return {
    assetId,
    symbol,
    side: trade.side,
    amountUsd,
    feeUsd,
    spreadUsd,
    slippageUsd,
    totalCostUsd,
    totalCostPct,
    warning,
  };
}

export function estimatePlanCosts(
  trades: CostableTrade[],
  config: TradeCostConfig = DEFAULT_TRADE_COST_CONFIG,
): PlanCostEstimate {
  const estimates = trades.map((trade) => estimateTradeCost(trade, config));
  const turnoverUsd = estimates.reduce((sum, trade) => sum + trade.amountUsd, 0);
  const totalCostUsd = estimates.reduce((sum, trade) => sum + trade.totalCostUsd, 0);
  const costPctOfTurnover = turnoverUsd > 0 ? (totalCostUsd / turnoverUsd) * 100 : 0;

  return {
    trades: estimates,
    turnoverUsd,
    totalCostUsd,
    costPctOfTurnover,
    warnings: estimates.flatMap((trade) => (trade.warning ? [trade.warning] : [])),
  };
}
