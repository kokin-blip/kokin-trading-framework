import { readFileSync } from 'node:fs';
import { configSchema, type Config } from './schema';
import { defaultConfig, DEFAULT_RPC_URL } from './defaults';

export { configSchema, tradeLimitsSchema, thresholdsSchema } from './schema';
export type { Config, TradeLimits, Thresholds } from './schema';
export { defaultConfig, DEFAULT_RPC_URL } from './defaults';

/** A deeply-optional view of a type — used for partial config from a file. */
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** Inputs for {@link loadConfig}. */
export interface LoadConfigOptions {
  /** Environment map to read overrides from. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * Path to a JSON config file. Falls back to `env.PUMPDECK_CONFIG`. If neither
   * is set, no file is read and defaults + env are used.
   */
  configFilePath?: string;
}

/** Result of {@link loadConfig}: the resolved config plus provenance notes. */
export interface LoadedConfig {
  /** The validated, fully-populated config. */
  config: Config;
  /** Human-readable warnings worth surfacing (e.g. using the public RPC). */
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
 *   1. conservative built-in defaults,
 *   2. an optional JSON config file,
 *   3. environment variables.
 *
 * The merged result is validated against {@link configSchema}, so an invalid
 * value (bad URL, non-positive limit) throws rather than silently misconfiguring
 * the engine.
 */
export function loadConfig(options: LoadConfigOptions = {}): LoadedConfig {
  const env = options.env ?? process.env;
  const warnings: string[] = [];

  const filePath = options.configFilePath ?? env.PUMPDECK_CONFIG;
  const file: DeepPartial<Config> = filePath ? readJsonFile(filePath) : {};

  const merged: Config = {
    rpcUrl: env.PUMPDECK_RPC_URL ?? file.rpcUrl ?? defaultConfig.rpcUrl,
    paperTradingDefault:
      parseBoolean(env.PUMPDECK_PAPER_TRADING) ??
      file.paperTradingDefault ??
      defaultConfig.paperTradingDefault,
    databasePath: env.PUMPDECK_DB_PATH ?? file.databasePath ?? defaultConfig.databasePath,
    tradeLimits: {
      maxSolPerTrade:
        parseNumber(env.PUMPDECK_MAX_SOL_PER_TRADE) ??
        file.tradeLimits?.maxSolPerTrade ??
        defaultConfig.tradeLimits.maxSolPerTrade,
      maxSolPerDay:
        parseNumber(env.PUMPDECK_MAX_SOL_PER_DAY) ??
        file.tradeLimits?.maxSolPerDay ??
        defaultConfig.tradeLimits.maxSolPerDay,
      maxTotalAtRisk:
        parseNumber(env.PUMPDECK_MAX_TOTAL_AT_RISK) ??
        file.tradeLimits?.maxTotalAtRisk ??
        defaultConfig.tradeLimits.maxTotalAtRisk,
    },
    thresholds: {
      holderConcentrationHighPct:
        parseNumber(env.PUMPDECK_HOLDER_CONCENTRATION_HIGH_PCT) ??
        file.thresholds?.holderConcentrationHighPct ??
        defaultConfig.thresholds.holderConcentrationHighPct,
      minLiquiditySol:
        parseNumber(env.PUMPDECK_MIN_LIQUIDITY_SOL) ??
        file.thresholds?.minLiquiditySol ??
        defaultConfig.thresholds.minLiquiditySol,
      riskScoreAvoidAtOrAbove:
        parseNumber(env.PUMPDECK_RISK_SCORE_AVOID_AT_OR_ABOVE) ??
        file.thresholds?.riskScoreAvoidAtOrAbove ??
        defaultConfig.thresholds.riskScoreAvoidAtOrAbove,
    },
  };

  const config = configSchema.parse(merged);

  if (config.rpcUrl === DEFAULT_RPC_URL) {
    warnings.push(
      'Using the public Solana RPC. This is insufficient for production latency/reliability (CLAUDE.md §3); set PUMPDECK_RPC_URL to a low-latency provider.',
    );
  }

  return { config, warnings };
}
