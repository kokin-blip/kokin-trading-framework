import { loadConfig } from '../core/config';
import { createRpcClient, type TokenHolder } from '../core/rpc';
import { createDexScreenerEnricher, fetchTokenSnapshot } from '../core/ingestion';
import { assessRisk, createRugCheckClient } from '../core/risk';
import type { RiskReport, TokenSnapshot } from '../core/types';

/** Inputs for {@link analyze} (overrides, mostly for tests). */
export interface AnalyzeDeps {
  /** Override the RPC URL (defaults to the loaded config). */
  rpcUrl?: string;
}

/** Result of {@link analyze}: the core structures, ready to render. */
export interface AnalyzeResult {
  snapshot: TokenSnapshot;
  report: RiskReport;
  warnings: string[];
}

/**
 * Fetch a mint's snapshot (on-chain + DexScreener) and assess its risk, returning
 * the core structures only — rendering is the CLI's job (BUILD_PLAN 1.6). A holder
 * fetch failure degrades to an empty list so a flaky RPC still yields a report.
 */
export async function analyze(mint: string, deps: AnalyzeDeps = {}): Promise<AnalyzeResult> {
  const { config, warnings } = loadConfig();
  const rpc = createRpcClient(deps.rpcUrl ?? config.rpcUrl);
  const enricher = createDexScreenerEnricher();

  const rugCheck = createRugCheckClient();
  const [snapshot, holders, rugCheckReport] = await Promise.all([
    fetchTokenSnapshot(mint, { rpc, enricher }),
    rpc.getTokenHolders(mint).catch((): TokenHolder[] => []),
    rugCheck.fetchReport(mint),
  ]);

  const report = assessRisk(snapshot, {
    holders,
    thresholds: {
      holderConcentrationHighPct: config.thresholds.holderConcentrationHighPct,
      minLiquiditySol: config.thresholds.minLiquiditySol,
    },
    rugCheck: rugCheckReport,
  });

  return { snapshot, report, warnings };
}
