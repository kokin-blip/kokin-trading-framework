import { describe, it, expect, beforeEach } from 'vitest';
import { openDatabase } from '../src/core/storage';
import {
  resolveDeployer,
  upsertDeployer,
  incrementLaunch,
  markRug,
  getDeployerLeaderboard,
} from '../src/core/deployer';
import type { Db } from '../src/core/storage';

const WALLET = 'So11111111111111111111111111111111111111112';

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
});

describe('resolveDeployer', () => {
  it('returns a fresh profile when wallet is unknown', () => {
    const profile = resolveDeployer(WALLET, db);
    expect(profile.wallet).toBe(WALLET);
    expect(profile.tokensLaunched).toBe(0);
    expect(profile.knownRugs).toBe(0);
    expect(profile.riskScore).toBe(0);
    expect(profile.linkedWallets).toEqual([]);
    expect(profile.notes).toEqual([]);
  });

  it('returns the saved profile when wallet exists', () => {
    upsertDeployer(
      {
        wallet: WALLET,
        firstSeen: 1000,
        tokensLaunched: 5,
        knownRugs: 2,
        linkedWallets: ['wallet2'],
        riskScore: 42,
        notes: ['flagged'],
      },
      db,
    );
    const profile = resolveDeployer(WALLET, db);
    expect(profile.tokensLaunched).toBe(5);
    expect(profile.knownRugs).toBe(2);
    expect(profile.riskScore).toBe(42);
    expect(profile.linkedWallets).toEqual(['wallet2']);
    expect(profile.notes).toEqual(['flagged']);
  });
});

describe('upsertDeployer', () => {
  it('creates a new row for an unknown wallet', () => {
    const profile = resolveDeployer(WALLET, db);
    upsertDeployer(profile, db);
    const loaded = resolveDeployer(WALLET, db);
    expect(loaded.wallet).toBe(WALLET);
  });

  it('updates an existing row on conflict', () => {
    upsertDeployer(
      {
        wallet: WALLET,
        firstSeen: 1000,
        tokensLaunched: 1,
        knownRugs: 0,
        linkedWallets: [],
        riskScore: 5,
        notes: [],
      },
      db,
    );
    upsertDeployer(
      {
        wallet: WALLET,
        firstSeen: 1000,
        tokensLaunched: 3,
        knownRugs: 1,
        linkedWallets: [],
        riskScore: 30,
        notes: ['updated'],
      },
      db,
    );
    const loaded = resolveDeployer(WALLET, db);
    expect(loaded.tokensLaunched).toBe(3);
    expect(loaded.knownRugs).toBe(1);
    expect(loaded.notes).toEqual(['updated']);
  });
});

describe('incrementLaunch', () => {
  it('creates profile and increments launch count', () => {
    const profile = incrementLaunch(WALLET, db);
    expect(profile.tokensLaunched).toBe(1);
    expect(profile.riskScore).toBeGreaterThanOrEqual(0);
  });

  it('increments from an existing count', () => {
    incrementLaunch(WALLET, db);
    incrementLaunch(WALLET, db);
    const profile = incrementLaunch(WALLET, db);
    expect(profile.tokensLaunched).toBe(3);
  });

  it('persists the incremented count to the DB', () => {
    incrementLaunch(WALLET, db);
    const loaded = resolveDeployer(WALLET, db);
    expect(loaded.tokensLaunched).toBe(1);
  });
});

describe('markRug', () => {
  it('increments knownRugs and raises riskScore', () => {
    incrementLaunch(WALLET, db);
    incrementLaunch(WALLET, db);
    const profile = markRug(WALLET, db);
    expect(profile.knownRugs).toBe(1);
    expect(profile.riskScore).toBeGreaterThan(0);
  });

  it('riskScore is 0 for 0 launches and 0 rugs', () => {
    const profile = resolveDeployer(WALLET, db);
    expect(profile.riskScore).toBe(0);
  });

  it('riskScore reaches 100 when all launches are rugs (heavy launcher)', () => {
    // 20 launches, 20 rugs → launch pressure 20 + rug ratio 80 = 100
    for (let i = 0; i < 20; i++) incrementLaunch(WALLET, db);
    for (let i = 0; i < 20; i++) markRug(WALLET, db);
    const profile = resolveDeployer(WALLET, db);
    expect(profile.riskScore).toBe(100);
  });
});

describe('getDeployerLeaderboard', () => {
  const A = 'AAA11111111111111111111111111111111111111111';
  const B = 'BBB11111111111111111111111111111111111111111';
  const C = 'CCC11111111111111111111111111111111111111111';

  it('ranks by launch volume, then rug count; respects the limit', () => {
    for (let i = 0; i < 3; i++) incrementLaunch(A, db); // 3 launches, 0 rugs
    for (let i = 0; i < 5; i++) incrementLaunch(B, db); // 5 launches, 2 rugs
    markRug(B, db);
    markRug(B, db);
    incrementLaunch(C, db); // 1 launch

    const board = getDeployerLeaderboard(db, 2);
    expect(board).toHaveLength(2);
    expect(board[0]?.wallet).toBe(B); // most launches
    expect(board[1]?.wallet).toBe(A);
    expect(board[0]?.knownRugs).toBe(2);
  });

  it('returns an empty list when no deployers have launched', () => {
    expect(getDeployerLeaderboard(db)).toEqual([]);
  });
});

describe('storage migration 2', () => {
  it('creates the risk_reports table', () => {
    const rows = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const names = rows.map((r) => r.name);
    expect(names).toContain('risk_reports');
  });

  it('can insert and retrieve a risk report row', () => {
    db.prepare(
      `INSERT INTO risk_reports (mint, score, tier, sources, checks, computed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('mint1', 42, 'medium', '["onchain"]', '[]', Date.now());

    const row = db.prepare('SELECT * FROM risk_reports WHERE mint = ?').get('mint1') as
      | { score: number; tier: string }
      | undefined;
    expect(row?.score).toBe(42);
    expect(row?.tier).toBe('medium');
  });
});
