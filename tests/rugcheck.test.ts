import { describe, expect, it, vi } from 'vitest';
import { createRugCheckClient, rugCheckToChecks } from '../src/core/risk';
import type { FetchLikeResponse } from '../src/core/risk/providers/rugcheck';

function jsonResponse(body: unknown, ok = true, status = 200): FetchLikeResponse {
  return { ok, status, json: async () => body };
}

const sample = {
  score: 1500,
  score_normalised: 42,
  risks: [
    {
      name: 'Mint Authority still enabled',
      description: 'The mint authority is not revoked',
      level: 'danger',
    },
    { name: 'Low amount of LP Providers', description: 'Few LP providers', level: 'warn' },
    { name: 'Some info', description: 'fyi', level: 'info' },
  ],
};

describe('RugCheck client', () => {
  it('normalizes a report (prefers score_normalised, maps risks)', async () => {
    const client = createRugCheckClient({ fetch: vi.fn(async () => jsonResponse(sample)) });
    const report = await client.fetchReport('MINT');
    expect(report?.score).toBe(42);
    expect(report?.risks).toHaveLength(3);
    expect(report?.risks[0]?.name).toContain('Mint Authority');
  });

  it('returns null on a non-ok response (graceful fallback)', async () => {
    const client = createRugCheckClient({ fetch: vi.fn(async () => jsonResponse({}, false, 404)) });
    expect(await client.fetchReport('MINT')).toBeNull();
  });

  it('returns null when fetch throws', async () => {
    const client = createRugCheckClient({
      fetch: vi.fn(async () => {
        throw new Error('net');
      }),
    });
    expect(await client.fetchReport('MINT')).toBeNull();
  });
});

describe('rugCheckToChecks', () => {
  it('maps risk levels to status + severity', () => {
    const checks = rugCheckToChecks({
      mint: 'MINT',
      score: 42,
      risks: [
        { name: 'Mint Authority still enabled', description: 'd', level: 'danger' },
        { name: 'Low LP', description: 'd', level: 'warn' },
        { name: 'Info note', description: 'd', level: 'info' },
      ],
    });

    expect(checks).toHaveLength(3);
    expect(checks[0]).toMatchObject({
      id: 'rugcheck_mint_authority_still_enabled',
      label: 'RugCheck: Mint Authority still enabled',
      status: 'fail',
      severity: 'high',
    });
    expect(checks[1]).toMatchObject({ status: 'warn', severity: 'medium' });
    expect(checks[2]).toMatchObject({ status: 'unknown', severity: 'info' });
  });
});
