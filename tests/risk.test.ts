import { describe, expect, it } from 'vitest';
import {
  assessRisk,
  checkFreezeAuthority,
  checkHolderConcentration,
  checkLiquidityDepth,
  checkMintAuthority,
  checkToken2022Extensions,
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
    tokenProgram: 'token',
    riskyExtensions: [],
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
    thresholds: { holderConcentrationHighPct: 35, minLiquiditySol: 5 },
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
    const conc = (i: RiskInput): string => checkHolderConcentration(i).status;

    expect(conc(input({ snapshot: supply, holders: [holder('whale', '900')] }))).toBe('fail'); // 90%
    expect(conc(input({ snapshot: supply, holders: [holder('w', '250')] }))).toBe('warn'); // 25% in [21,35)
    expect(conc(input({ snapshot: supply, holders: [holder('w', '100')] }))).toBe('pass'); // 10%
    expect(
      conc(
        input({
          snapshot: supply,
          holders: [holder('lp', '900'), holder('w', '50')],
          excludeAddresses: ['lp'],
        }),
      ),
    ).toBe('pass'); // LP excluded -> 5%
    expect(
      conc(input({ snapshot: snapshot({ totalSupply: '0' }), holders: [holder('w', '1')] })),
    ).toBe('unknown');
  });

  it('token-2022 extensions: clean passes, risky fails', () => {
    expect(checkToken2022Extensions(input()).status).toBe('pass');
    const risky = checkToken2022Extensions(
      input({
        snapshot: snapshot({ tokenProgram: 'token-2022', riskyExtensions: ['transfer_hook'] }),
      }),
    );
    expect(risky.status).toBe('fail');
    expect(risky.detail).toContain('transfer_hook');
  });

  it('liquidity depth: unknown / fail / warn / pass by threshold (min 5 SOL)', () => {
    const depth = (liquiditySol: number | null): string =>
      checkLiquidityDepth(input({ snapshot: snapshot({ liquiditySol }) })).status;

    expect(depth(null)).toBe('unknown');
    expect(depth(2)).toBe('fail'); // < 5
    expect(depth(7)).toBe('warn'); // [5, 10)
    expect(depth(50)).toBe('pass'); // >= 10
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
    expect(report.checks).toHaveLength(9);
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

  it('merges a RugCheck second opinion into checks + sources', () => {
    const report = assessRisk(snapshot({ mintAuthority: null, freezeAuthority: null }), {
      holders: [holder('a', '10')],
      rugCheck: {
        mint: 'MintMint1111111111111111111111111111111111',
        score: 30,
        risks: [{ name: 'Low LP Providers', description: 'few', level: 'warn' }],
      },
    });

    expect(report.sources).toEqual(['onchain', 'rugcheck']);
    expect(report.checks).toHaveLength(10); // 9 on-chain + 1 from RugCheck
    expect(report.checks.some((c) => c.id.startsWith('rugcheck_'))).toBe(true);
    expect(report.score).toBeGreaterThan(0); // the warn nudges it above a clean 0
  });

  it('still scores from our own checks when RugCheck is absent (null)', () => {
    const report = assessRisk(snapshot({ mintAuthority: null }), { rugCheck: null });
    expect(report.sources).toEqual(['onchain']);
    expect(report.checks).toHaveLength(9);
  });
});
