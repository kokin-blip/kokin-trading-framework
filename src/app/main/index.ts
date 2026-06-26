import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import { join } from 'path';
import { writeFileSync } from 'node:fs';
import { PublicKey } from '@solana/web3.js';
import { loadConfigAsync } from '../../core/config';
import { getRpcClient, getRpcCallCount } from '../../core/rpc';
import {
  openDatabase,
  getTokenHistory,
  getSignalsForMint,
  listTrackedWallets,
  upsertTrackedWallet,
  removeTrackedWallet,
  insertWalletHit,
  getRecentWalletHits,
  getAllWalletHits,
  loadSimAccount,
  getSetting,
  setSetting,
  listHoldings,
  upsertHolding,
  removeHolding,
  type Holding,
} from '../../core/storage';
import { computePortfolio, type PortfolioSummary } from '../../core/portfolio';
import {
  createPaperSession,
  DEFAULT_PAPER_EXIT,
  evaluateCircuitBreaker,
  breakerAllowsBuy,
  type PaperSession,
  type BreakerLevel,
} from '../../core/execution';
import {
  createSimAccount,
  summarizeSimAccount,
  closedTrades,
  equitySol,
} from '../../core/simulation';
import type { ClosedTrade } from '../../core/types/simulation';
import { CURATED_WALLETS, rankWallets, computeWalletStats, copyDecision } from '../../core/wallets';
import { getDeployerLeaderboard } from '../../core/deployer';
import {
  fetchMajorCoins,
  fetchDailyCloses,
  searchCoins,
  isLongTermEligible,
  fetchFearGreed,
  fetchCoinbaseSpot,
  fetchCoinbaseDailyCloses,
  fetchCoinbaseCandles,
  fetchCoinGeckoOhlc,
  fetchMarkets,
  fetchTrending,
  fetchYields,
  dcaBacktest,
  coinbaseProduct,
  fetchUnlock,
  evaluateLongTerm,
  backtestLongTerm,
  DEFAULT_LONG_TERM_PARAMS,
  MAJOR_COINS,
  COIN_CATALOG,
  COINGECKO_HOST,
  COINBASE_HOST,
  FNG_HOST,
  UNLOCKS_HOST,
  YIELDS_HOST,
  type MajorCoin,
  type CoinMeta,
  type CoinSearchResult,
  type FearGreed,
  type TokenUnlock,
  type Ohlc,
  type CoinbaseGranularity,
  type MarketCoin as MarketCoinRow,
  type TrendingCoin,
  type CoinYield,
  type DcaResult,
} from '../../core/market';
import type {
  LongTermSignal,
  LongTermSim,
  CandleTimeframe,
  CandleSeries,
  HoldingInput,
  CircuitBreakerStatus,
} from '../ipc-types';
import {
  createDexScreenerEnricher,
  createPumpPortalFeed,
  walletHitFromTrade,
  createRpcWalletWatcher,
  createRpcWalletWatcherDeps,
} from '../../core/ingestion';
import type { TokenFeed, FeedStatus } from '../../core/ingestion/websocket';
import type { WalletWatcher, WalletTradeEvent, MarketData } from '../../core/ingestion';
import type { TrackedWallet } from '../../core/types/wallet';
import type { Signal } from '../../core/types/signal';
import { createTokenSnapshotCache, createRiskReportCache } from '../../core/cache';
import { createSemaphore } from '../../core/concurrency';
import { createFullHttpClient, createRateLimiterRegistry } from '../../core/http';
import type { HttpClient, RateLimiterRegistry } from '../../core/http';
import { getLunarCrushUsage } from '../../core/sentiment';
import { createPipeline, type PipelineEvent } from '../../core/pipeline';
import { evaluate } from '../../core/decision';
import type { Thresholds } from '../../core/config/schema';
import type { TokenEnricher } from '../../core/ingestion';
import { analyze } from '../../cli/analyze';
import {
  IPC,
  type AppPipelineEvent,
  type ApiStatus,
  type ApiBudget,
  type AddWalletInput,
  type AddWalletResult,
  type ExecutionMode,
  type StrategySummary,
  type StrategySettings,
} from '../ipc-types';
import type { Db } from '../../core/storage';

// Dev-only: expose the Chrome DevTools Protocol on a fixed port when
// PUMPDECK_DEBUG_PORT is set, so tooling can drive/screenshot the renderer
// (CDP screenshots don't need macOS Screen Recording permission). No effect
// unless the env var is present, so it's inert in normal/production runs.
if (process.env['PUMPDECK_DEBUG_PORT']) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env['PUMPDECK_DEBUG_PORT']);
}

// ---------------------------------------------------------------------------
// App state (initialized in app.whenReady)
// ---------------------------------------------------------------------------

let mainWindow: BrowserWindow | null = null;
let db: Db | null = null;
let feed: TokenFeed | null = null;
/** On-chain tracked-wallet watcher (replaces PumpPortal's paid account-trade feed). */
let walletWatcher: WalletWatcher | null = null;
/** Last known feed status — kept in sync so the UI can seed itself on mount. */
let feedStatus: FeedStatus = 'disconnected';
/**
 * Two parallel paper-trading strategies for the edge dashboard, both running the
 * SAME engine/fill model so their books are comparable:
 *  - `signalSession` — the shared "paper-live" SimAccount the `pumpdeck paper`
 *    CLI persists; driven by the scoring pipeline's `onScore` (new launches).
 *  - `copySession` — "paper-copy"; mirrors low-risk buys/sells from tracked
 *    wallets (copy smart money). Driven by the wallet watcher's trade events.
 * Both only accrue while their source is active (feed on / wallets tracked).
 */
let signalSession: PaperSession | null = null;
let copySession: PaperSession | null = null;
/** Marks open positions to market periodically so equity/P&L stay current. */
let markTimer: ReturnType<typeof setInterval> | null = null;
/** Whether execution is simulated ('paper') or real ('live') — from config. */
let executionMode: ExecutionMode = 'paper';
/**
 * Whether the auto-trader is armed (persisted setting `auto_trade`). The paper
 * strategies run regardless — so the dashboard always shows what you WOULD have
 * made — but this flag is the master arm switch the live path (5.8) will gate on.
 * Default off (disarmed) for safety.
 */
let autoTrade = false;
/** Persisted-settings key for {@link autoTrade}. */
const AUTO_TRADE_KEY = 'auto_trade';

/**
 * Daily-loss circuit breaker over the combined paper book. When the day's
 * drawdown crosses the limit it trips: new entries are halted and the auto-trader
 * is disarmed until UTC midnight. CAUTION (≥50% of the limit) admits only the
 * highest-conviction buys. Recomputed on the mark cycle; reset on day rollover.
 */
const DAILY_LOSS_LIMIT_PCT = 5;
let breaker = { dayKey: '', startEquitySol: 0, level: 'ok' as BreakerLevel, drawdownPct: 0 };

/** Combined equity (SOL) across the live paper strategies. */
function combinedEquitySol(): number {
  return (
    (signalSession ? equitySol(signalSession.account()) : 0) +
    (copySession ? equitySol(copySession.account()) : 0)
  );
}

const utcDayKey = (t = Date.now()): string => new Date(t).toISOString().slice(0, 10);

