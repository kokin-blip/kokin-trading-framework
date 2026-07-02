import { z } from 'zod';

/**
 * kokincrypto configuration schema. Operational settings only — NEVER secrets
 * (any exchange API keys live in the OS keychain, never in config). This holds
 * the startup config plus the seed defaults for the user-editable settings.
 */

/** Cost-basis accounting method for tax-lot disposals. */
export const costBasisMethodSchema = z.enum(['fifo', 'lifo', 'hifo', 'average']);

/** Free data-source preferences. Coinbase is the default primary; CoinGecko backs it up. */
export const dataSourceSchema = z.object({
  /** Use Coinbase as the primary price/candle/catalog source. */
  coinbasePrimary: z.boolean(),
  /** Fall back to CoinGecko's free tier when Coinbase has no data. */
  coinGeckoFallback: z.boolean(),
});

export const configSchema = z.object({
  /** Filesystem path to the local SQLite database. */
  databasePath: z.string().min(1),
  /** Display / accounting currency (USD for v1). */
  baseCurrency: z.string().min(1),
  /** Default cost-basis method for disposals. */
  costBasisMethod: costBasisMethodSchema,
  /** Default allocation drift band (percentage points) that flags a slice for rebalancing. */
  rebalanceBandPct: z.number().positive(),
  /** Free data-source preferences. */
  dataSource: dataSourceSchema,
});

export type DataSourcePrefs = z.infer<typeof dataSourceSchema>;
export type Config = z.infer<typeof configSchema>;
