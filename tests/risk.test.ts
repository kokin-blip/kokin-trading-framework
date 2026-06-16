import { describe, expect, it } from 'vitest';
import {
  assessRisk,
  checkFreezeAuthority,
  checkHolderConcentration,
  checkMintAuthority,
  type RiskInput,
} from '../src/core/risk';
import type { TokenSnapshot } from '../src/core/types';
import type { TokenHolder } from '../src/core/rpc';

function snapshot(overrides: Partial<TokenSnapshot> = {}): TokenSnapshot {
  return {
    mint: 'MintMint1111111111111111111111111111111111',
    name: 'T',
    symbol: 'T',
    createdAt: 0,
    observedAt: 0,
    priceSol: null,
    marketCapSol: null,
    liquiditySol: null,
    totalSupply: '1000',
    deployerWallet: null,
    mintAuthority: null,
    freezeAuthority: null,
    source: 'rpc',
    ...overrides,
  };
}

function holder(address: string, amount: string): TokenHolder {
  return { address, amount, uiAmount: null };
}

function input(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    snapshot: snapshot(),
    holders: [],
    thresholds: { holderConcentrationHighPct: 35 },
    excludeAddresses: [],
    ...overrides,
  };
}

describe('risk checks', () => {
  it('mint authority: revoked passes, active fails (critical)', () => {
    expect(checkMintAuthority(input({ snapshot: snapshot({ mintAuthority: null }) })).status).toBe(
      'pass',
    );
    const active = checkMintAuthority(input({ snapshot: snapshot({ mintAuthority: 'Auth' }) }));
    expect(active.status).toBe('fail');
    expect(active.severity).toBe('critical');
  });

  it('freeze authority: revoked passes, active fails', () => {
    expect(
      checkFreezeAuthority(input({ snapshot: snapshot({ freezeAuthority: null }) })).status,
    ).toBe('pass');
    expect(
      checkFreezeAuthority(input({ snapshot: snapshot({ freezeAuthority: 'Frz' }) })).status,
    ).toBe('fail');
  });

  it('holder concentration: pass / warn / fail by threshold, with exclusions', () => {
    const supply = snapshot({ totalSupply: '1000' });

    const fail = checkHolderConcentration(
      input({ snapshot: supply, holders: [holder('whale', '900')] }),
    );
    expect(fail.status).toBe('fail');
    expect(fail.detail).toContain('90.00%');

    const warn = checkHolderConcentration(
      input({ snapshot: supply, holders: [holder('w', '250')] }),
    );
    expect(warn.status).toBe('warn'); // 25% is in [21, 35)

    const pass = checkHolderConcentration(
      input({ snapshot: supply, holders: [holder('w', '100')] }),
    );
    expect(pass.status).toBe('pass'); // 10%

    const excluded = checkHolderConcentration(
      input({
        snapshot: supply,
        holders: [holder('lp', '900'), holder('w', '50')],
        excludeAddresses: ['lp'],
      }),
    );
    expect(excluded.status).toBe('pass'); // LP excluded -> 5%

    const unknown = checkHolderConcentration(
      input({ snapshot: snapshot({ totalSupply: '0' }), holders: [holder('w', '1')] }),
    );
    expect(unknown.status).toBe('unknown');
  });
});

describe('assessRisk aggregation', () => {
  it('scores a clean token low', () => {
    const report = assessRisk(snapshot({ mintAuthority: null, freezeAuthority: null }), {
      holders: [holder('a', '10'), holder('b', '10')],
      now: () => 123,
    });
    expect(report.score).toBe(0);
    expect(report.tier).toBe('low');
    expect(report.sources).toEqual(['onchain']);
    expect(report.computedAt).toBe(123);
    expect(report.checks).toHaveLength(5);
  });

  it('scores a rug-shaped token critical', () => {
    const report = assessRisk(
      snapshot({ mintAuthority: 'M', freezeAuthority: 'F', totalSupply: '1000' }),
      {
        holders: [holder('whale', '900')],
      },
    );
    // mint fail (50) + freeze fail (50) + concentration fail (25) -> capped at 100
    expect(report.score).toBe(100);
    expect(report.tier).toBe('critical');
  });

  it('floors tier to high on a single critical failure', () => {
    const report = assessRisk(snapshot({ mintAuthority: 'M', freezeAuthority: null }), {
      holders: [holder('a', '10')],
    });
    expect(report.score).toBe(50);
    expect(report.tier).toBe('high');
  });
});