/** Recompute the breaker; on a fresh UTC day it re-baselines. Trips → disarm + halt. */
function refreshBreaker(): void {
  const day = utcDayKey();
  const equity = combinedEquitySol();
  if (breaker.dayKey !== day) {
    breaker = { dayKey: day, startEquitySol: equity, level: 'ok', drawdownPct: 0 };
    return;
  }
  const ev = evaluateCircuitBreaker(breaker.startEquitySol, equity, DAILY_LOSS_LIMIT_PCT);
  const justTripped = ev.level === 'tripped' && breaker.level !== 'tripped';
  breaker = { ...breaker, level: ev.level, drawdownPct: ev.drawdownPct };
  if (justTripped) {
    console.log(
      `[circuit-breaker] daily loss ${ev.drawdownPct.toFixed(1)}% ≥ ${DAILY_LOSS_LIMIT_PCT}% — halting new entries${autoTrade ? ', disarming auto-trade' : ''}`,
    );
    if (autoTrade) {
      autoTrade = false;
      if (db) setSetting(AUTO_TRADE_KEY, 'false', db);
    }
  }
}

/** Signal strategy account id, matching the `pumpdeck paper` CLI default. */
const SIGNAL_ACCOUNT_ID = 'paper-live';
/** Copy-smart-money strategy account id. */
const COPY_ACCOUNT_ID = 'paper-copy';
/** Starting virtual balance for a brand-new paper session, in SOL. */
const PAPER_STARTING_BALANCE_SOL = 10;
/** How often to re-price open positions, mark to market, and run exits (ms). */
const MARK_INTERVAL_MS = 30_000;
/** Consecutive no-data re-pricing cycles before a held mint is treated as dead. */
const DEAD_MINT_GRACE = 3;
/** Per-mint count of consecutive failed re-pricing fetches (for dead-mint markdown). */
const repriceMisses = new Map<string, number>();

/**
 * Momentum re-evaluation queue. The feed hands us tokens seconds after launch —
 * before DexScreener has a pair, so the momentum gate can't confirm demand yet.
 * We park each fresh low-risk launch here and re-run the buy decision a few
 * minutes later (once it has trading history), so the signal strategy can buy on
 * CONFIRMED early momentum instead of never firing. Tokens that never gain
 * traction simply expire — exactly the ones we don't want.
 */
const candidates = new Map<
  string,
  { event: AppPipelineEvent; firstSeen: number; lastTried: number; tries: number }
>();
/** Enricher captured in initCore for candidate re-evaluation. */
let reevalEnricher: TokenEnricher | null = null;
/**
 * The live, mutable risk/decision thresholds. Seeded from config, overlaid with
 * any persisted UI overrides, and MUTATED IN PLACE by setStrategySettings — the
 * pipeline and re-eval both hold this same reference, so edits take effect
 * immediately without restarting anything.
 */
let activeThresholds: Thresholds | null = null;
/** Persisted-settings key for the user's threshold overrides (JSON). */
const STRATEGY_KEY = 'strategy_overrides';

/** The user-tunable subset of {@link activeThresholds}, for the Settings UI. */
function strategySettingsView(): StrategySettings {
  const t = activeThresholds;
  return {
    requireMomentumForBuy: t?.requireMomentumForBuy ?? true,
    minPriceChangePctM5: t?.minPriceChangePctM5 ?? 0,
    riskScoreBuyAtOrBelow: t?.riskScoreBuyAtOrBelow ?? 15,
    minLiquiditySolForBuy: t?.minLiquiditySolForBuy ?? 30,
    requireBuyCatalyst: t?.requireBuyCatalyst ?? true,
  };
}
/** Don't re-check before DexScreener has had time to index + accrue 5m activity. */
const REEVAL_MIN_AGE_MS = 90_000;
/** Stop chasing a launch that never developed momentum. */
const REEVAL_MAX_AGE_MS = 15 * 60_000;
/** Re-checks per candidate before giving up. */
const REEVAL_MAX_TRIES = 3;
/** Min gap between a candidate's re-checks. */
const REEVAL_COOLDOWN_MS = 45_000;
/** Candidates re-evaluated per timer tick (bounds RPC/HTTP load on the free tier). */
const REEVAL_PER_TICK = 5;
/** Cap the queue so a launch storm can't grow it without bound. */
const MAX_CANDIDATES = 120;

/**
 * Ingestion throttle. pump.fun launches faster than the free RPC/DexScreener
 * tiers can be queried (every launch = an RPC mint read + holder lookup +
 * DexScreener fetch), which floods the logs with 429s and stalls scoring. We
 * sample the firehose to a sustainable rate instead — plenty of tokens to find
 * momentum entries, without burning the free quota. Tunable via env.
 */
const INGEST_MIN_INTERVAL_MS = (() => {
  const n = Number(process.env['PUMPDECK_INGEST_MIN_INTERVAL_MS']);
  return Number.isFinite(n) && n >= 0 ? n : 1500;
})();
let lastIngestAt = 0;
/** Feed-health counters, surfaced for diagnosis (see getFeedHealth). */
let feedEventsProcessed = 0;
let feedEventsDropped = 0;
let feedLastEventAt = 0;
let feedConnectedSince: number | null = null;

/** Why candidates left the queue — the signal-strategy entry funnel. */
const reevalOutcomes = { bought: 0, rejectedRisk: 0, neverConfirmed: 0, expired: 0 };

/** A snapshot of feed/ingestion health + the entry funnel for the dashboard. */
function getFeedHealth() {
  return {
    status: feedStatus,
    connectedSince: feedConnectedSince,
    eventsProcessed: feedEventsProcessed,
    eventsDropped: feedEventsDropped,
    lastEventAt: feedLastEventAt || null,
    sampleIntervalMs: INGEST_MIN_INTERVAL_MS,
    candidateQueue: candidates.size,
    funnel: { ...reevalOutcomes },
  };
}

/** Concise, truthful description of the armed default exit ladder. */
const AUTO_EXIT_DESC = 'Auto-exit: 50% @ 2× · rest @ 4× · trail 30% · hard stop −60%';

/** Build comparable standings for every active paper strategy. */
function paperStrategies(): StrategySummary[] {
  const out: StrategySummary[] = [];
  if (signalSession) {
    out.push({
      key: 'signal',
      label: 'Signal strategy',
      note: 'Trades the risk/decision engine on fresh launches — entries sized by conviction.',
      autoExit: AUTO_EXIT_DESC,
      summary: summarizeSimAccount(signalSession.account()),
    });
  }
  if (copySession) {
    out.push({
      key: 'copy',
      label: 'Copy smart money',
      note: 'Mirrors proven wallets — sized by track record, losers filtered.',
      autoExit: AUTO_EXIT_DESC,
      summary: summarizeSimAccount(copySession.account()),
    });
  }
  return out;
}

/** Push current paper-strategy standings to the renderer. */
function emitPaperUpdate(): void {
  mainWindow?.webContents.send(IPC.PAPER_UPDATE, paperStrategies());
}

/** Every closed round-trip across both paper strategies, oldest first. */
function allClosedTrades(): ClosedTrade[] {
  const rows: ClosedTrade[] = [];
  for (const s of [signalSession, copySession]) {
    if (s) rows.push(...closedTrades(s.account()));
  }
  return rows.sort((a, b) => a.closedAt - b.closedAt);
}

/** Render closed trades as a CSV string (ISO timestamps, fixed-precision SOL). */
function closedTradesCsv(rows: ClosedTrade[]): string {
  const header = [
    'account',
    'mint',
    'opened_at',
    'closed_at',
    'hold_minutes',
    'cost_sol',
    'proceeds_sol',
    'fee_sol',
    'realized_pnl_sol',
    'pnl_pct',
    'full_close',
  ];
  const lines = rows.map((r) =>
    [
      r.accountId,
      r.mint,
      new Date(r.openedAt).toISOString(),
      new Date(r.closedAt).toISOString(),
      (r.holdMs / 60_000).toFixed(2),
      r.costSol.toFixed(6),
      r.proceedsSol.toFixed(6),
      r.feeSol.toFixed(6),
      r.realizedPnlSol.toFixed(6),
      r.pnlPct.toFixed(2),
      String(r.fullClose),
    ].join(','),
  );
  return [header.join(','), ...lines].join('\n') + '\n';
}

