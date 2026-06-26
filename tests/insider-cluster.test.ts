import { describe, expect, it } from 'vitest';
import {
  checkInsiderCluster,
  checkFreshWallets,
  checkDeployerHoldings,
  rugCheckToChecks,
  type RiskInput,
} from '../src/core/risk';
import type { TokenHolder } from '../src/core/rpc';
import type { TokenSnapshot } from '../src/core/types';

const LP = 'LP1111111111111111111111111111111111111111';

function snapshot(totalSupply: string): TokenSnapshot {
  return {
    mint: 'MINT',
    name: 'Test',
    symbol: 'TST',
    createdAt: 0,
    observedAt: 0,
    priceSol: null,
    marketCapSol: null,
    liquiditySol: null,
    totalSupply,
    deployerWallet: null,
    mintAuthority: null,
    freezeAuthority: null,
    tokenProgram: 'token',
    riskyExtensions: [],
    source: 'rpc',
  };
}

function input(
  holders: { address: string; amount: number; owner: string | null }[],
  totalSupply: number,
  excludeAddresses: string[] = [],
): RiskInput {
  return {
    snapshot: snapshot(String(totalSupply)),
    holders: holders.map(
      (h): TokenHolder => ({ address: h.address, amount: String(h.amount), uiAmount: h.amount }),
    ),
    holderOwners: holders.map((h) => h.owner),
    thresholds: { holderConcentrationHighPct: 35, minLiquiditySol: 5 },
    excludeAddresses,
  };
}

/** n holders, each its own account `acct{i}`, owner & amount from the arrays. */
function holders(owners: (string | null)[], amounts: number[]) {
  return owners.map((owner, i) => ({ address: `acct${i}`, amount: amounts[i] ?? 100, owner }));
}

describe('checkInsiderCluster', () => {
  it('is unknown without owner data', () => {
    const i = input(holders(['a', 'b', 'c', 'd'], [1, 1, 1, 1]), 100);
    i.holderOwners = [];
    expect(checkInsiderCluster(i).status).toBe('unknown');
  });

  it('is unknown with fewer than 4 resolved holders', () => {
    const i = input(holders(['a', 'b', 'c'], [1, 1, 1]), 100);
    expect(checkInsiderCluster(i).status).toBe('unknown');
  });

  it('fails on a hidden whale: one wallet across ≥2 top accounts holding ≥ the high line', () => {
    // W owns acct0+acct1 = 400/1000 = 40% (≥ 35), plus two small distinct holders.
    const i = input(
      [
        { address: 'acct0', amount: 200, owner: 'W' },
        { address: 'acct1', amount: 200, owner: 'W' },
        { address: 'acct2', amount: 50, owner: 'X' },
        { address: 'acct3', amount: 50, owner: 'Y' },
      ],
      1000,
    );
    const c = checkInsiderCluster(i);
    expect(c.status).toBe('fail');
    expect(c.detail).toMatch(/hidden concentration/i);
  });

  it('warns when the top accounts trace to very few wallets (coordinated)', () => {
    // 6 accounts → 3 owners, each small share of a large supply (no hidden whale).
    const i = input(
      holders(['A', 'A', 'B', 'B', 'C', 'C'], [100, 100, 100, 100, 100, 100]),
      100_000,
    );
    const c = checkInsiderCluster(i);
    expect(c.status).toBe('warn');
    expect(c.detail).toMatch(/coordinated|insider/i);
  });

  it('passes when the top accounts are many distinct wallets', () => {
    const i = input(holders(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], Array(8).fill(100)), 100_000);
    expect(checkInsiderCluster(i).status).toBe('pass');
  });

  it('drops excluded (LP/pool) accounts and owners before judging', () => {
    // The LP account would otherwise dominate; excluded → falls to the diverse case.
    const i = input(
      [
        { address: LP, amount: 900, owner: 'POOL' },
        { address: 'acct1', amount: 25, owner: 'A' },
        { address: 'acct2', amount: 25, owner: 'B' },
        { address: 'acct3', amount: 25, owner: 'C' },
        { address: 'acct4', amount: 25, owner: 'D' },
      ],
      100_000,
      [LP],
    );
    expect(checkInsiderCluster(i).status).toBe('pass');
  });
});

