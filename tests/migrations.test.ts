import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  upsertDailyCloses,
  listDailyCloses,
  latestDailyCloseTime,
  upsertMarketBarsV2,
  listMarketBarsV2,
  upsertMarketHistory,
  listMarketHistory,
  latestMarketHistoryDay,
  upsertGlobalMarketHistory,
  listGlobalMarketHistory,
  saveCoinGeckoConnection,
  getCoinGeckoConnection,
  saveResearchRun,
  listResearchRuns,
  finalizeInterruptedResearchRuns,
  saveResearchJob,
  getResearchJob,
  listResearchJobs,
  recoverInterruptedResearchJobs,
  ensureWalletSchedule,
  acquireWalletScheduleLease,
  releaseWalletScheduleLease,
  getWalletSchedule,
  saveWalletRiskState,
  getWalletRiskState,
  saveWalletRiskProfile,
  getWalletRiskProfile,
  saveWalletDecisionRun,
  getWalletDecisionRun,
  appendWalletRunAudit,
  listWalletRunAudits,
  savePaperOrder,
  savePaperFill,
  countPaperOrders,
  countPaperFills,
  savePaperOrderV2,
  appendPaperOrderEvent,
  savePaperFillV2,
  appendPaperLedgerEntry,
  replacePaperBalances,
  listPaperBalances,
  saveProductRuleSnapshotV3,
  savePaperOrderV3,
  appendPaperOrderEventV3,
  commitPaperFillV3,
  listPaperBalancesV3,
  recoverInterruptedPaperOrdersV3,
  upsertCanonicalAssetMapping,
  stageCoinbaseImport,
  listCoinbaseImportDiscrepancies,
  loadStagedCoinbaseImport,
  resolveCoinbaseImportDiscrepancies,
  finalizeCoinbaseImportJob,
  activateWalletSafetyStop,
  acknowledgeWalletSafetyStop,
  getWalletSafetyStop,
  listWalletSafetyStopEvents,
  migrations,
  type Db,
} from '../src/core/storage';

