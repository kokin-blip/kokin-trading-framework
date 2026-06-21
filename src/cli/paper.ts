import { loadConfigAsync } from '../core/config';
import { getRpcClient } from '../core/rpc';
import { openDatabase, loadSimAccount } from '../core/storage';
import { createDexScreenerEnricher } from '../core/ingestion';
import { createPumpPortalFeed, type FeedStatus } from '../core/ingestion/websocket';
import { createTokenSnapshotCache, createRiskReportCache } from '../core/cache';
import { createSemaphore } from '../core/concurrency';
import { createPipeline } from '../core/pipeline';
import { createPaperSession } from '../core/execution';
import { createSimAccount } from '../core/simulation';
import type { SimAccount } from '../core/types/simulation';
import type { Trade } from '../core/types/trade';
import { renderSimAccount } from './render';

const STATUS_LABEL: Record<FeedStatus, string> = {
  connecting: 'Connecting to feed...',
  connected: 'Connected. Paper-trading live... (Ctrl+C to stop)\n',
  stopping: 'Stopping...',
  disconnected: 'Disconnected. Reconnecting...',
};

/** How often to mark open positions to market and reprint the portfolio. */
const MARK_INTERVAL_MS = 30_000;

function numFlag(argv: string[], flag: string, fallback: number): number {
  const i = argv.indexOf(flag);
  if (i === -1) return fallback;
  const n = Number(argv[i + 1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function strFlag(argv: string[], flag: string, fallback: string): string {
  const i = argv.indexOf(flag);
  const v = i !== -1 ? argv[i + 1] : undefined;
  return v !== undefined && !v.startsWith('-') ? v : fallback;
}

function tradeLine(trade: Trade): string {
  const mint = `${trade.mint.slice(0, 4)}…${trade.mint.slice(-4)}`;
  return `  ${trade.side.toUpperCase().padEnd(4)} ${mint}  ${trade.amountSol.toFixed(4)} SOL  [${trade.status}]`;
}

/**
 * `pumpdeck paper` — runs the full strategy against the live PumpPortal feed,
 * paper-trading into a persisted `SimAccount` so you can see how much you *would*
 * have won, with no money at risk (BUILD_PLAN 5.4 + the live-session backlog item).
 *
 * Flags:
 *   --balance <sol>  starting virtual balance for a NEW session (default 10)
 *   --buy <sol>      SOL committed per buy signal (default config maxSolPerTrade)
 *   --id <name>      session id to start or resume (default "paper-live")
 *   --reset          discard any saved session under that id and start fresh
 *   --no-color
 */
export async function paper(argv: string[]): Promise<number> {
  const { config, warnings } = await loadConfigAsync();
  for (const w of warnings) process.stderr.write(`warning: ${w}\n`);

  const color =
    Boolean(process.stdout.isTTY) && !argv.includes('--no-color') && process.env.NO_COLOR === undefined;

  const db = openDatabase(config.databasePath);
  const rpc = getRpcClient(config.rpcUrl);
  const enricher = createDexScreenerEnricher();
  const snapshotCache = createTokenSnapshotCache();
  const riskCache = createRiskReportCache();
  const semaphore = createSemaphore(5);

  const id = strFlag(argv, '--id', 'paper-live');
  const buySizeSol = numFlag(argv, '--buy', config.tradeLimits.maxSolPerTrade);
  const startingBalanceSol = numFlag(argv, '--balance', 10);

  const existing = argv.includes('--reset') ? null : loadSimAccount(id, db);
  const account: SimAccount =
    existing ?? createSimAccount({ id, mode: 'forward', startingBalanceSol });

  process.stdout.write(
    `${existing ? 'Resuming' : 'Starting'} paper session "${id}" — ` +
      `balance ${account.startingBalanceSol} SOL, buy size ${buySizeSol} SOL/trade.\n`,
  );

  const session = createPaperSession({ account, buySizeSol, db });

  const pipeline = createPipeline({
    rpc,
    db,
    enricher,
    snapshotCache,
    riskCache,
    semaphore,
    thresholds: config.thresholds,
    onScore: (event) => {
      void session.handleScore(event.snapshot, event.signals).then((trades) => {
        for (const trade of trades) process.stdout.write(`${tradeLine(trade)}\n`);
      });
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

  // Periodically mark to market and reprint the portfolio summary.
  const ticker = setInterval(() => {
    session.mark();
    process.stdout.write(`\n${renderSimAccount(session.account(), { color })}\n\n`);
  }, MARK_INTERVAL_MS);

  return new Promise<number>((resolve) => {
    process.once('SIGINT', () => {
      clearInterval(ticker);
      void feed.stop().then(() => {
        session.mark(); // final mark so the closing equity point is current
        process.stdout.write(`\nFinal portfolio:\n${renderSimAccount(session.account(), { color })}\n`);
        db.close();
        resolve(0);
      });
    });
  });
}
