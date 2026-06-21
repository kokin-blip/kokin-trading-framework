import { loadConfigAsync } from '../core/config';
import { getRpcClient } from '../core/rpc';
import { openDatabase } from '../core/storage';
import { createDexScreenerEnricher } from '../core/ingestion';
import { createPumpPortalFeed, type FeedStatus } from '../core/ingestion/websocket';
import { createTokenSnapshotCache, createRiskReportCache } from '../core/cache';
import { createSemaphore } from '../core/concurrency';
import { createPipeline, passesWatchFilter, type WatchFilterCriteria } from '../core/pipeline';
import { renderWatchEvent } from './render';

const STATUS_LABEL: Record<FeedStatus, string> = {
  connecting: 'Connecting to feed...',
  connected: 'Connected. Watching for new tokens... (Ctrl+C to stop)\n',
  stopping: 'Stopping...',
  disconnected: 'Disconnected. Reconnecting...',
};

/**
 * Resolve the active {@link WatchFilterCriteria} from config thresholds plus
 * CLI overrides (BUILD_PLAN 2.3). Flags:
 *   --min-liq <sol>            override the minimum-liquidity gate (SOL)
 *   --no-conc-filter           keep highly-concentrated launches
 *   --include-risky-deployers  keep launches from deployers with prior rugs
 *   --show-all                 print everything, marking what the filter dropped
 */
function resolveFilter(argv: string[], minLiquiditySol: number): WatchFilterCriteria {
  const liqFlag = argv.indexOf('--min-liq');
  const override = liqFlag !== -1 ? Number(argv[liqFlag + 1]) : NaN;
  return {
    minLiquiditySol: Number.isFinite(override) ? override : minLiquiditySol,
    excludeHighConcentration: !argv.includes('--no-conc-filter'),
    excludeRiskyDeployers: !argv.includes('--include-risky-deployers'),
  };
}

/**
 * `pumpdeck watch` — connects to the PumpPortal live feed, scores every new
 * token through the full pipeline, and streams compact results to stdout.
 */
export async function watch(argv: string[]): Promise<number> {
  const { config, warnings } = await loadConfigAsync();
  for (const w of warnings) process.stderr.write(`warning: ${w}\n`);

  const color =
    Boolean(process.stdout.isTTY) &&
    !argv.includes('--no-color') &&
    process.env.NO_COLOR === undefined;

  const db = openDatabase(config.databasePath);
  const rpc = getRpcClient(config.rpcUrl);
  const enricher = createDexScreenerEnricher();
  const snapshotCache = createTokenSnapshotCache();
  const riskCache = createRiskReportCache();
  const semaphore = createSemaphore(5);

  const filter = resolveFilter(argv, config.thresholds.minLiquiditySol);
  const showAll = argv.includes('--show-all');
  process.stdout.write(
    `Filters: min liquidity ${filter.minLiquiditySol} SOL` +
      `${filter.excludeHighConcentration ? ', exclude high concentration' : ''}` +
      `${filter.excludeRiskyDeployers ? ', exclude prior-rug deployers' : ''}` +
      `${showAll ? ' (--show-all: nothing hidden)' : ''}\n`,
  );

  const pipeline = createPipeline({
    rpc,
    db,
    enricher,
    snapshotCache,
    riskCache,
    semaphore,
    thresholds: config.thresholds,
    onScore: (event) => {
      const { passed, reasons } = passesWatchFilter(event, filter);
      if (passed) {
        process.stdout.write(`${renderWatchEvent(event, { color })}\n\n`);
      } else if (showAll) {
        process.stdout.write(
          `${renderWatchEvent(event, { color })}\n           filtered: ${reasons.join('; ')}\n\n`,
        );
      }
    },
    onError: (err, mint) => {
      process.stderr.write(`error [${mint.slice(0, 8)}…]: ${err.message}\n`);
    },
  });

  const feed = createPumpPortalFeed({
    feedUrl: config.feedUrl,
    onEvent: (event) => {
      void pipeline.handleFeedEvent(event);
    },
    onError: (err) => {
      process.stderr.write(`feed error: ${err.message}\n`);
    },
    onStatusChange: (status) => {
      process.stdout.write(STATUS_LABEL[status] + '\n');
    },
  });

  feed.start();

  return new Promise<number>((resolve) => {
    process.once('SIGINT', () => {
      void feed.stop().then(() => {
        db.close();
        resolve(0);
      });
    });
  });
}