/**
 * Copy-trade a tracked wallet's move into the `copySession`: a buy opens a paper
 * position (only past the risk gate — never copy into a high/critical-risk mint),
 * a sell closes one we hold. Re-uses `analyze` for both the fresh market (to fill
 * against) and the risk tier. Degrade-safe: any failure just skips the copy.
 */
/** Enqueue a fresh low/medium-risk, not-yet-actioned launch for a later momentum re-check. */
function trackCandidate(event: AppPipelineEvent): void {
  const mint = event.snapshot.mint;
  const tier = event.report.tier;
  if (tier !== 'low' && tier !== 'medium') return;
  if (event.signals.some((s) => s.type === 'buy' || s.type === 'avoid')) return; // already actioned at birth
  if (candidates.has(mint) || signalSession?.account().positions.some((p) => p.mint === mint))
    return;
  candidates.set(mint, { event, firstSeen: Date.now(), lastTried: 0, tries: 0 });
  if (candidates.size > MAX_CANDIDATES) {
    let oldest: string | null = null;
    let oldestAt = Infinity;
    for (const [m, c] of candidates) {
      if (c.firstSeen < oldestAt) {
        oldestAt = c.firstSeen;
        oldest = m;
      }
    }
    if (oldest !== null) candidates.delete(oldest);
  }
}

/**
 * Re-evaluate aged candidates for confirmed momentum. DexScreener gives no
 * liquidity for pump.fun bonding-curve pairs, so we can't rebuild a snapshot
 * from scratch (liquidity would be null and the buy gate would always fail).
 * Instead we refresh the BIRTH snapshot (which carries the seed liquidity) with
 * the live price + momentum, reuse the birth risk report/deployer, and re-run
 * the decision. When a token now shows confirmed demand and still clears the
 * gates, buy it into the signal paper book. Bounded per tick.
 */
async function reevalCandidates(): Promise<void> {
  if (!signalSession || !reevalEnricher || !activeThresholds) return;
  const now = Date.now();
  const due: string[] = [];
  for (const [mint, c] of candidates) {
    if (now - c.firstSeen > REEVAL_MAX_AGE_MS) {
      candidates.delete(mint);
      reevalOutcomes.expired++; // never developed confirmed momentum in its window
      continue;
    }
    if (
      now - c.firstSeen >= REEVAL_MIN_AGE_MS &&
      now - c.lastTried >= REEVAL_COOLDOWN_MS &&
      c.tries < REEVAL_MAX_TRIES
    ) {
      due.push(mint);
    }
  }

  for (const mint of due.slice(0, REEVAL_PER_TICK)) {
    const c = candidates.get(mint);
    if (!c) continue;
    if (signalSession.account().positions.some((p) => p.mint === mint)) {
      candidates.delete(mint);
      continue;
    }
    c.tries += 1;
    c.lastTried = now;
    try {
      const [market, momentum] = await Promise.all([
        reevalEnricher.fetchMarketData?.(mint) ?? Promise.resolve(null),
        reevalEnricher.fetchMomentum?.(mint) ?? Promise.resolve(null),
      ]);
      // Refresh the birth snapshot with the live price; keep its (seed) liquidity
      // when DexScreener omits one — a conservative, non-null fill basis.
      const birth = c.event.snapshot;
      const snapshot = {
        ...birth,
        priceSol: market?.priceSol ?? birth.priceSol,
        liquiditySol: market?.liquiditySol ?? birth.liquiditySol,
        marketCapSol: market?.marketCapSol ?? birth.marketCapSol,
        observedAt: now,
      };
      const signals = evaluate(
        {
          snapshot,
          report: c.event.report,
          deployer: birth.deployerWallet ? c.event.deployer : null,
          momentum,
        },
        { thresholds: activeThresholds },
        now,
      );
      if (signals.some((s) => s.type === 'avoid')) {
        candidates.delete(mint);
        reevalOutcomes.rejectedRisk++; // turned risky on a fresh look
        continue;
      }
      const buy = signals.find((s) => s.type === 'buy');
      if (buy && breakerAllowsBuy(breaker.level, buy.confidence)) {
        const trades = await signalSession.handleScore(snapshot, signals);
        if (trades.length > 0) {
          console.log(
            `[reeval-buy] ${mint.slice(0, 8)}… confirmed momentum (m5 ${momentum?.priceChangePctM5 ?? '?'}%)`,
          );
          emitPaperUpdate();
        }
        candidates.delete(mint);
        reevalOutcomes.bought++;
      } else if (buy) {
        // A buy fired but the circuit breaker is blocking new entries today.
        candidates.delete(mint);
      } else if (c.tries >= REEVAL_MAX_TRIES) {
        candidates.delete(mint);
        reevalOutcomes.neverConfirmed++; // exhausted re-checks without confirmed demand
      }
    } catch {
      // transient (RPC/HTTP) — leave it to retry or expire
    }
  }
}

