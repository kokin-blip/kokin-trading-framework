import { describe, expect, it } from 'vitest';
import { openDatabase, getSetting, setSetting, type Db } from '../src/core/storage';

function freshDb(): Db {
  return openDatabase(':memory:');
}

describe('app_settings key-value store', () => {
  it('returns null for an unset key', () => {
    const db = freshDb();
    expect(getSetting('auto_trade', db)).toBeNull();
    db.close();
  });

  it('round-trips a value', () => {
    const db = freshDb();
    setSetting('auto_trade', 'true', db);
    expect(getSetting('auto_trade', db)).toBe('true');
    db.close();
  });

  it('upserts (last write wins) without erroring on the same key', () => {
    const db = freshDb();
    setSetting('auto_trade', 'true', db);
    setSetting('auto_trade', 'false', db);
    expect(getSetting('auto_trade', db)).toBe('false');
    db.close();
  });
});
