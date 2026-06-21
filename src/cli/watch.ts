import { loadConfigAsync } from '../core/config';
import { getRpcClient } from '../core/rpc';
import { openDatabase } from '../core/storage';
import { createDexScreenerEnricher } from '../core/ingestion';
import { createPumpPortalFeed, type FeedStatus } from '../core/ingestion/websocket';
import { createTokenSnapshotCache, createRiskReportCache } from '../core/cache';
import { createSemaphore } from '../core/concurrency';
import { createPipeline } from '../core/pipeline';
import { renderWatchEvent } from './render';

const STATUS_LABEL: Record<FeedStatus, string> = {
  connecting: 'Connecting to feed...',
  connected: 'Connected. Watching for new tokens... (Ctrl+C to stop)\n',
  stopping: 'Stopping...',
  disconnected: 'Disconnected. Reconnecting...',
};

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

  const pipeline = createPipeline({
    rpc,
    db,
    enricher,
    snapshotCache,
    riskCache,
    semaphore,
    thresholds: config.thresholds,
    onScore: (event) => {
      process.stdout.write(`${renderWatchEvent(event, { color })}\n\n`);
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