async function handleCopyTrade(event: WalletTradeEvent): Promise<void> {
  if (!copySession) return;
  const mint = event.raw.mint;
  const side = event.raw.txType;
  const held = copySession.account().positions.some((p) => p.mint === mint);
  if (side === 'buy' && held) return; // already mirrored this position
  if (side === 'sell' && !held) return; // nothing to exit
  try {
    const { snapshot, report } = await analyze(mint);
    if (side === 'buy' && (report.tier === 'high' || report.tier === 'critical')) return;
    const who = `${event.address.slice(0, 4)}…${event.address.slice(-4)}`;

    // Selectivity: only mirror a BUY from a wallet whose track record earns it,
    // and size the copy by that record. Sells always exit (defensive, score-free).
    let confidence = 0.7;
    let copyNote = '';
    if (side === 'buy' && db) {
      const label = trackedWallets.get(event.address)?.label ?? who;
      const perf = computeWalletStats(event.address, label, getAllWalletHits(db));
      const decision = copyDecision(perf);
      if (!decision.copy) {
        console.log(`[copy-skip] ${who}: ${decision.note}`);
        return;
      }
      confidence = decision.conviction;
      copyNote = ` — ${decision.note}`;
      // Daily-loss circuit breaker can halt new copy entries too.
      if (!breakerAllowsBuy(breaker.level, confidence)) {
        console.log(`[copy-skip] ${who}: circuit breaker (${breaker.level})`);
        return;
      }
    }

    const sig: Signal = {
      type: side === 'buy' ? 'buy' : 'sell',
      mint,
      reason:
        side === 'buy'
          ? `Copy: tracked wallet ${who} bought (${report.tier} risk)${copyNote}`
          : `Copy exit: tracked wallet ${who} sold`,
      confidence,
      createdAt: Date.now(),
    };
    await copySession.handleScore(snapshot, [sig]);
    emitPaperUpdate();
  } catch (err) {
    console.error(`[copy] ${mint}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---------------------------------------------------------------------------
// API usage tracking — powers the Network usage bars (see collectApiStatus)
// ---------------------------------------------------------------------------

/** Shared per-domain rate limiter; its token buckets are the "requests left". */
let rateRegistry: RateLimiterRegistry | null = null;
/** Cumulative DexScreener requests this session (the limiter doesn't total). */
let dexCallCount = 0;
/** Cumulative Coinbase + Fear&Greed + unlock requests this session. */
let coinbaseCallCount = 0;
let fngCallCount = 0;
let unlockCallCount = 0;

const DEXSCREENER_HOST = 'api.dexscreener.com';
/** Mirrors the registry's default budget for DexScreener (300 req / 5 min). */
const DEX_CAPACITY = 300;

/** HTTP client for the (free, keyless) CoinGecko market ticker; set in initCore. */
let marketHttp: HttpClient | null = null;
/** Free, keyless Coinbase client — the ticker/closes fallback when CoinGecko 429s. */
let coinbaseHttp: HttpClient | null = null;
/** Free, keyless alternative.me client for the Fear & Greed Index. */
let fngHttp: HttpClient | null = null;
/** Free, keyless DefiLlama emissions client for token-unlock schedules. */
let unlockHttp: HttpClient | null = null;
/** Free, keyless DefiLlama yields client for earn/staking APYs. */
let yieldsHttp: HttpClient | null = null;
/** Last good blue-chip prices + when fetched — served within the TTL and as a
 * fallback when CoinGecko is briefly unreachable (so the ticker never blanks). */
let marketCache: { coins: MajorCoin[]; at: number } | null = null;
/** How long a market snapshot is fresh (prices don't need sub-minute updates). */
const MARKET_TTL_MS = 60_000;

/** The coins the user has chosen to track (drives ticker + long-term + sim). */
let trackedCoins: CoinMeta[] = MAJOR_COINS;
/** The tracked subset eligible for the Long-term strategy (memecoins excluded). */
function longTermCoins(): CoinMeta[] {
  return trackedCoins.filter(isLongTermEligible);
}
/** Persisted-settings key — stores the full tracked CoinMeta list as JSON. */
const TRACKED_COINS_KEY = 'tracked_coins';

/** Validate one persisted/inbound coin record into a CoinMeta (or drop it). */
function asCoinMeta(v: unknown): CoinMeta | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.symbol !== 'string' || typeof r.name !== 'string')
    return null;
  const kind = r.kind === 'major' || r.kind === 'meme' || r.kind === 'custom' ? r.kind : 'custom';
  // Prefer the catalog's canonical entry (keeps kind/name authoritative) when known.
  return (
    COIN_CATALOG.find((c) => c.id === r.id) ?? { id: r.id, symbol: r.symbol, name: r.name, kind }
  );
}

/** De-dupe by id, dropping invalid records; empty input falls back to defaults. */
function resolveTrackedCoins(list: unknown[]): CoinMeta[] {
  const seen = new Set<string>();
  const picked: CoinMeta[] = [];
  for (const v of list) {
    const coin = asCoinMeta(v);
    if (coin && !seen.has(coin.id)) {
      seen.add(coin.id);
      picked.push(coin);
    }
  }
  return picked.length > 0 ? picked : MAJOR_COINS;
}

/** Load the persisted tracked set (called once at startup, after `db` is ready). */
function loadTrackedCoins(): void {
  if (!db) return;
  const raw = getSetting(TRACKED_COINS_KEY, db);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) trackedCoins = resolveTrackedCoins(parsed);
  } catch {
    /* keep defaults on malformed settings */
  }
}

/** Apply a new tracked set: persist it and clear the now-stale market/LT caches. */
function setTrackedCoins(list: unknown[]): CoinMeta[] {
  trackedCoins = resolveTrackedCoins(list);
  if (db) setSetting(TRACKED_COINS_KEY, JSON.stringify(trackedCoins), db);
  marketCache = null;
  longTermCache = null;
  return trackedCoins;
}

/**
 * Cached blue-chip ticker; refetches past the TTL, keeps last good on failure.
 * CoinGecko is primary; if it comes back empty (its free tier 429s often) we fall
 * back to Coinbase for the coins it lists, so the ticker doesn't blank.
 */
async function getMarketPrices(): Promise<MajorCoin[]> {
  if (marketCache && Date.now() - marketCache.at < MARKET_TTL_MS) return marketCache.coins;
  if (!marketHttp) return marketCache?.coins ?? [];
  let coins = await fetchMajorCoins(marketHttp, trackedCoins);
  if (coins.length === 0 && coinbaseHttp) {
    coins = await fetchCoinbaseSpot(coinbaseHttp, trackedCoins);
  }
  if (coins.length > 0) marketCache = { coins, at: Date.now() };
  return marketCache?.coins ?? [];
}

/** Last good Fear & Greed reading; the index only moves daily, so cache 10 min. */
let fearGreedCache: { value: FearGreed; at: number } | null = null;
const FEAR_GREED_TTL_MS = 10 * 60_000;

/** Cached Fear & Greed Index; refetches past the TTL, keeps last good on failure. */
async function getFearGreed(): Promise<FearGreed | null> {
  if (fearGreedCache && Date.now() - fearGreedCache.at < FEAR_GREED_TTL_MS)
    return fearGreedCache.value;
  if (!fngHttp) return fearGreedCache?.value ?? null;
  const value = await fetchFearGreed(fngHttp);
  if (value) fearGreedCache = { value, at: Date.now() };
  return fearGreedCache?.value ?? null;
}

/** Next-unlock per coin, cached 6h (vesting schedules barely move). `null` value
 * = checked, no upcoming unlock — cached too, so we don't refetch every signal. */
const unlockCache = new Map<string, { value: TokenUnlock | null; at: number }>();
const UNLOCK_TTL_MS = 6 * 60 * 60 * 1000;

/** Cached next-unlock for one coin; fetches (and caches) past the TTL. */
async function getUnlockCached(coin: CoinMeta): Promise<TokenUnlock | null> {
  const c = unlockCache.get(coin.id);
  if (c && Date.now() - c.at < UNLOCK_TTL_MS) return c.value;
  if (!unlockHttp) return c?.value ?? null;
  const value = await fetchUnlock(unlockHttp, coin);
  unlockCache.set(coin.id, { value, at: Date.now() });
  return value;
}

/** Markets snapshot (top coins by mcap) — CoinGecko 429s, so cache ~2 min. */
let marketsCache: { rows: MarketCoinRow[]; at: number } | null = null;
const MARKETS_TTL_MS = 2 * 60_000;
async function getMarkets(): Promise<MarketCoinRow[]> {
  if (marketsCache && Date.now() - marketsCache.at < MARKETS_TTL_MS) return marketsCache.rows;
  if (!marketHttp) return marketsCache?.rows ?? [];
  const rows = await fetchMarkets(marketHttp);
  if (rows.length > 0) marketsCache = { rows, at: Date.now() };
  return marketsCache?.rows ?? [];
}

/** Trending board — cache ~5 min. */
let trendingCache: { coins: TrendingCoin[]; at: number } | null = null;
const TRENDING_TTL_MS = 5 * 60_000;
async function getTrending(): Promise<TrendingCoin[]> {
  if (trendingCache && Date.now() - trendingCache.at < TRENDING_TTL_MS) return trendingCache.coins;
  if (!marketHttp) return trendingCache?.coins ?? [];
  const coins = await fetchTrending(marketHttp);
  if (coins.length > 0) trendingCache = { coins, at: Date.now() };
  return trendingCache?.coins ?? [];
}

/** Earn/staking APYs by symbol (DefiLlama) — large payload, cache 1h. */
let yieldsCache: { value: Record<string, CoinYield>; at: number } | null = null;
const YIELDS_TTL_MS = 60 * 60_000;
async function getYields(): Promise<Record<string, CoinYield>> {
  if (yieldsCache && Date.now() - yieldsCache.at < YIELDS_TTL_MS) return yieldsCache.value;
  if (!yieldsHttp) return yieldsCache?.value ?? {};
  const value = await fetchYields(yieldsHttp);
  if (Object.keys(value).length > 0) yieldsCache = { value, at: Date.now() };
  return yieldsCache?.value ?? {};
}

/** DCA backtest for a coin over its daily closes (reuses the long-term close cache). */
async function getDcaPlan(
  coinId: string,
  contribUsd: number,
  everyNDays: number,
): Promise<DcaResult | null> {
  const coin: CoinMeta = COIN_CATALOG.find((c) => c.id === coinId) ??
    trackedCoins.find((c) => c.id === coinId) ?? {
      id: coinId,
      symbol: coinId.toUpperCase(),
      name: coinId,
      kind: 'custom',
    };
  const closes = await getClosesCached(coin);
  return dcaBacktest(closes, contribUsd, everyNDays);
}

/** Live USD prices for an arbitrary set of holdings (CoinGecko, Coinbase fallback). */
async function priceHoldings(holdings: Holding[]): Promise<Record<string, number | undefined>> {
  if (holdings.length === 0) return {};
  const coins: CoinMeta[] = holdings.map((h) => ({
    id: h.coinId,
    symbol: h.symbol,
    name: h.name,
    kind: 'custom',
  }));
  let priced = marketHttp ? await fetchMajorCoins(marketHttp, coins) : [];
  if (priced.length === 0 && coinbaseHttp) priced = await fetchCoinbaseSpot(coinbaseHttp, coins);
  const byId: Record<string, number | undefined> = {};
  for (const p of priced) byId[p.id] = p.priceUsd;
  return byId;
}

/** The valued portfolio (holdings priced live). Empty when no DB / no holdings. */
async function getPortfolio(): Promise<PortfolioSummary> {
  if (!db) return computePortfolio([], {});
  const holdings = listHoldings(db);
  const prices = await priceHoldings(holdings);
  return computePortfolio(holdings, prices);
}

/** Chart timeframe → Coinbase granularity, CoinGecko days, and how many candles to keep. */
const CANDLE_TF: Record<
  CandleTimeframe,
  { granularity: CoinbaseGranularity; days: number; limit: number }
> = {
  '1H': { granularity: 60, days: 1, limit: 60 },
  '1D': { granularity: 300, days: 1, limit: 288 },
  '1W': { granularity: 3600, days: 7, limit: 168 },
  '1M': { granularity: 21600, days: 30, limit: 120 },
  '1Y': { granularity: 86400, days: 365, limit: 365 },
};

/** OHLC candles per (coin, timeframe); short TTL for intraday, longer for wide views. */
const candleCache = new Map<string, { value: CandleSeries; at: number }>();

/** Candles for the Charts tab: Coinbase primary (has volume), CoinGecko OHLC fallback. */
async function getCoinCandles(coinId: string, timeframe: CandleTimeframe): Promise<CandleSeries> {
  const key = `${coinId}:${timeframe}`;
  const ttl = timeframe === '1H' || timeframe === '1D' ? 60_000 : 5 * 60_000;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.at < ttl) return cached.value;

  // Resolve from the catalog/tracked set, else synthesize a minimal coin so any
  // CoinGecko id (e.g. a trending coin opened from Markets) still charts via the
  // CoinGecko OHLC fallback (the Coinbase mapping just won't match unknown symbols).
  const coin: CoinMeta = COIN_CATALOG.find((c) => c.id === coinId) ??
    trackedCoins.find((c) => c.id === coinId) ?? {
      id: coinId,
      symbol: coinId.toUpperCase(),
      name: coinId,
      kind: 'custom',
    };
  const cfg = CANDLE_TF[timeframe];

  let candles: Ohlc[] = [];
  let source: CandleSeries['source'] = 'none';
  if (coinbaseHttp && coinbaseProduct(coin)) {
    const cb = await fetchCoinbaseCandles(coinbaseHttp, coin, cfg.granularity);
    if (cb.length > 0) {
      candles = cb.slice(-cfg.limit);
      source = 'coinbase';
    }
  }
  if (candles.length === 0 && marketHttp) {
    const cg = await fetchCoinGeckoOhlc(marketHttp, coin.id, cfg.days);
    if (cg.length > 0) {
      candles = cg;
      source = 'coingecko';
    }
  }

  if (candles.length > 0) {
    const value: CandleSeries = { candles, source };
    candleCache.set(key, { value, at: Date.now() });
    return value;
  }
  return cached?.value ?? { candles: [], source: 'none' }; // serve last good on a failure
}

/** Full daily-close history per coin, cached an hour — shared by signals + sim. */
const closesCache = new Map<string, { closes: number[]; at: number }>();

/**
 * Cached daily closes for one coin; fetches (and caches) if stale/absent.
 * CoinGecko primary, Coinbase candles as the fallback when CoinGecko returns
 * nothing (rate-limited) — keyed by the coin's CoinGecko id.
 */
async function getClosesCached(coin: CoinMeta): Promise<number[]> {
  const c = closesCache.get(coin.id);
  if (c && Date.now() - c.at < LONG_TERM_TTL_MS) return c.closes;
  if (!marketHttp) return c?.closes ?? [];
  let closes = await fetchDailyCloses(marketHttp, coin.id, 365);
  if (closes.length === 0 && coinbaseHttp) {
    closes = await fetchCoinbaseDailyCloses(coinbaseHttp, coin);
  }
  if (closes.length > 0) closesCache.set(coin.id, { closes, at: Date.now() });
  return closesCache.get(coin.id)?.closes ?? [];
}

/** Long-term signals are computed off DAILY closes — cache an hour when complete. */
let longTermCache: { signals: LongTermSignal[]; at: number; complete: boolean } | null = null;
const LONG_TERM_TTL_MS = 60 * 60 * 1000;
/** Short TTL when a fetch was incomplete (some coins 429'd) — retry soon. */
const LONG_TERM_RETRY_TTL_MS = 2 * 60 * 1000;
/** Gap between CoinGecko history calls so the free tier doesn't 429. */
const LONG_TERM_FETCH_GAP_MS = 1200;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Per-major long-term reads: daily closes → trend + buy-the-dip model, joined
 * with the live ticker price/24h. Calls are spaced so CoinGecko's free tier
 * doesn't rate-limit; the result is cached an hour when all coins came back, or
 * briefly when partial so it self-heals. Serves last good on failure.
 */
async function getLongTermSignals(): Promise<LongTermSignal[]> {
  if (longTermCache) {
    const ttl = longTermCache.complete ? LONG_TERM_TTL_MS : LONG_TERM_RETRY_TTL_MS;
    if (Date.now() - longTermCache.at < ttl) return longTermCache.signals;
  }
  if (!marketHttp) return longTermCache?.signals ?? [];

  const coins = longTermCoins();
  const ticker = await getMarketPrices();
  const byId = new Map(ticker.map((c) => [c.id, c]));
  const fearGreed = await getFearGreed(); // market-wide sentiment overlay (cached 10m)
  const now = Date.now();
  const signals: LongTermSignal[] = [];

  for (let i = 0; i < coins.length; i++) {
    const coin = coins[i]!;
    const cached = closesCache.get(coin.id);
    const fresh = cached !== undefined && Date.now() - cached.at < LONG_TERM_TTL_MS;
    if (i > 0 && !fresh) await sleep(LONG_TERM_FETCH_GAP_MS); // space only real fetches
    const closes = await getClosesCached(coin);
    if (closes.length === 0) continue;
    // Overlay the live market Fear & Greed onto the trend read (regime-aware).
    const a = evaluateLongTerm(closes, DEFAULT_LONG_TERM_PARAMS, {
      fearGreed: fearGreed?.value ?? null,
    });
    const live = byId.get(coin.id);
    const unlock = await getUnlockCached(coin); // cached 6h; cheap after first pass
    signals.push({
      id: coin.id,
      symbol: coin.symbol,
      name: coin.name,
      action: a.action,
      rationale: a.rationale,
      priceUsd: live?.priceUsd ?? a.priceUsd,
      change24hPct: live?.change24hPct ?? null,
      pctFromTrend: a.pctFromTrend,
      rsi: a.rsi,
      bull: a.bull,
      spark: closes.slice(-60),
      volatilityPct: a.volatilityPct,
      regime: a.regime,
      backtest: backtestLongTerm(closes),
      unlock,
      asOf: now,
    });
  }

  // Merge this pass over any prior cache (new wins per coin) so partial fetches
  // accumulate toward a complete set instead of clobbering each other. Restrict
  // to the current eligible set so a just-removed coin drops out of the cache too.
  const merged = new Map<string, LongTermSignal>();
  for (const s of longTermCache?.signals ?? []) merged.set(s.id, s);
  for (const s of signals) merged.set(s.id, s);
  const ordered = coins
    .map((c) => merged.get(c.id))
    .filter((s): s is LongTermSignal => s !== undefined);
  const complete = ordered.length === coins.length;

  if (ordered.length > 0) longTermCache = { signals: ordered, at: now, complete };
  return longTermCache?.signals ?? [];
}

/** Run a windowed backtest for one coin (the Simulation tab). Uses cached closes. */
async function runLongTermSim(coinId: string, windowDays: number): Promise<LongTermSim> {
  const eligible = longTermCoins();
  const coin = eligible.find((c) => c.id === coinId) ?? eligible[0] ?? MAJOR_COINS[0]!;
  const closes = await getClosesCached(coin);
  return {
    id: coin.id,
    symbol: coin.symbol,
    name: coin.name,
    windowDays,
    backtest:
      closes.length > 0 ? backtestLongTerm(closes, DEFAULT_LONG_TERM_PARAMS, { windowDays }) : null,
    asOf: Date.now(),
  };
}

/** Snapshot every tracked API's remaining budget for the Network usage tracker. */
function collectApiStatus(): ApiStatus {
  const budgets: ApiBudget[] = [];

  // DexScreener — metered by our own rate limiter; tokens left = requests left
  // before the window refills. This bucket actually depletes as the feed runs.
  const dexRemaining = rateRegistry?.forDomain(DEXSCREENER_HOST).available() ?? DEX_CAPACITY;
  budgets.push({
    id: 'dexscreener',
    label: 'DexScreener',
    note: 'Price, liquidity & market data',
    remaining: dexRemaining,
    capacity: DEX_CAPACITY,
    window: '5 min',
    sessionCount: dexCallCount,
    active: dexCallCount > 0,
  });

  // Solana RPC — the provider's plan governs the real ceiling, which we don't
  // know here; surface the session call count as a running counter instead.
  const rpcCalls = getRpcCallCount();
  budgets.push({
    id: 'rpc',
    label: 'Solana RPC',
    note: 'On-chain mint, authorities & holders',
    remaining: rpcCalls,
    capacity: null,
    window: 'session',
    sessionCount: rpcCalls,
    active: rpcCalls > 0,
  });

  // Coinbase — keyless market-data fallback for the ticker + long-term closes.
  // Only exercised when CoinGecko comes back empty (rate-limited). The public
  // ceiling (~10 req/s) far exceeds our use, so show a running counter.
  budgets.push({
    id: 'coinbase',
    label: 'Coinbase',
    note: 'Price & history fallback',
    remaining: coinbaseCallCount,
    capacity: null,
    window: 'session',
    sessionCount: coinbaseCallCount,
    active: coinbaseCallCount > 0,
  });

  // Fear & Greed (alternative.me) — keyless market-sentiment context.
  budgets.push({
    id: 'feargreed',
    label: 'Fear & Greed',
    note: 'Market sentiment index',
    remaining: fngCallCount,
    capacity: null,
    window: 'session',
    sessionCount: fngCallCount,
    active: fngCallCount > 0,
  });

  // DefiLlama emissions — keyless token-unlock schedules for the majors.
  budgets.push({
    id: 'unlocks',
    label: 'Token Unlocks',
    note: 'Vesting schedules (DefiLlama)',
    remaining: unlockCallCount,
    capacity: null,
    window: 'session',
    sessionCount: unlockCallCount,
    active: unlockCallCount > 0,
  });

  // LunarCrush — metered by the provider's own rate-limit headers, captured on
  // each sentiment fetch. Idle until sentiment is enabled in the pipeline.
  const lc = getLunarCrushUsage();
  budgets.push({
    id: 'lunarcrush',
    label: 'LunarCrush',
    note: 'Social sentiment (optional)',
    remaining: lc.remaining,
    capacity: lc.limit > 0 ? lc.limit : null,
    window: 'rolling',
    sessionCount: lc.totalFetches,
    active: lc.totalFetches > 0,
  });

  return { budgets, sampledAt: Date.now() };
}

/** Ring buffer of the last 200 scored events, newest last. */
const recentEvents: AppPipelineEvent[] = [];
const MAX_RECENT = 200;

function pushRecent(event: AppPipelineEvent): void {
  recentEvents.push(event);
  if (recentEvents.length > MAX_RECENT) recentEvents.shift();
}

/**
 * Tracked "famous person" wallets, kept in memory (address → wallet) so the
 * wallet watcher's onTrade handler can resolve a label without a DB round-trip
 * per event. The DB remains the source of truth; this map mirrors it.
 */
const trackedWallets = new Map<string, TrackedWallet>();

/** Validate a base58 Solana address by attempting to construct a PublicKey. */
function isValidSolanaAddress(address: string): boolean {
  try {
    return Boolean(new PublicKey(address));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#060e07',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  // Open external links in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------------------------------------------------------------------------
// Core initialization
// ---------------------------------------------------------------------------

async function initCore(): Promise<void> {
  const { config } = await loadConfigAsync();
  db = openDatabase(config.databasePath);

  // Warm the tracked-wallet map from the DB so the feed can subscribe to them
  // on its first connection and resolve labels for incoming trades.
  for (const w of listTrackedWallets(db)) trackedWallets.set(w.address, w);

  // Resume (or open) the shared paper-trading portfolio. Live trading (5.8) is
  // not enabled, so we're always in paper mode today; the indicator flips with
  // config the moment it is.
  executionMode = config.paperTradingDefault ? 'paper' : 'live';
  autoTrade = getSetting(AUTO_TRADE_KEY, db) === 'true';
  loadTrackedCoins();
  const signalAccount =
    loadSimAccount(SIGNAL_ACCOUNT_ID, db) ??
    createSimAccount({
      id: SIGNAL_ACCOUNT_ID,
      mode: 'forward',
      startingBalanceSol: PAPER_STARTING_BALANCE_SOL,
    });
  signalSession = createPaperSession({
    account: signalAccount,
    buySizeSol: config.tradeLimits.maxSolPerTrade,
    // Size signal-strategy entries by conviction (cap = maxSolPerTrade). The copy
    // strategy below stays fixed-size — it mirrors a wallet, not our conviction.
    convictionSizing: true,
    exitPolicy: DEFAULT_PAPER_EXIT,
    db,
  });
  const copyAccount =
    loadSimAccount(COPY_ACCOUNT_ID, db) ??
    createSimAccount({
      id: COPY_ACCOUNT_ID,
      mode: 'forward',
      startingBalanceSol: PAPER_STARTING_BALANCE_SOL,
    });
  copySession = createPaperSession({
    account: copyAccount,
    buySizeSol: config.tradeLimits.maxSolPerTrade,
    // Size each mirrored buy by the source wallet's track record (copyDecision
    // sets the buy signal's conviction); proven losers are filtered out upstream.
    convictionSizing: true,
    exitPolicy: DEFAULT_PAPER_EXIT,
    db,
  });

  const rpc = getRpcClient(config.rpcUrl);

  // Route DexScreener through a shared rate limiter (so its token bucket — the
  // "requests left" the UI shows — actually depletes) and a thin counter.
  rateRegistry = createRateLimiterRegistry();
  const dexHttp = createFullHttpClient({
    rateLimiter: rateRegistry.forDomain(DEXSCREENER_HOST),
  });
  const countingDexHttp: HttpClient = {
    getJson<T>(url: string) {
      dexCallCount++;
      return dexHttp.getJson<T>(url);
    },
  };
  const enricher = createDexScreenerEnricher({ httpClient: countingDexHttp });

  // Free, keyless market ticker (CoinGecko) on its own rate-limited client.
  marketHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(COINGECKO_HOST) });
  // Free, keyless fallbacks/context — each on its own per-host rate limiter, with
  // a thin counting wrapper so the Network usage tracker can total their calls.
  const coinbaseBase = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(COINBASE_HOST) });
  coinbaseHttp = {
    getJson<T>(url: string) {
      coinbaseCallCount++;
      return coinbaseBase.getJson<T>(url);
    },
  };
  const fngBase = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(FNG_HOST) });
  fngHttp = {
    getJson<T>(url: string) {
      fngCallCount++;
      return fngBase.getJson<T>(url);
    },
  };
  const unlockBase = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(UNLOCKS_HOST) });
  unlockHttp = {
    getJson<T>(url: string) {
      unlockCallCount++;
      return unlockBase.getJson<T>(url);
    },
  };
  yieldsHttp = createFullHttpClient({ rateLimiter: rateRegistry.forDomain(YIELDS_HOST) });

  // Live thresholds = config, overlaid with any persisted UI overrides. This one
  // object is shared (by reference) with the pipeline and re-eval, so edits from
  // the Settings UI take effect immediately.
  reevalEnricher = enricher;
  activeThresholds = { ...config.thresholds };
  const savedOverrides = getSetting(STRATEGY_KEY, db);
  if (savedOverrides) {
    try {
      Object.assign(activeThresholds, JSON.parse(savedOverrides) as Partial<Thresholds>);
    } catch {
      /* ignore malformed overrides */
    }
  }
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
    thresholds: activeThresholds,
    onScore: (event: PipelineEvent) => {
      const payload: AppPipelineEvent = event;
      pushRecent(payload);
      mainWindow?.webContents.send(IPC.FEED_EVENT, payload);
      // Park fresh low-risk launches for a momentum re-check once they've traded
      // a few minutes (DexScreener has no pair at birth → momentum gate can't
      // confirm yet). This is what lets the signal strategy actually enter.
      trackCandidate(payload);
      // Run the same scored token through the signal strategy; push an update
      // only when it actually traded (most scores produce no trade).
      void signalSession
        ?.handleScore(event.snapshot, event.signals)
        .then((trades) => {
          if (trades.length > 0) emitPaperUpdate();
        })
        .catch((err: unknown) => {
          console.error(
            `[paper] ${event.snapshot.mint}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    },
    onError: (err, mint) => {
      console.error(`[pipeline] ${mint}: ${err.message}`);
    },
  });

  feed = createPumpPortalFeed({
    feedUrl: config.feedUrl,
    onEvent: (event) => {
      // Sample the firehose: drop events that arrive faster than the free APIs
      // can be queried, so RPC/DexScreener stop 429-ing and scoring keeps up.
      const now = Date.now();
      if (now - lastIngestAt < INGEST_MIN_INTERVAL_MS) {
        feedEventsDropped++;
        return;
      }
      lastIngestAt = now;
      feedEventsProcessed++;
      feedLastEventAt = now;
      void pipeline.handleFeedEvent(event);
    },
    onError: (err) => {
      console.error(`[feed] ${err.message}`);
    },
    onStatusChange: (status) => {
      feedStatus = status;
      feedConnectedSince = status === 'connected' ? Date.now() : null;
      console.log(`[feed] ${status}`);
      mainWindow?.webContents.send(IPC.FEED_STATUS, status);
    },
  });

  // Tracked-wallet trades come from the chain, not PumpPortal (whose
  // account-trade feed is now paid). The watcher polls each watched wallet's
  // recent signatures via the RPC we already have. With zero wallets tracked it
  // makes no RPC calls, so it's safe to run from launch — the Dashboard hit feed
  // then works without the user touching the Live Feed tab.
  walletWatcher = createRpcWalletWatcher({
    deps: createRpcWalletWatcherDeps(rpc.connection),
    watchedWallets: [...trackedWallets.keys()],
    onTrade: (event) => {
      const wallet = trackedWallets.get(event.address);
      if (!wallet || !db) return;
      const hit = walletHitFromTrade(event, wallet);
      insertWalletHit(hit, db);
      mainWindow?.webContents.send(IPC.WALLET_HIT, hit);
      // Mirror the move into the copy-smart-money paper strategy.
      void handleCopyTrade(event);
    },
    onError: (err) => {
      console.error(`[wallet-watcher] ${err.message}`);
    },
  });
  walletWatcher.start();

  // Every cycle: re-price each OPEN paper position from a fresh DexScreener
  // quote (so marks move and the exit ladder can fire even when the feed never
  // re-scores that mint), then mark to market and run exits. A held mint with no
  // market data for DEAD_MINT_GRACE cycles is treated as delisted/rugged and
  // marked toward zero — the loss is honest, not frozen at entry.
  markTimer = setInterval(() => {
    void (async () => {
      const sessions = [signalSession, copySession].filter((s): s is PaperSession => s !== null);
      if (sessions.length === 0) return;

      const heldMints = new Set<string>();
      for (const s of sessions) for (const p of s.account().positions) heldMints.add(p.mint);

      for (const mint of heldMints) {
        let md: MarketData | undefined;
        try {
          md = await enricher.fetchMarketData?.(mint);
        } catch {
          md = undefined;
        }
        if (md && md.priceSol !== null && md.liquiditySol !== null) {
          repriceMisses.delete(mint);
          for (const s of sessions) s.refreshPrice(mint, md.priceSol, md.liquiditySol);
        } else {
          const misses = (repriceMisses.get(mint) ?? 0) + 1;
          repriceMisses.set(mint, misses);
          if (misses >= DEAD_MINT_GRACE) {
            for (const s of sessions) s.refreshPrice(mint, 0, 0); // mark the bag to zero
          }
        }
      }

      let changed = false;
      for (const s of sessions) {
        if (s.account().positions.length === 0) continue;
        s.mark();
        const exits = await s.runExits();
        changed = true;
        for (const t of exits) {
          console.log(`[exit] ${t.side} ${t.mint.slice(0, 8)}… ${t.amountSol.toFixed(4)} SOL`);
        }
      }
      // Re-evaluate the daily-loss circuit breaker against the freshly-marked book.
      refreshBreaker();
      if (changed) emitPaperUpdate();

      // Re-check aged candidates for confirmed momentum and buy the ones that
      // now qualify (this is how the signal strategy enters).
      await reevalCandidates();
    })();
  }, MARK_INTERVAL_MS);

  // The token feed does NOT auto-start: on free data tiers, idle streaming burns
  // quota for nothing. It stays disconnected until the user presses Start (Live
  // Feed tab).
}

