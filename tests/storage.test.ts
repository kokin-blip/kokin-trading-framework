import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations, migrations, type Db } from '../src/core/storage';

function tableNames(db: Db): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

const latestVersion = migrations.reduce((max, m) => Math.max(max, m.version), 0);

// Phase 0.3 acceptance: the DB file is created and migrations run.
describe('storage migrations', () => {
  it('creates the core tables and advances user_version', () => {
    const db = openDatabase(':memory:');

    const names = tableNames(db);
    expect(names).toContain('tokens');
    expect(names).toContain('deployers');
    expect(names).toContain('trades');
    expect(Number(db.pragma('user_version', { simple: true }))).toBe(latestVersion);

    db.close();
  });

  it('creates the database file (and parent dirs) on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pumpdeck-'));
    const file = join(dir, 'nested', 'pumpdeck.db');
    try {
      const db = openDatabase(file);
      expect(existsSync(file)).toBe(true);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is idempotent — re-running applies nothing new', () => {
    const db = openDatabase(':memory:', { skipMigrations: true });
    const first = runMigrations(db);
    const second = runMigrations(db);
    expect(first).toBe(latestVersion);
    expect(second).toBe(first);
    db.close();
  });
});
