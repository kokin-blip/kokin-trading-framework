import { loadConfigAsync } from '../core/config';
import { getRpcClient, type TokenHolder } from '../core/rpc';
import { createDexScreenerEnricher, fetchTokenSnapshot } from '../core/ingestion';
import { assessRisk, createRugCheckClient } from '../core/risk';
import { evaluate } from '../core/decision';
import { createLunarCrushClient } from '../core/sentiment';
import type { RiskReport, TokenSnapshot } from '../core/types';
import type { Signal } from '../core/types/signal';

/** Inputs for {@link analyze} (overrides, mostly for tests). */
export interface AnalyzeDeps {
  /** Override the RPC URL (defaults to the loaded config). */
  rpcUrl?: string;
}

/** Result of {@link analyze}: the core structures, ready to render. */
export interface AnalyzeResult {
  snapshot: TokenSnapshot;
  report: RiskReport;
  signals: Signal[];
  warnings: string[];
}

/**
 * Fetch a mint's snapshot (on-chain + DexScreener) and assess its risk, returning
 * the core structures only — rendering is the CLI's job (BUILD_PLAN 1.6). A holder
 * fetch failure degrades to an empty list so a flaky RPC still yields a report.
 */
export async function analyze(mint: string, deps: AnalyzeDeps = {}): Promise<AnalyzeResult> {
  const { config, warnings } = await loadConfigAsync();
  const rpc = getRpcClient(deps.rpcUrl ?? config.rpcUrl);
  const enricher = createDexScreenerEnricher();

  const rugCheck = createRugCheckClient();
  const sentiment = createLunarCrushClient();

  const [snapshot, holders, rugCheckReport, momentum] = await Promise.all([
    fetchTokenSnapshot(mint, { rpc, enricher }),
    rpc.getTokenHolders(mint).catch((): TokenHolder[] => []),
    rugCheck.fetchReport(mint),
    enricher.fetchMomentum ? enricher.fetchMomentum(mint).catch(() => null) : Promise.resolve(null),
  ]);

  // Resolve the wallets behind the top holders (one batched RPC call) so the
  // insider-cluster check can see coordinated/sock-puppet distributions. Cheap
  // here (a single user-initiated analysis); degrades to [] on any failure.
  const holderOwners =
    holders.length > 0
      ? await rpc
          .getTokenAccountOwners(holders.map((h) => h.address))
          .catch((): (string | null)[] => [])
      : [];

  const report = assessRisk(snapshot, {
    holders,
    holderOwners,
    thresholds: {
      holderConcentrationHighPct: config.thresholds.holderConcentrationHighPct,
      minLiquiditySol: config.thresholds.minLiquiditySol,
    },
    rugCheck: rugCheckReport,
  });

  const sentimentScore = snapshot.symbol
    ? await sentiment.fetchSentiment(snapshot.symbol).catch(() => null)
    : null;

  const signals = evaluate(
    { snapshot, report, deployer: null, sentiment: sentimentScore, momentum },
    { thresholds: config.thresholds },
  );

  return { snapshot, report, signals, warnings };
}
