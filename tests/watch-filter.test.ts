import { describe, it, expect } from 'vitest';
import { passesWatchFilter, type WatchFilterCriteria } from '../src/core/pipeline';
import type { PipelineEvent } from '../src/core/pipeline';
import type { TokenSnapshot } from '../src/core/types/token';
import type { RiskReport, RiskCheck } from '../src/core/types/risk';
import type { DeployerProfile } from '../src/core/types/deployer';

const NOW = 1_700_000_000_000;

function makeSnapshot(overrides: Partial<TokenSnapshot> = {}): TokenSnapshot {
  return {
    mint: 'MINT1111111111111111111111111111111111111111',
    name: 'Test Token',
    symbol: 'TEST',
    createdAt: NOW - 60_000,
    observedAt: NOW,
    priceSol: 0.001,
    marketCapSol: 100,
    liquiditySol: 20,
    totalSupply: '1000000000',
    deployerWallet: 'DEPLOYER11111111111111111111111111111111111',
    mintAuthority: null,
    freezeAuthority: null,
    tokenProgram: 'token',
    riskyExtensions: [],
    source: 'websocket',
    ...overrides,
  };
}

function makeCheck(
  id: string,
  status: RiskCheck['status'],
  severity: RiskCheck['severity'] = 'high',
): RiskCheck {
  return { id, label: `Label for ${id}`, status, severity, detail: `detail for ${id}` };
}

function makeReport(overrides: Partial<RiskReport> = {}): RiskReport {
  return {
    mint: 'MINT1111111111111111111111111111111111111111',
    score: 20,
    tier: 'low',
    checks: [],
    sources: ['onchain'],
    computedAt: NOW,
    ...overrides,
  };
}

function makeDeployer(overrides: Partial<DeployerProfile> = {}): DeployerProfile {
  return {
    wallet: 'DEPLOYER11111111111111111111111111111111111',
    firstSeen: NOW - 86_400_000,
    tokensLaunched: 1,
    knownRugs: 0,
    linkedWallets: [],
    riskScore: 10,
    notes: [],
    ...overrides,
  };
}

function makeEvent(overrides: Partial<PipelineEvent> = {}): PipelineEvent {
  return {
    snapshot: makeSnapshot(),
    report: makeReport(),
    deployer: makeDeployer(),
    signals: [],
    processingMs: 5,
    ...overrides,
  };
}

const ALL_ON: WatchFilterCriteria = {
  minLiquiditySol: 5,
  excludeHighConcentration: true,
  excludeRiskyDeployers: true,
};

describe('passesWatchFilter', () => {
  it('passes a clean launch with no reasons', () => {
    const result = passesWatchFilter(makeEvent(), ALL_ON);
    expect(result.passed).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  // --- liquidity gate ---

  it('drops a launch with known liquidity below the minimum', () => {
    const event = makeEvent({ snapshot: makeSnapshot({ liquiditySol: 2 }) });
    const result = passesWatchFilter(event, ALL_ON);
    expect(result.passed).toBe(false);
    expect(result.reasons[0]).toContain('below minimum 5 SOL');
  });

  it('keeps a launch exactly at the minimum (gate is strict-less-than)', () => {
    const event = makeEvent({ snapshot: makeSnapshot({ liquiditySol: 5 }) });
    expect(passesWatchFilter(event, ALL_ON).passed).toBe(true);
  });

  it('does not drop a launch with unknown (null) liquidity', () => {
    const event = makeEvent({ snapshot: makeSnapshot({ liquiditySol: null }) });
    expect(passesWatchFilter(event, ALL_ON).passed).toBe(true);
  });

  it('honors a raised minLiquiditySol override', () => {
    const event = makeEvent({ snapshot: makeSnapshot({ liquiditySol: 20 }) });
    expect(passesWatchFilter(event, { ...ALL_ON, minLiquiditySol: 50 }).passed).toBe(false);
  });

  // --- concentration gate ---

  it('drops a launch whose holder_concentration check failed', () => {
    const event = makeEvent({
      report: makeReport({ checks: [makeCheck('holder_concentration', 'fail')] }),
    });
    const result = passesWatchFilter(event, ALL_ON);
    expect(result.passed).toBe(false);
    expect(result.reasons[0]).toBe('detail for holder_concentration');
  });

  it('keeps a launch whose concentration only warned', () => {
    const event = makeEvent({
      report: makeReport({ checks: [makeCheck('holder_concentration', 'warn')] }),
    });
    expect(passesWatchFilter(event, ALL_ON).passed).toBe(true);
  });

  it('ignores concentration when the gate is disabled', () => {
    const event = makeEvent({
      report: makeReport({ checks: [makeCheck('holder_concentration', 'fail')] }),
    });
    expect(passesWatchFilter(event, { ...ALL_ON, excludeHighConcentration: false }).passed).toBe(
      true,
    );
  });

  // --- deployer gate ---

  it('drops a launch from a deployer with known prior rugs', () => {
    const event = makeEvent({ deployer: makeDeployer({ tokensLaunched: 4, knownRugs: 2 }) });
    const result = passesWatchFilter(event, ALL_ON);
    expect(result.passed).toBe(false);
    expect(result.reasons[0]).toContain('2 prior rugs');
  });

  it('singularizes the rug count', () => {
    const event = makeEvent({ deployer: makeDeployer({ knownRugs: 1 }) });
    expect(passesWatchFilter(event, ALL_ON).reasons[0]).toContain('1 prior rug');
  });

  it('keeps a risky deployer when that gate is disabled', () => {
    const event = makeEvent({ deployer: makeDeployer({ knownRugs: 3 }) });
    expect(passesWatchFilter(event, { ...ALL_ON, excludeRiskyDeployers: false }).passed).toBe(true);
  });

  // --- combined ---

  it('accumulates every failing reason', () => {
    const event = makeEvent({
      snapshot: makeSnapshot({ liquiditySol: 1 }),
      report: makeReport({ checks: [makeCheck('holder_concentration', 'fail')] }),
      deployer: makeDeployer({ knownRugs: 1 }),
    });
    const result = passesWatchFilter(event, ALL_ON);
    expect(result.passed).toBe(false);
    expect(result.reasons).toHaveLength(3);
  });
});