function tableNames(db: Db): Set<string> {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

describe('schema migrations', () => {
  it('drops the inert memecoin tables but keeps the kokincrypto ledger', () => {
    const db = openDatabase(':memory:');
    const tables = tableNames(db);

    for (const dead of [
      'tokens',
      'deployers',
      'trades',
      'risk_reports',
      'token_history',
      'signals',
      'sim_accounts',
      'sim_positions',
      'sim_equity',
      'tracked_wallets',
      'wallet_hits',
    ]) {
      expect(tables.has(dead), `${dead} should be dropped`).toBe(false);
    }

    for (const kept of [
      'app_settings',
      'tax_lots',
      'disposals',
      'allocation_targets',
      'portfolio_snapshots',
      'user_disclaimer_acceptances',
      'daily_closes',
      'market_history_daily',
      'global_market_history_daily',
      'coingecko_connection',
      'research_runs',
      'research_jobs',
      'research_job_events',
      'wallet_schedule_lease',
      'wallet_risk_state',
      'wallet_execution_journal',
      'paper_orders',
      'paper_fills',
      'market_bars_v2',
      'paper_orders_v2',
      'paper_order_events',
      'paper_fills_v2',
      'paper_ledger_entries',
      'paper_balances',
      'paper_product_rules',
      'wallet_risk_profiles',
      'wallet_decision_runs',
      'canonical_assets',
      'asset_provider_mappings',
      'asset_aliases',
      'coinbase_import_jobs',
      'coinbase_import_stage_lots',
      'coinbase_import_stage_disposals',
      'coinbase_import_discrepancies',
      'wallet_safety_stop_state',
      'wallet_safety_stop_events',
      'paper_orders_v3',
      'paper_order_events_v3',
      'paper_fills_v3',
      'paper_ledger_entries_v3',
      'paper_balances_v3',
      'paper_product_rule_snapshots_v3',
      'asset_mapping_events',
      'runtime_incidents',
    ]) {
      expect(tables.has(kept), `${kept} should exist`).toBe(true);
    }
    db.close();
  });

  it('backs up an existing previous-schema database before forward migration', () => {
    const directory = mkdtempSync(join(tmpdir(), 'kokin-migration-'));
    const path = join(directory, 'wallet.db');
    try {
      const old = openDatabase(path, {
        migrations: migrations.filter((migration) => migration.version <= 17),
      });
      old.prepare("INSERT INTO app_settings (key, value) VALUES ('preserved', 'yes')").run();
      old.close();

      const migrated = openDatabase(path);
      expect(migrated.pragma('user_version', { simple: true })).toBe(28);
      expect(migrated.prepare("SELECT value FROM app_settings WHERE key = 'preserved'").get()).toEqual(
        { value: 'yes' },
      );
      migrated.close();
      expect(
        readdirSync(directory).some((name) => name.startsWith('wallet.db.pre-migration-v17-')),
      ).toBe(true);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('migrates representative v24 stops forward without silently clearing them', () => {
    const directory = mkdtempSync(join(tmpdir(), 'kokin-migration-v24-'));
    const path = join(directory, 'wallet.db');
    try {
      const old = openDatabase(path, {
        migrations: migrations.filter((migration) => migration.version <= 24),
      });
      saveWalletRiskState(
        {
          profileId: 'wallet-a',
          stage: 'hard_stop',
          dailyPeakUsd: 100,
          rollingPeakUsd: 100,
          lifetimePeakUsd: 100,
          hardStopped: true,
          reason: 'Existing drawdown stop.',
          updatedAt: 123,
        },
        old,
      );
      old.prepare("INSERT INTO app_settings (key, value) VALUES ('kill_switch', '1')").run();
      old.close();

      const migrated = openDatabase(path);
      expect(migrated.pragma('user_version', { simple: true })).toBe(28);
      expect(getWalletSafetyStop('wallet-a', migrated)).toMatchObject({
        active: true,
        kind: 'legacy_hard_stop',
        reason: 'Existing drawdown stop.',
        triggeredAt: 123,
      });
      expect(getWalletSafetyStop('legacy', migrated)).toMatchObject({
        active: true,
        kind: 'manual_kill',
      });
      expect(
        migrated.prepare("PRAGMA table_info('coinbase_import_jobs')").all(),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'completion_state' }),
          expect.objectContaining({ name: 'dataset_hash' }),
        ]),
      );
      migrated.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('durable research jobs', () => {
  it('persists immutable snapshots and requeues interrupted workers', () => {
    const db = openDatabase(':memory:');
    saveResearchJob(
      {
        id: 'job-1',
        kind: 'matrix',
        status: 'running',
        createdAt: 10,
        startedAt: 20,
        completedAt: null,
        requestJson: '{"config":{"seed":1}}',
        snapshotJson: '{"histories":{}}',
        progressJson: '{"percent":50}',
        resultJson: null,
        error: null,
      },
      db,
    );
    expect(listResearchJobs(db)).toHaveLength(1);
    expect(recoverInterruptedResearchJobs(30, db)).toEqual({ requeued: 1, failed: 0 });
    expect(getResearchJob('job-1', db)).toMatchObject({
      status: 'queued',
      startedAt: null,
      snapshotJson: '{"histories":{}}',
    });
    db.close();
  });

  it('fails an interrupted job that has no resumable snapshot', () => {
    const db = openDatabase(':memory:');
    saveResearchJob(
      {
        id: 'job-2',
        kind: 'matrix',
        status: 'running',
        createdAt: 10,
        startedAt: 20,
        completedAt: null,
        requestJson: '{}',
        snapshotJson: null,
        progressJson: '{}',
        resultJson: null,
        error: null,
      },
      db,
    );
    expect(recoverInterruptedResearchJobs(30, db)).toEqual({ requeued: 0, failed: 1 });
    expect(getResearchJob('job-2', db)).toMatchObject({
      status: 'failed',
      completedAt: 30,
    });
    db.close();
  });

  it('marks tampered stored research snapshots as inspectable integrity failures', () => {
    const db = openDatabase(':memory:');
    saveResearchJob(
      {
        id: 'job-tampered',
        kind: 'matrix',
        status: 'queued',
        createdAt: 10,
        startedAt: null,
        completedAt: null,
        requestJson: '{}',
        snapshotJson: '{"immutable":true}',
        progressJson: '{}',
        resultJson: null,
        error: null,
      },
      db,
    );
    db.prepare("UPDATE research_jobs SET snapshot_json = '{\"immutable\":false}' WHERE id = ?").run(
      'job-tampered',
    );
    expect(getResearchJob('job-tampered', db)).toMatchObject({
      status: 'failed',
      errorCode: 'integrity_mismatch',
      error: expect.stringContaining('integrity validation failed'),
    });
    db.close();
  });
});

describe('wallet scheduler storage', () => {
  it('requires an audited reason to clear a durable wallet safety stop', () => {
    const db = openDatabase(':memory:');
    activateWalletSafetyStop(
      {
        eventId: 'stop-1',
        profileId: 'wallet-a',
        kind: 'manual_kill',
        reason: 'User halted paper automation.',
        at: 100,
      },
      db,
    );
    expect(getWalletSafetyStop('wallet-a', db)).toMatchObject({
      active: true,
      triggeredAt: 100,
    });
    expect(() =>
      acknowledgeWalletSafetyStop(
        { eventId: 'ack-bad', profileId: 'wallet-a', reason: '', at: 200 },
        db,
      ),
    ).toThrow('acknowledgement reason');
    expect(getWalletSafetyStop('wallet-a', db)?.active).toBe(true);
    acknowledgeWalletSafetyStop(
      {
        eventId: 'ack-1',
        profileId: 'wallet-a',
        reason: 'Reviewed the stop and corrected the paper configuration.',
        at: 300,
      },
      db,
    );
    expect(getWalletSafetyStop('wallet-a', db)).toMatchObject({
      active: false,
      acknowledgedAt: 300,
    });
    expect(listWalletSafetyStopEvents('wallet-a', 10, db)).toEqual([
      expect.objectContaining({ action: 'acknowledged', reason: expect.stringContaining('Reviewed') }),
      expect.objectContaining({ action: 'activated', reason: expect.stringContaining('halted') }),
    ]);
    db.close();
  });

  it('suppresses duplicate owners until a lease expires and persists the next run', () => {
    const db = openDatabase(':memory:');
    ensureWalletSchedule('wallet-a', 100, db);
    expect(acquireWalletScheduleLease('wallet-a', 'owner-1', 100, 50, db)?.state).toBe('running');
    expect(acquireWalletScheduleLease('wallet-a', 'owner-2', 120, 50, db)).toBeNull();
    expect(acquireWalletScheduleLease('wallet-a', 'owner-2', 151, 50, db)?.ownerId).toBe(
      'owner-2',
    );
    expect(
      releaseWalletScheduleLease('wallet-a', 'owner-2', 500, 'idle', null, 151, db),
    ).toBe(true);
    expect(getWalletSchedule('wallet-a', db)).toMatchObject({
      ownerId: null,
      nextRunAt: 500,
      lastRunAt: 151,
      state: 'idle',
    });
    db.close();
  });

  it('keeps risk and append-only audits wallet scoped and idempotent by event id', () => {
    const db = openDatabase(':memory:');
    saveWalletRiskState(
      {
        profileId: 'wallet-a',
        stage: 'hard_stop',
        dailyPeakUsd: 100,
        rollingPeakUsd: 110,
        lifetimePeakUsd: 120,
        hardStopped: true,
        reason: 'test',
        updatedAt: 200,
      },
      db,
    );
    expect(getWalletRiskState('wallet-a', db)).toMatchObject({
      stage: 'hard_stop',
      hardStopped: true,
    });
    const audit = {
      id: 'audit-1',
      profileId: 'wallet-a',
      runId: 'run-1',
      at: 200,
      kind: 'decision',
      status: 'completed',
      detailJson: '{"paperOnly":true}',
    };
    expect(appendWalletRunAudit(audit, db)).toBe(true);
    expect(appendWalletRunAudit({ ...audit, id: 'audit-2' }, db)).toBe(true);
    expect(appendWalletRunAudit(audit, db)).toBe(false);
    expect(listWalletRunAudits('wallet-a', 10, db)).toHaveLength(2);
    expect(listWalletRunAudits('wallet-b', 10, db)).toHaveLength(0);
    db.close();
  });

  it('persists versioned wallet risk profiles and immutable decision snapshots', () => {
    const db = openDatabase(':memory:');
    saveWalletRiskProfile(
      {
        profileId: 'wallet-a',
        version: 'wallet-risk-v1',
        profileJson: '{"maxDailyDrawdownPct":2}',
        updatedAt: 10,
      },
      db,
    );
    expect(getWalletRiskProfile('wallet-a', db)).toMatchObject({
      version: 'wallet-risk-v1',
    });
    const prepared = {
      id: 'run-stable',
      profileId: 'wallet-a',
      scheduledFor: 100,
      strategyVersion: 'wallet-trendvol-v1',
      snapshotHash: 'abc',
      snapshotJson: '{"paperOnly":true}',
      status: 'prepared' as const,
      createdAt: 100,
      updatedAt: 100,
      error: null,
    };
    saveWalletDecisionRun(prepared, db);
    saveWalletDecisionRun({ ...prepared, status: 'completed', updatedAt: 101 }, db);
    expect(getWalletDecisionRun('run-stable', db)).toMatchObject({
      status: 'completed',
      snapshotHash: 'abc',
      snapshotJson: '{"paperOnly":true}',
    });
    db.close();
  });

  it('persists wallet-scoped paper order and fill states', () => {
    const db = openDatabase(':memory:');
    savePaperOrder(
      {
        id: 'order-1',
        profileId: 'wallet-a',
        runId: 'run-1',
        assetId: 'BTC',
        side: 'buy',
        quantity: 0.01,
        notionalUsd: 100,
        state: 'submitted',
        reason: null,
        createdAt: 100,
        updatedAt: 100,
      },
      db,
    );
    savePaperOrder(
      {
        id: 'order-1',
        profileId: 'wallet-a',
        runId: 'run-1',
        assetId: 'BTC',
        side: 'buy',
        quantity: 0.01,
        notionalUsd: 100,
        state: 'filled',
        reason: null,
        createdAt: 100,
        updatedAt: 101,
      },
      db,
    );
    savePaperFill(
      {
        id: 'fill-1',
        orderId: 'order-1',
        profileId: 'wallet-a',
        filledAt: 101,
        quantity: 0.01,
        priceUsd: 10_000,
        feeUsd: 0.4,
      },
      db,
    );
    expect(countPaperOrders('wallet-a', db)).toBe(1);
    expect(countPaperFills('wallet-a', db)).toBe(1);
    expect(countPaperOrders('wallet-b', db)).toBe(0);
    db.close();
  });

  it('persists v2 order events, decimal fills, balanced ledger rows, and balances', () => {
    const db = openDatabase(':memory:');
    savePaperOrderV2(
      {
        id: 'order-v2',
        profileId: 'wallet-a',
        runId: 'run-v2',
        assetId: 'BTC',
        productId: 'BTC-USD',
        side: 'buy',
        requestedQuantity: '0.001',
        requestedUsd: '100',
        state: 'filled',
        reason: null,
        createdAt: 1,
        updatedAt: 2,
      },
      db,
    );
    expect(
      appendPaperOrderEvent(
        {
          id: 'event-v2',
          orderId: 'order-v2',
          profileId: 'wallet-a',
          sequence: 0,
          state: 'created',
          at: 1,
          detailJson: '{}',
        },
        db,
      ),
    ).toBe(true);
    savePaperFillV2(
      {
        id: 'fill-v2',
        orderId: 'order-v2',
        profileId: 'wallet-a',
        quantity: '0.001',
        priceUsd: '100000',
        feeUsd: '0.85',
        filledAt: 2,
      },
      db,
    );
    appendPaperLedgerEntry(
      {
        id: 'ledger-v2',
        profileId: 'wallet-a',
        runId: 'run-v2',
        fillId: 'fill-v2',
        account: 'cost',
        assetId: null,
        amountUsd: '0.85',
        quantity: null,
        at: 2,
      },
      db,
    );
    replacePaperBalances(
      'wallet-a',
      [
        { assetId: 'BTC', quantity: '0.001' },
        { assetId: 'USD', quantity: '10.25' },
      ],
      2,
      db,
    );
    expect(listPaperBalances('wallet-a', db)).toEqual([
      { assetId: 'BTC', quantity: '0.001', updatedAt: 2 },
      { assetId: 'USD', quantity: '10.25', updatedAt: 2 },
    ]);
    db.close();
  });

  it('commits v3 fills, ledger postings, and balances atomically and idempotently', () => {
    const db = openDatabase(':memory:');
    saveProductRuleSnapshotV3(
      {
        id: 'rules-v3',
        productId: 'BTC-USD',
        productType: 'SPOT',
        status: 'online',
        tradingDisabled: false,
        cancelOnly: false,
        limitOnly: false,
        postOnly: false,
        viewOnly: false,
        baseIncrement: '0.00000001',
        quoteIncrement: '0.01',
        priceIncrement: '0.01',
        baseMinSize: '0.00000001',
        baseMaxSize: null,
        quoteMinSize: '1',
        quoteMaxSize: null,
        source: 'coinbase',
        retrievedAt: 1,
        responseHash: 'a'.repeat(64),
      },
      db,
    );
    const order = {
      id: 'order-v3',
      profileId: 'wallet-a',
      runId: 'run-v3',
      productId: 'BTC-USD',
      canonicalAssetId: 'BTC',
      side: 'sell' as const,
      requestedQuantity: '0.1',
      requestedNotional: '100',
      state: 'proposed' as const,
      productRuleSnapshotId: 'rules-v3',
      decisionSnapshotHash: 'b'.repeat(64),
      reason: null,
      createdAt: 1,
      updatedAt: 1,
    };
    savePaperOrderV3(order, db);
    appendPaperOrderEventV3(
      {
        id: 'event-v3-0',
        orderId: order.id,
        profileId: order.profileId,
        sequence: 0,
        state: 'proposed',
        at: 1,
        detailJson: '{}',
      },
      db,
    );
    savePaperOrderV3({ ...order, state: 'risk_approved', updatedAt: 2 }, db);
    savePaperOrderV3({ ...order, state: 'submission_pending', updatedAt: 3 }, db);
    savePaperOrderV3({ ...order, state: 'submitted', updatedAt: 4 }, db);
    db.prepare(
      `INSERT INTO paper_balances_v3 (profile_id, asset_id, quantity_text, updated_at)
       VALUES ('wallet-a', 'BTC', '1', 1)`,
    ).run();
    const fill = {
      id: 'fill-v3',
      orderId: order.id,
      profileId: order.profileId,
      quantity: '0.1',
      executionPrice: '999',
      notional: '99.9',
      venueFee: '0.2',
      spreadCost: '0.01',
      slippageCost: '0.05',
      impactCost: '0.04',
      filledAt: 5,
      marketSnapshotHash: 'c'.repeat(64),
    };
    const entries = [
      { account: 'cash' as const, assetId: 'USD', amountUsd: '99.7', quantity: '0' },
      { account: 'venue_fee' as const, assetId: null, amountUsd: '0.2', quantity: '0' },
      { account: 'asset' as const, assetId: 'BTC', amountUsd: '-99.9', quantity: '-0.1' },
    ];
    expect(commitPaperFillV3(fill, order.runId, entries, db)).toBe(true);
    expect(commitPaperFillV3(fill, order.runId, entries, db)).toBe(false);
    expect(recoverInterruptedPaperOrdersV3('wallet-a', 6, db)).toEqual({
      reconciled: 1,
      blocked: 0,
    });
    expect(listPaperBalancesV3('wallet-a', db)).toEqual([
      { profileId: 'wallet-a', assetId: 'BTC', quantity: '0.9', updatedAt: 5 },
      { profileId: 'wallet-a', assetId: 'USD', quantity: '99.7', updatedAt: 5 },
    ]);
    expect(() =>
      savePaperOrderV3({ ...order, state: 'risk_approved', updatedAt: 7 }, db),
    ).toThrow('Illegal paper order transition');
    db.close();
  });
});

describe('CoinGecko research storage', () => {
  it('keeps source-aware market/global history and connection metadata separate', () => {
    const db = openDatabase(':memory:');
    upsertMarketHistory(
      [
        {
          assetId: 'bitcoin',
          dayS: 86_400,
          open: 9,
          high: 12,
          low: 8,
          close: 11,
          marketCapUsd: 1_000,
          volume24hUsd: 100,
          source: 'coingecko',
          fetchedAt: 10,
        },
      ],
      db,
    );
    db.prepare(
      `INSERT INTO market_history_daily
       (source, asset_id, day_s, open, high, low, close, market_cap_usd, volume_24h_usd, fetched_at)
       VALUES ('coinbase', 'bitcoin', 86400, 1, 1, 1, 999, NULL, NULL, 10)`,
    ).run();
    expect(listMarketHistory('bitcoin', db)).toHaveLength(1);
    expect(listMarketHistory('bitcoin', db)[0]!.close).toBe(11);
    expect(latestMarketHistoryDay('bitcoin', db)).toBe(86_400);

    upsertGlobalMarketHistory(
      [
        {
          dayS: 86_400,
          marketCapUsd: 10_000,
          volume24hUsd: 500,
          source: 'coingecko',
          fetchedAt: 10,
        },
      ],
      db,
    );
    expect(listGlobalMarketHistory(db)).toMatchObject([
      { marketCapUsd: 10_000, volume24hUsd: 500 },
    ]);

    saveCoinGeckoConnection(
      {
        plan: 'Analyst',
        rateLimitPerMinute: 500,
        monthlyCredits: 500_000,
        remainingCredits: 499_000,
        currentMonthlyCalls: 1_000,
        maximumHistoryYears: 13,
      },
      123,
      db,
    );
    expect(getCoinGeckoConnection(db)).toMatchObject({
      connected: true,
      plan: 'Analyst',
      checkedAt: 123,
    });
    db.close();
  });

  it('round-trips reproducible run manifests and terminal states', () => {
    const db = openDatabase(':memory:');
    saveResearchRun(
      {
        id: 'r1',
        status: 'running',
        createdAt: 1,
        completedAt: null,
        manifestJson: '{"seed":1}',
        resultJson: null,
        error: null,
      },
      db,
    );
    saveResearchRun(
      {
        id: 'r1',
        status: 'cancelled',
        createdAt: 1,
        completedAt: 2,
        manifestJson: '{"seed":1}',
        resultJson: '{"status":"cancelled"}',
        error: null,
      },
      db,
    );
    expect(listResearchRuns(db)).toEqual([
      {
        id: 'r1',
        status: 'cancelled',
        createdAt: 1,
        completedAt: 2,
        manifestJson: '{"seed":1}',
        resultJson: '{"status":"cancelled"}',
        error: null,
      },
    ]);
    db.close();
  });

  it('closes stale running manifests after an interrupted process', () => {
    const db = openDatabase(':memory:');
    saveResearchRun({ id: 'r1', status: 'running', createdAt: 1, completedAt: null, manifestJson: '{}', resultJson: null, error: null }, db);
    expect(finalizeInterruptedResearchRuns(5, db)).toBe(1);
    expect(listResearchRuns(db)[0]).toMatchObject({
      status: 'failed',
      completedAt: 5,
      error: 'The app closed before this research run finished.',
    });
    db.close();
  });
});

describe('daily_closes cache', () => {
  const DAY = 86_400;

  it('round-trips closes oldest-first and reports the latest cached time', () => {
    const db = openDatabase(':memory:');
    expect(latestDailyCloseTime('bitcoin', db)).toBeNull();
    expect(listDailyCloses('bitcoin', db)).toEqual([]);

    upsertDailyCloses(
      'bitcoin',
      [
        { timeS: 2 * DAY, close: 20 },
        { timeS: 1 * DAY, close: 10 },
      ],
      db,
    );
    upsertDailyCloses('ethereum', [{ timeS: 3 * DAY, close: 99 }], db);

    expect(listDailyCloses('bitcoin', db)).toEqual([
      { timeS: 1 * DAY, close: 10 },
      { timeS: 2 * DAY, close: 20 },
    ]);
    expect(latestDailyCloseTime('bitcoin', db)).toBe(2 * DAY);
    db.close();
  });

  it('upserting an overlapping window overwrites instead of duplicating', () => {
    const db = openDatabase(':memory:');
    upsertDailyCloses('bitcoin', [{ timeS: DAY, close: 10 }], db);
    // The delta fetch re-covers the last cached day: the partial close finalizes.
    upsertDailyCloses(
      'bitcoin',
      [
        { timeS: DAY, close: 11 },
        { timeS: 2 * DAY, close: 12 },
      ],
      db,
    );
    expect(listDailyCloses('bitcoin', db)).toEqual([
      { timeS: DAY, close: 11 },
      { timeS: 2 * DAY, close: 12 },
    ]);
    db.close();
  });
});

describe('market_bars_v2 cache', () => {
  it('round-trips decimal text and source quality without SQLite REAL coercion', () => {
    const db = openDatabase(':memory:');
    upsertMarketBarsV2(
      [
        {
          source: 'coinbase',
          assetId: 'bitcoin',
          providerAssetId: 'BTC-USD',
          interval: '1d',
          startTimeMs: 0,
          endTimeMs: 86_400_000,
          open: '42000.123456789',
          high: '43000.000000001',
          low: '41000.999999999',
          close: '42500.555555555',
          volume: '1234.000000001',
          isComplete: true,
          quality: 'reported_ohlc',
          retrievedAtMs: 100,
        },
      ],
      db,
    );
    expect(listMarketBarsV2('bitcoin', db)).toEqual([
      {
        source: 'coinbase',
        assetId: 'bitcoin',
        providerAssetId: 'BTC-USD',
        interval: '1d',
        startTimeMs: 0,
        endTimeMs: 86_400_000,
        open: '42000.123456789',
        high: '43000.000000001',
        low: '41000.999999999',
        close: '42500.555555555',
        volume: '1234.000000001',
        isComplete: true,
        quality: 'reported_ohlc',
        retrievedAtMs: 100,
      },
    ]);
    db.close();
  });
});

describe('canonical assets and staged Coinbase imports', () => {
  it('keeps ambiguous reconciliation staged until an explicit resolution', () => {
    const db = openDatabase(':memory:');
    upsertCanonicalAssetMapping(
      {
        id: 'BTC',
        symbol: 'BTC',
        name: 'Bitcoin',
        coinbaseCurrencyId: 'BTC',
        coinbaseProductId: 'BTC-USD',
        coingeckoId: 'bitcoin',
      },
      'coinbase',
      'BTC',
      'verified',
      10,
      db,
      { source: 'test-fixture' },
    );
    expect(
      db
        .prepare(
          "SELECT canonical_asset_id FROM asset_provider_mappings WHERE provider = 'coinbase' AND provider_asset_id = 'BTC'",
        )
        .get(),
    ).toEqual({ canonical_asset_id: 'BTC' });
    expect(
      db
        .prepare(
          'SELECT coinbase_currency_id, coinbase_product_id, coingecko_id, mapping_status FROM canonical_assets WHERE id = ?',
        )
        .get('BTC'),
    ).toEqual({
      coinbase_currency_id: 'BTC',
      coinbase_product_id: 'BTC-USD',
      coingecko_id: 'bitcoin',
      mapping_status: 'verified',
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM asset_mapping_events').get(),
    ).toEqual({ count: 1 });
    stageCoinbaseImport(
      {
        id: 'import-1',
        profileId: 'wallet-a',
        status: 'needs_resolution',
        costBasisMethod: 'fifo',
        startedAt: 10,
        completedAt: null,
        discrepancyCount: 1,
        error: null,
        accountPageCount: 2,
        accountRowCount: 4,
        fillPageCount: 3,
        fillRowCount: 9,
        completionState: 'complete',
        datasetHash: 'a'.repeat(64),
        failureReason: null,
      },
      [
        {
          id: 'lot-1',
          asset: {
            id: 'BTC',
            symbol: 'BTC',
            name: 'Bitcoin',
            coinbaseProductId: 'BTC-USD',
            coingeckoId: null,
          },
          quantity: 1,
          remaining: 1,
          costUsd: 0,
          acquiredAt: 10,
          source: 'coinbase',
          externalId: 'coinbase:BTC',
        },
      ],
      [],
      [
        {
          id: 'disc-1',
          jobId: 'import-1',
          currency: 'BTC',
          kind: 'unexplained_balance',
          quantity: '1',
          resolution: null,
          resolvedAt: null,
        },
      ],
      db,
    );
    expect(listCoinbaseImportDiscrepancies('wallet-a', db)).toHaveLength(1);
    expect(loadStagedCoinbaseImport('import-1', db)).toMatchObject({
      job: {
        profileId: 'wallet-a',
        accountPageCount: 2,
        accountRowCount: 4,
        fillPageCount: 3,
        fillRowCount: 9,
        completionState: 'complete',
        datasetHash: 'a'.repeat(64),
      },
      lots: [{ id: 'lot-1' }],
    });
    expect(listCoinbaseImportDiscrepancies('wallet-b', db)).toHaveLength(0);
    resolveCoinbaseImportDiscrepancies('import-1', 'accepted_adjustment', 20, db);
    finalizeCoinbaseImportJob('import-1', 'promoted', 20, null, db);
    expect(listCoinbaseImportDiscrepancies('wallet-a', db)).toHaveLength(0);
    db.close();
  });
});
