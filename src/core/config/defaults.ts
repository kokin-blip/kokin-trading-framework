import type { Config } from './schema';

/**
 * Conservative, safe-by-default configuration (CLAUDE.md §6). Trade limits are
 * deliberately tiny and paper trading is on.
 *
 * The default RPC is the public mainnet endpoint — fine for local experiments
 * but INSUFFICIENT for production latency/reliability. Supply a low-latency
 * provider via PUMPDECK_RPC_URL (§3); the loader warns when this default is used.
 */
export const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com';
export const DEFAULT_FEED_URL = 'wss://pumpportal.fun/api/data';

export const defaultConfig: Config = {
  rpcUrl: DEFAULT_RPC_URL,
  feedUrl: DEFAULT_FEED_URL,
  paperTradingDefault: true,
  databasePath: './data/kokintrader.db',
  tradeLimits: {
    maxSolPerTrade: 0.1,
    maxSolPerDay: 1,
    maxTotalAtRisk: 2,
  },
  // Safe-by-default: entries need confirmation, exits are automatic (§6).
  approvalMode: 'semi_auto',
  // Default to Jito dontfront (still private-ish); flip on to force private relay only.
  privateRelayOnly: false,
  thresholds: {
    holderConcentrationHighPct: 35,
    minLiquiditySol: 5,
    riskScoreAvoidAtOrAbove: 70,
    // Buy-quality gates: selective by default — a buy needs a genuinely low
    // score, real liquidity depth, and a positive catalyst, not just "not a rug".
    riskScoreBuyAtOrBelow: 15,
    minLiquiditySolForBuy: 30,
    requireBuyCatalyst: true,
    // Demand confirmation: only buy launches showing early momentum + net buying,
    // never ones already fading. This is the strategy's actual entry edge.
    requireMomentumForBuy: true,
    minPriceChangePctM5: 0,
  },
};
