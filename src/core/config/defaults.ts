import type { Config } from './schema';

/**
 * Safe, free-by-default configuration. Coinbase-primary market data (keyless),
 * USD accounting, FIFO cost basis, a 5pp rebalance band. These also seed the
 * user-editable settings on first run.
 */
export const defaultConfig: Config = {
  // Keep the original DB path so the app rename does not strand local data.
  databasePath: './data/kokintrader.db',
  baseCurrency: 'USD',
  costBasisMethod: 'fifo',
  rebalanceBandPct: 5,
  dataSource: { coinbasePrimary: true, coinGeckoFallback: true },
};
