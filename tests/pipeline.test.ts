import { describe, it, expect, vi, beforeEach } from 'vitest';
import { openDatabase, type Db } from '../src/core/storage';
import { createTokenSnapshotCache, createRiskReportCache } from '../src/core/cache';
import { createSemaphore } from '../src/core/concurrency';
import { createPipeline, type PipelineEvent } from '../src/core/pipeline';
import type { RpcClient, MintInfo } from '../src/core/rpc';
import type { TokenFeedEvent } from '../src/core/ingestion/websocket';
import type { Connection } from '@solana/web3.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MINT = 'So11111111111111111111111111111111111111112';
const DEPLOYER = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

function makeMintInfo(overrides: Partial<MintInfo> = {}): MintInfo {
  return {
    mint: MINT,
    decimals: 6,
    supply: '1000000000',
    mintAuthority: null,
    freezeAuthority: null,
    isInitialized: true,
    tokenProgram: 'token',
    riskyExtensions: [],
    ...overrides,
  };
}

function makeMockRpc(mintInfo?: Partial<MintInfo>): RpcClient {
  return {
    connection: {} as unknown as Connection,
    getAccountInfo: vi.fn().mockResolvedValue(null),
    getMintInfo: vi.fn().mockResolvedValue(makeMintInfo(mintInfo)),
    getTokenHolders: vi.fn().mockResolvedValue([]),
    getMultipleAccounts: vi.fn().mockResolvedValue([]),
    getTokenAccountOwners: vi.fn().mockResolvedValue([]),
    getSignatureCount: vi.fn().mockResolvedValue(0),
  };
}

function makeFeedEvent(mint = MINT, receivedAt = Date.now()): TokenFeedEvent {
  return {
    mint,
    raw: { mint, name: 'TestToken', symbol: 'TT', traderPublicKey: DEPLOYER },
    receivedAt,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
});

describe('createPipeline — onScore callback', () => {
  it('calls onScore with snapshot, report, deployer, and processingMs', async () => {
    const events: PipelineEvent[] = [];
    const rpc = makeMockRpc();
    const pipeline = createPipeline({
      rpc,
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => events.push(e),
    });

    await pipeline.handleFeedEvent(makeFeedEvent());

    expect(events).toHaveLength(1);
    const evt = events[0]!;
    expect(evt.snapshot.mint).toBe(MINT);
    expect(evt.report.mint).toBe(MINT);
    expect(evt.report.score).toBeTypeOf('number');
    expect(evt.processingMs).toBeGreaterThanOrEqual(0);
  });

  it('sets source to "websocket" on the snapshot', async () => {
    const events: PipelineEvent[] = [];
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => events.push(e),
    });

    await pipeline.handleFeedEvent(makeFeedEvent());
    expect(events[0]!.snapshot.source).toBe('websocket');
  });

  it('flags risk when mint authority is still active', async () => {
    const events: PipelineEvent[] = [];
    const rpc = makeMockRpc({ mintAuthority: DEPLOYER });
    const pipeline = createPipeline({
      rpc,
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => events.push(e),
    });

    await pipeline.handleFeedEvent(makeFeedEvent());
    const report = events[0]!.report;
    const mintCheck = report.checks.find((c) => c.id === 'mint_authority_revoked');
    expect(mintCheck?.status).toBe('fail');
    expect(report.score).toBeGreaterThan(0);
  });
});

describe('createPipeline — DB persistence', () => {
  it('writes a row to the tokens table', async () => {
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: () => {},
    });

    await pipeline.handleFeedEvent(makeFeedEvent());

    const row = db.prepare('SELECT mint FROM tokens WHERE mint = ?').get(MINT) as
      | { mint: string }
      | undefined;
    expect(row?.mint).toBe(MINT);
  });

  it('writes a row to the risk_reports table', async () => {
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: () => {},
    });

    await pipeline.handleFeedEvent(makeFeedEvent());

    const row = db.prepare('SELECT score FROM risk_reports WHERE mint = ?').get(MINT) as
      | { score: number }
      | undefined;
    expect(row?.score).toBeTypeOf('number');
  });
});

describe('createPipeline — deployer tracking', () => {
  it('increments deployer launch count when deployerWallet is known', async () => {
    // The enricher would normally set deployerWallet; here we mock getMintInfo
    // but snapshot.deployerWallet will be null since no enricher is attached.
    // To test deployer increment, attach a stub enricher that provides it.
    const enricher = {
      fetchCreation: vi.fn().mockResolvedValue({
        createdAt: Date.now(),
        deployerWallet: DEPLOYER,
        signature: 'sig',
      }),
    };

    const events: PipelineEvent[] = [];
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      enricher,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => events.push(e),
    });

    await pipeline.handleFeedEvent(makeFeedEvent());
    expect(events[0]!.deployer.wallet).toBe(DEPLOYER);
    expect(events[0]!.deployer.tokensLaunched).toBe(1);

    const row = db
      .prepare('SELECT tokens_launched FROM deployers WHERE wallet = ?')
      .get(DEPLOYER) as { tokens_launched: number } | undefined;
    expect(row?.tokens_launched).toBe(1);
  });

  it('returns empty deployer profile when deployerWallet is null', async () => {
    const events: PipelineEvent[] = [];
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => events.push(e),
    });

    // No traderPublicKey in the raw payload and no creation enricher → the
    // snapshot's deployerWallet stays null, so the pipeline returns EMPTY_DEPLOYER.
    const noDeployer: TokenFeedEvent = {
      mint: MINT,
      raw: { mint: MINT, name: 'TestToken', symbol: 'TT' },
      receivedAt: Date.now(),
    };
    await pipeline.handleFeedEvent(noDeployer);
    expect(events[0]!.deployer.wallet).toBe('');
    expect(events[0]!.deployer.tokensLaunched).toBe(0);
  });
});

describe('createPipeline — error handling', () => {
  it('calls onError and does NOT call onScore when DB is closed (upsert throws)', async () => {
    const scored: PipelineEvent[] = [];
    const errors: { err: Error; mint: string }[] = [];

    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: (e) => scored.push(e),
      onError: (err, mint) => errors.push({ err, mint }),
    });

    // Close DB so upsertTokenSnapshot throws after snapshot+report are ready.
    db.close();
    await pipeline.handleFeedEvent(makeFeedEvent());

    expect(scored).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.mint).toBe(MINT);
  });

  it('does not throw when onError is not provided and DB throws', async () => {
    const pipeline = createPipeline({
      rpc: makeMockRpc(),
      db,
      snapshotCache: createTokenSnapshotCache(),
      riskCache: createRiskReportCache(),
      semaphore: createSemaphore(5),
      onScore: () => {},
    });

    db.close();
    await expect(pipeline.handleFeedEvent(makeFeedEvent())).resolves.toBeUndefined();
  });
});

describe('createPipeline — caching', () => {
  it('serves second event from snapshot cache, skipping RPC', async () => {
    const rpc = makeMockRpc();
    const snapshotCache = createTokenSnapshotCache();
    const riskCache = createRiskReportCache();
    const semaphore = createSemaphore(5);

    const pipeline = createPipeline({
      rpc,
      db,
      snapshotCache,
      riskCache,
      semaphore,
      onScore: () => {},
    });

    await pipeline.handleFeedEvent(makeFeedEvent(MINT, Date.now() - 100));
    await pipeline.handleFeedEvent(makeFeedEvent(MINT, Date.now()));

    // getMintInfo should only have been called once (second hit from cache)
    expect(rpc.getMintInfo).toHaveBeenCalledTimes(1);
  });
});
