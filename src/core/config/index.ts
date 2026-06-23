import { readFileSync } from 'node:fs';
import { configSchema, type Config, type ApprovalMode } from './schema';
import { defaultConfig, DEFAULT_RPC_URL } from './defaults';
import { createKeytarStore, type SecretStore } from '../secrets';

export { configSchema, tradeLimitsSchema, thresholdsSchema, approvalModeSchema } from './schema';
export type { Config, TradeLimits, ApprovalMode, Thresholds } from './schema';
export { defaultConfig, DEFAULT_RPC_URL } from './defaults';

/** A deeply-optional view of a type — used for partial config from a file. */
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

/** Inputs for {@link loadConfig} and {@link loadConfigAsync}. */
export interface LoadConfigOptions {
  /** Environment map to read overrides from. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * Path to a JSON config file. Falls back to `env.PUMPDECK_CONFIG`. If neither
   * is set, no file is read and defaults + env are used.
   */
  configFilePath?: string;
  /**
   * Secret store for keychain reads. Defaults to the OS keychain via keytar.
   * Inject {@link createMemoryStore} in tests to avoid real keychain access.
   * Only used by {@link loadConfigAsync}.
   */
  secretStore?: SecretStore;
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
    feedUrl: env.PUMPDECK_FEED_URL ?? file.feedUrl ?? defaultConfig.feedUrl,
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
    // Validated against the enum by configSchema.parse below; cast the raw env string.
    approvalMode: (env.PUMPDECK_APPROVAL_MODE ??
      file.approvalMode ??
      defaultConfig.approvalMode) as ApprovalMode,
    privateRelayOnly:
      parseBoolean(env.PUMPDECK_PRIVATE_RELAY_ONLY) ??
      file.privateRelayOnly ??
      defaultConfig.privateRelayOnly,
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
      riskScoreBuyAtOrBelow:
        parseNumber(env.PUMPDECK_RISK_SCORE_BUY_AT_OR_BELOW) ??
        file.thresholds?.riskScoreBuyAtOrBelow ??
        defaultConfig.thresholds.riskScoreBuyAtOrBelow,
      minLiquiditySolForBuy:
        parseNumber(env.PUMPDECK_MIN_LIQUIDITY_SOL_FOR_BUY) ??
        file.thresholds?.minLiquiditySolForBuy ??
        defaultConfig.thresholds.minLiquiditySolForBuy,
      requireBuyCatalyst:
        parseBoolean(env.PUMPDECK_REQUIRE_BUY_CATALYST) ??
        file.thresholds?.requireBuyCatalyst ??
        defaultConfig.thresholds.requireBuyCatalyst,
      requireMomentumForBuy:
        parseBoolean(env.PUMPDECK_REQUIRE_MOMENTUM_FOR_BUY) ??
        file.thresholds?.requireMomentumForBuy ??
        defaultConfig.thresholds.requireMomentumForBuy,
      minPriceChangePctM5:
        parseNumber(env.PUMPDECK_MIN_PRICE_CHANGE_PCT_M5) ??
        file.thresholds?.minPriceChangePctM5 ??
        defaultConfig.thresholds.minPriceChangePctM5,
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

/**
 * Async variant of {@link loadConfig} that resolves the RPC URL from the OS
 * keychain first (highest priority), then falls back to the env var, then the
 * config file, then the built-in default. All other fields behave identically
 * to the synchronous version.
 *
 * Resolution order for rpcUrl:
 *   1. keychain `rpc-url` secret
 *   2. PUMPDECK_RPC_URL env var
 *   3. config file `rpcUrl`
 *   4. built-in default (public RPC — triggers warning)
 */
export async function loadConfigAsync(options: LoadConfigOptions = {}): Promise<LoadedConfig> {
  const store = options.secretStore ?? createKeytarStore();

  let keychainRpcUrl: string | null = null;
  try {
    keychainRpcUrl = await store.get('rpc-url');
  } catch {
    // Keychain unavailable (e.g. CI without a keychain daemon) — fall through.
  }

  const env = options.env ?? process.env;
  const envRpcUrl = env.PUMPDECK_RPC_URL;

  // Build a synthetic env that injects the keychain value at the highest priority
  // without mutating the caller's env object.
  const effectiveEnv: NodeJS.ProcessEnv =
    keychainRpcUrl !== null
      ? { ...env, PUMPDECK_RPC_URL: keychainRpcUrl }
      : env;

  // Suppress the public-RPC warning if the keychain value was used and it IS
  // the default URL (edge case: someone stored the default — still warn them).
  const result = loadConfig({ ...options, env: effectiveEnv });

  // If the keychain provided the URL, note its provenance in warnings removal:
  // filter out the public-RPC warning only when keychain provided a non-default URL.
  if (keychainRpcUrl !== null && keychainRpcUrl !== DEFAULT_RPC_URL) {
    result.warnings = result.warnings.filter((w) => !w.includes('public Solana RPC'));
  }

  // Surface a deprecation nudge if still using env var instead of keychain.
  if (keychainRpcUrl === null && envRpcUrl !== undefined && envRpcUrl !== DEFAULT_RPC_URL) {
    result.warnings.push(
      'RPC URL is set via PUMPDECK_RPC_URL env var. Run `pnpm cli setup` to move it to the OS keychain for better security.',
    );
  }

  return result;
}
