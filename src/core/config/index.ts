import { readFileSync } from 'node:fs';
import { configSchema, type Config } from './schema';
import { defaultConfig } from './defaults';

export { configSchema, costBasisMethodSchema, dataSourceSchema } from './schema';
export type { Config, DataSourcePrefs } from './schema';
export { defaultConfig } from './defaults';

/** A deeply-optional view of a type — used for partial config from a file. */
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** Inputs for {@link loadConfig} / {@link loadConfigAsync}. */
export interface LoadConfigOptions {
  /** Environment map to read overrides from. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Path to a JSON config file. Falls back to `env.KOKINTRADER_CONFIG`. */
  configFilePath?: string;
}

/** Result of {@link loadConfig}: the resolved config plus provenance notes. */
export interface LoadedConfig {
  config: Config;
  warnings: string[];
}

function readJsonFile(path: string): DeepPartial<Config> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (parsed === null || typeof parsed !== 'object') {
    throw new Error(`Config file at ${path} must contain a JSON object.`);
  }
  return parsed as DeepPartial<Config>;
}

function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const v = value.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return undefined;
}

/**
 * Resolve configuration by overlaying, in increasing priority:
 *   1. built-in defaults,
 *   2. an optional JSON config file,
 *   3. environment variables (`KOKINTRADER_*`).
 *
 * The merged result is validated against {@link configSchema}, so an invalid
 * value throws rather than silently misconfiguring the app.
 */
export function loadConfig(options: LoadConfigOptions = {}): LoadedConfig {
  const env = options.env ?? process.env;
  const warnings: string[] = [];

  const filePath = options.configFilePath ?? env.KOKINTRADER_CONFIG;
  const file: DeepPartial<Config> = filePath ? readJsonFile(filePath) : {};

  const merged: Config = {
    databasePath: env.KOKINTRADER_DB_PATH ?? file.databasePath ?? defaultConfig.databasePath,
    baseCurrency: env.KOKINTRADER_BASE_CURRENCY ?? file.baseCurrency ?? defaultConfig.baseCurrency,
    // Validated against the enum by configSchema.parse below; cast the raw env string.
    costBasisMethod: (env.KOKINTRADER_COST_BASIS_METHOD ??
      file.costBasisMethod ??
      defaultConfig.costBasisMethod) as Config['costBasisMethod'],
    rebalanceBandPct:
      parseNumber(env.KOKINTRADER_REBALANCE_BAND_PCT) ??
      file.rebalanceBandPct ??
      defaultConfig.rebalanceBandPct,
    dataSource: {
      coinbasePrimary:
        parseBoolean(env.KOKINTRADER_COINBASE_PRIMARY) ??
        file.dataSource?.coinbasePrimary ??
        defaultConfig.dataSource.coinbasePrimary,
      coinGeckoFallback:
        parseBoolean(env.KOKINTRADER_COINGECKO_FALLBACK) ??
        file.dataSource?.coinGeckoFallback ??
        defaultConfig.dataSource.coinGeckoFallback,
    },
  };

  return { config: configSchema.parse(merged), warnings };
}

/**
 * Async variant — a thin wrapper today (no startup secrets needed; exchange auth
 * is post-paper and resolves from the keychain at call sites, not here). Kept
 * async so the call sites (and a future authed-Coinbase resolve) don't change.
 */
export function loadConfigAsync(options: LoadConfigOptions = {}): Promise<LoadedConfig> {
  return Promise.resolve(loadConfig(options));
}
