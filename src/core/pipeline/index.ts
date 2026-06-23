import type { TokenSnapshot, RiskReport } from '../types';
import type { Signal } from '../types/signal';
import type { DeployerProfile } from '../types/deployer';
import type { RpcClient } from '../rpc';
import type { TokenEnricher } from '../ingestion/enricher';
import type { Cache } from '../cache';
import type { Semaphore } from '../concurrency';
import type { Db } from '../storage';
import type { TokenFeedEvent } from '../ingestion/websocket';
import { seedFromPumpPortalEvent } from '../ingestion/websocket';
import type { Thresholds } from '../config/schema';
import type { SentimentClient } from '../sentiment';
import { fetchTokenSnapshot } from '../ingestion/token-fetcher';
import { assessRiskCached } from '../risk';
import { incrementLaunch } from '../deployer';
import { upsertTokenSnapshot, insertRiskReport, insertTokenHistory, insertSignals } from '../storage';
import { evaluate } from '../decision';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** The fully-scored result emitted by the pipeline for each new token. */
export interface PipelineEvent {
  snapshot: TokenSnapshot;
  report: RiskReport;
  /** Deployer history after recording this launch. Empty profile when wallet unknown. */
  deployer: DeployerProfile;
  /** Decision-engine signals derived from the report and deployer profile. */
  signals: Signal[];
  /** Milliseconds from `TokenFeedEvent.receivedAt` to `RiskReport.computedAt`. */
  processingMs: number;
}

export interface PipelineOptions {
  rpc: RpcClient;
  db: Db;
  /** Off-chain enricher (DexScreener etc.); optional — degrades to on-chain only. */
  enricher?: TokenEnricher;
  /** Shared snapshot cache — create once per process via `createTokenSnapshotCache()`. */
  snapshotCache: Cache<string, TokenSnapshot>;
  /** Shared risk-report cache — create once per process via `createRiskReportCache()`. */
  riskCache: Cache<string, RiskReport>;
  /** Shared concurrency cap — `createSemaphore(5)` recommended (CLAUDE.md §10). */
  semaphore: Semaphore;
  /** Config thresholds used by both the risk engine and the decision layer. */
  thresholds?: Thresholds;
  /** Optional LunarCrush client; omit to skip sentiment (non-blocking). */
  sentimentClient?: SentimentClient;
  /** Called once per successfully scored token. */
  onScore: (event: PipelineEvent) => void;
  /** Called when processing fails for a mint; the feed continues. */
  onError?: (err: Error, mint: string) => void;
}

export interface Pipeline {
  /**
   * Process one `TokenFeedEvent` end-to-end: fetch snapshot → score risk →
   * persist to DB → call `onScore`. Never throws — errors go to `onError`.
   */
  handleFeedEvent(event: TokenFeedEvent): Promise<void>;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const EMPTY_DEPLOYER: DeployerProfile = {
  wallet: '',
  firstSeen: 0,
  tokensLaunched: 0,
  knownRugs: 0,
  linkedWallets: [],
  riskScore: 0,
  notes: [],
};

export function createPipeline(options: PipelineOptions): Pipeline {
  const { rpc, db, enricher, snapshotCache, riskCache, semaphore, thresholds, sentimentClient, onScore, onError } =
    options;

  async function handleFeedEvent(event: TokenFeedEvent): Promise<void> {
    const { mint, receivedAt } = event;
    try {
      const snapshot = await fetchTokenSnapshot(mint, {
        rpc,
        ...(enricher !== undefined && { enricher }),
        snapshotCache,
        semaphore,
        source: 'websocket',
        // Launch-time facts (name/symbol/deployer/market) from the feed payload,
        // used when DexScreener has no pair yet for the fresh mint.
        seed: seedFromPumpPortalEvent(event.raw, receivedAt),
        // Invalidate risk cache whenever a fresh snapshot is stored.
        onSnapshotCached: (m) => riskCache.delete(m),
      });

      const holders = await rpc.getTokenHolders(mint).catch(() => []);

      const report = assessRiskCached(snapshot, {
        riskCache,
        holders,
        ...(thresholds !== undefined && {
          thresholds: {
            holderConcentrationHighPct: thresholds.holderConcentrationHighPct,
            minLiquiditySol: thresholds.minLiquiditySol,
          },
        }),
      });

      upsertTokenSnapshot(snapshot, db);
      insertRiskReport(report, db);
      insertTokenHistory(snapshot.mint, snapshot, report.score, db);

      const deployer = snapshot.deployerWallet
        ? incrementLaunch(snapshot.deployerWallet, db)
        : EMPTY_DEPLOYER;

      const sentiment = sentimentClient && snapshot.symbol
        ? await sentimentClient.fetchSentiment(snapshot.symbol).catch(() => null)
        : null;

      // Early-demand momentum (DexScreener recent activity), for the entry gate.
      const momentum = enricher?.fetchMomentum
        ? await enricher.fetchMomentum(mint).catch(() => null)
        : null;

      const signals = evaluate(
        {
          snapshot,
          report,
          deployer: snapshot.deployerWallet ? deployer : null,
          sentiment,
          momentum,
        },
        {
          thresholds: thresholds ?? {
            holderConcentrationHighPct: 35,
            minLiquiditySol: 5,
            riskScoreAvoidAtOrAbove: 70,
            riskScoreBuyAtOrBelow: 15,
            minLiquiditySolForBuy: 30,
            requireBuyCatalyst: true,
            requireMomentumForBuy: true,
            minPriceChangePctM5: 0,
          },
        },
      );
      insertSignals(signals, db);

      onScore({ snapshot, report, deployer, signals, processingMs: report.computedAt - receivedAt });
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)), mint);
    }
  }

  return { handleFeedEvent };
}

export {
  passesWatchFilter,
  type WatchFilterCriteria,
  type WatchFilterResult,
} from './filter';