describe('checkFreshWallets', () => {
  const withFresh = (fresh: number, considered: number): RiskInput => ({
    snapshot: { totalSupply: '1000' } as TokenSnapshot,
    holders: [],
    freshWallets: { fresh, considered },
    thresholds: { holderConcentrationHighPct: 35, minLiquiditySol: 5 },
    excludeAddresses: [],
  });

  it('is unknown without a probe or too few resolved owners', () => {
    const noProbe: RiskInput = { ...withFresh(0, 0), freshWallets: null };
    expect(checkFreshWallets(noProbe).status).toBe('unknown');
    expect(checkFreshWallets(withFresh(2, 3)).status).toBe('unknown'); // considered < 4
  });

  it('fails a heavy fresh-wallet cluster, warns a moderate one, passes a normal book', () => {
    expect(checkFreshWallets(withFresh(5, 6)).status).toBe('fail'); // 83%
    expect(checkFreshWallets(withFresh(3, 6)).status).toBe('warn'); // 50%
    expect(checkFreshWallets(withFresh(1, 6)).status).toBe('pass'); // 17%
  });
});

describe('checkDeployerHoldings', () => {
  const DEV = 'DeployerWa11et1111111111111111111111111111111';
  function input(devOwns: number, supply = 1000, deployerWallet: string | null = DEV): RiskInput {
    return {
      snapshot: { totalSupply: String(supply), deployerWallet } as TokenSnapshot,
      holders: [
        { address: 'acctDev', amount: String(devOwns), uiAmount: devOwns },
        { address: 'acctA', amount: '10', uiAmount: 10 },
      ],
      holderOwners: [DEV, 'someone-else'],
      thresholds: { holderConcentrationHighPct: 35, minLiquiditySol: 5 },
      excludeAddresses: [],
    };
  }

  it('is unknown without a deployer wallet or resolved owners', () => {
    expect(checkDeployerHoldings(input(100, 1000, null)).status).toBe('unknown');
    const noOwners = { ...input(100), holderOwners: [] };
    expect(checkDeployerHoldings(noOwners).status).toBe('unknown');
  });

  it('fails a big dev bag, warns a moderate one, passes a small/absent one', () => {
    expect(checkDeployerHoldings(input(150)).status).toBe('fail'); // 15%
    expect(checkDeployerHoldings(input(70)).status).toBe('warn'); // 7%
    expect(checkDeployerHoldings(input(20)).status).toBe('pass'); // 2%
    expect(checkDeployerHoldings(input(0)).detail).toMatch(/not among the top holders/i);
  });
});

describe('rugCheckToChecks — coordinated-launch promotion', () => {
  it('promotes insider/bundle/sniper risks to labeled checks with floored severity', () => {
    const checks = rugCheckToChecks({
      mint: 'MINT',
      score: 50,
      risks: [
        { name: 'Insider holders detected', description: 'd', level: 'warn' },
        { name: 'Bundled by deployer', description: 'd', level: 'info' },
        { name: 'High sniper count', description: 'd', level: 'warn' },
        { name: 'Mutable metadata', description: 'd', level: 'warn' },
      ],
    });
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
    expect(byId['rc_insider']?.label).toBe('Insider holders');
    expect(byId['rc_insider']?.severity).toBe('high'); // floored above 'warn'→medium
    expect(byId['rc_bundled']?.severity).toBe('high');
    expect(byId['rc_sniper']?.label).toBe('Sniper activity');
    // Uncategorised risks keep the generic mapping.
    expect(byId['rugcheck_mutable_metadata']?.label).toBe('RugCheck: Mutable metadata');
  });
});