// ---------------------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle(IPC.ANALYZE, async (_event, mint: string) => {
    // The user-initiated vet runs the deeper fresh-wallet/bundle probe.
    return analyze(mint, { probeFreshWallets: true });
  });

  ipcMain.handle(IPC.FEED_START, () => {
    feed?.start();
  });

  ipcMain.handle(IPC.FEED_STOP, async () => {
    await feed?.stop();
  });

  ipcMain.handle(IPC.FEED_STATUS_GET, () => {
    return feed?.status() ?? feedStatus;
  });

  ipcMain.handle(IPC.API_STATUS, () => collectApiStatus());

  ipcMain.handle(IPC.FEED_RECENT, (_event, limit: number = 100) => {
    return recentEvents.slice(-limit);
  });

  ipcMain.handle(IPC.TOKEN_HISTORY, (_event, mint: string) => {
    if (!db) return [];
    return getTokenHistory(mint, db);
  });

  ipcMain.handle(IPC.TOKEN_SIGNALS, (_event, mint: string) => {
    if (!db) return [];
    return getSignalsForMint(mint, db);
  });

  // ── Tracked "famous person" wallets ──
  ipcMain.handle(IPC.WALLET_LIST, () => {
    if (!db) return [];
    return listTrackedWallets(db);
  });

  ipcMain.handle(IPC.WALLET_ADD, (_event, input: AddWalletInput): AddWalletResult => {
    if (!db) return { ok: false, error: 'Database not ready' };
    const address = input.address.trim();
    const label = input.label.trim();
    if (!isValidSolanaAddress(address)) {
      return { ok: false, error: 'Not a valid Solana wallet address' };
    }
    if (!label) {
      return { ok: false, error: 'A label is required' };
    }
    const wallet: TrackedWallet = {
      address,
      label,
      category: input.category,
      twitter: input.twitter?.trim().replace(/^@/, '') || null,
      notes: input.notes?.trim() || null,
      // Preserve the original addedAt if this wallet already exists.
      addedAt: trackedWallets.get(address)?.addedAt ?? Date.now(),
    };
    upsertTrackedWallet(wallet, db);
    trackedWallets.set(address, wallet);
    walletWatcher?.watchWallets([address]);
    return { ok: true, wallet };
  });

  ipcMain.handle(IPC.WALLET_REMOVE, (_event, address: string) => {
    if (!db) return;
    removeTrackedWallet(address, db);
    trackedWallets.delete(address);
    walletWatcher?.unwatchWallets([address]);
  });

  ipcMain.handle(IPC.WALLET_HITS, (_event, limit: number = 100) => {
    if (!db) return [];
    return getRecentWalletHits(db, limit);
  });

  ipcMain.handle(IPC.WALLET_CURATED, () => CURATED_WALLETS);

  ipcMain.handle(IPC.WALLET_STATS, () => {
    if (!db) return [];
    return rankWallets(listTrackedWallets(db), getAllWalletHits(db));
  });

  ipcMain.handle(IPC.DEPLOYER_LEADERBOARD, () => (db ? getDeployerLeaderboard(db) : []));

  // ── Paper-trading strategies + execution mode ──
  ipcMain.handle(IPC.PAPER_SUMMARY, () => paperStrategies());

  ipcMain.handle(IPC.EXEC_MODE, (): ExecutionMode => executionMode);

  ipcMain.handle(IPC.MARKET_PRICES, () => getMarketPrices());

  ipcMain.handle(IPC.FEAR_GREED, () => getFearGreed());

  ipcMain.handle(IPC.COIN_CANDLES, (_event, coinId: string, timeframe: CandleTimeframe) =>
    getCoinCandles(coinId, timeframe),
  );

  ipcMain.handle(IPC.MARKETS, () => getMarkets());
  ipcMain.handle(IPC.TRENDING, () => getTrending());
  ipcMain.handle(IPC.YIELDS, () => getYields());
  ipcMain.handle(IPC.DCA_PLAN, (_event, coinId: string, contribUsd: number, everyNDays: number) =>
    getDcaPlan(coinId, contribUsd, everyNDays),
  );
  ipcMain.handle(IPC.CIRCUIT_BREAKER, (): CircuitBreakerStatus => {
    refreshBreaker();
    return {
      level: breaker.level,
      drawdownPct: breaker.drawdownPct,
      limitPct: DAILY_LOSS_LIMIT_PCT,
    };
  });

  // ── Portfolio (manual holdings book) ──
  ipcMain.handle(IPC.PORTFOLIO_GET, () => getPortfolio());

  ipcMain.handle(IPC.PORTFOLIO_ADD, (_event, input: HoldingInput): Promise<PortfolioSummary> => {
    if (db && input && typeof input.coinId === 'string' && input.amount > 0) {
      upsertHolding(
        {
          coinId: input.coinId,
          symbol: input.symbol,
          name: input.name,
          amount: input.amount,
          avgCostUsd: Math.max(0, input.avgCostUsd),
          addedAt: Date.now(),
        },
        db,
      );
    }
    return getPortfolio();
  });

  ipcMain.handle(IPC.PORTFOLIO_REMOVE, (_event, coinId: string): Promise<PortfolioSummary> => {
    if (db && typeof coinId === 'string') removeHolding(coinId, db);
    return getPortfolio();
  });

  // ── Tracked-coin selection (drives ticker + long-term + simulation) ──
  ipcMain.handle(IPC.COINS_GET, () => ({ catalog: COIN_CATALOG, tracked: trackedCoins }));

  ipcMain.handle(IPC.COINS_SET, (_event, list: unknown[]): CoinMeta[] =>
    setTrackedCoins(Array.isArray(list) ? list : []),
  );

  ipcMain.handle(
    IPC.COINS_SEARCH,
    (_event, query: string): Promise<CoinSearchResult[]> =>
      marketHttp ? searchCoins(marketHttp, query) : Promise.resolve([]),
  );

  ipcMain.handle(IPC.FEED_HEALTH, () => getFeedHealth());

  ipcMain.handle(IPC.LONG_TERM, () => getLongTermSignals());

  ipcMain.handle(IPC.LONG_TERM_SIM, (_event, coinId: string, windowDays: number) =>
    runLongTermSim(coinId, windowDays),
  );

  ipcMain.handle(IPC.STRATEGY_GET, (): StrategySettings => strategySettingsView());

  ipcMain.handle(IPC.STRATEGY_SET, (_event, patch: Partial<StrategySettings>): StrategySettings => {
    if (activeThresholds) {
      // Mutate in place so the pipeline + re-eval (same reference) pick it up live.
      if (typeof patch.requireMomentumForBuy === 'boolean')
        activeThresholds.requireMomentumForBuy = patch.requireMomentumForBuy;
      if (typeof patch.minPriceChangePctM5 === 'number')
        activeThresholds.minPriceChangePctM5 = patch.minPriceChangePctM5;
      if (typeof patch.riskScoreBuyAtOrBelow === 'number')
        activeThresholds.riskScoreBuyAtOrBelow = patch.riskScoreBuyAtOrBelow;
      if (typeof patch.minLiquiditySolForBuy === 'number')
        activeThresholds.minLiquiditySolForBuy = patch.minLiquiditySolForBuy;
      if (typeof patch.requireBuyCatalyst === 'boolean')
        activeThresholds.requireBuyCatalyst = patch.requireBuyCatalyst;
    }
    const view = strategySettingsView();
    if (db) setSetting(STRATEGY_KEY, JSON.stringify(view), db);
    return view;
  });

  ipcMain.handle(IPC.EXPORT_CLOSED_TRADES, async () => {
    const rows = allClosedTrades();
    if (rows.length === 0)
      return {
        ok: false,
        count: 0,
        error: 'No closed trades yet — the strategies haven’t exited a position.',
      };
    const opts = {
      title: 'Export closed trades',
      defaultPath: `pumpdeck-closed-trades-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    };
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, opts)
      : await dialog.showSaveDialog(opts);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      writeFileSync(result.filePath, closedTradesCsv(rows), 'utf8');
      return { ok: true, path: result.filePath, count: rows.length };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(IPC.AUTO_TRADE_GET, () => autoTrade);

  ipcMain.handle(IPC.AUTO_TRADE_SET, (_event, enabled: boolean): boolean => {
    autoTrade = Boolean(enabled);
    if (db) setSetting(AUTO_TRADE_KEY, autoTrade ? 'true' : 'false', db);
    return autoTrade;
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

app.whenReady().then(async () => {
  registerIpc();
  createWindow();
  await initCore().catch((err: unknown) => {
    console.error('[main] core init failed:', err);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (markTimer) clearInterval(markTimer);
    walletWatcher?.stop();
    feed?.stop().finally(() => app.quit());
  }
});
