import { describe, expect, it } from 'vitest';
import type {
  TokenSnapshot,
  RiskCheck,
  RiskReport,
  DeployerProfile,
  SentimentScore,
  Signal,
  Trade,
  ExitPlan,
  FillModel,
  SimAccount,
} from '../src/core/types';

// Phase 0.2 acceptance: every interface from CLAUDE.md §5 is exported and a
// valid instance compiles against it. This is a type-level contract test — if a
// field is renamed or dropped, this stops compiling.
describe('core data model', () => {
  it('constructs one valid instance of every §5 interface', () => {
    const snapshot: TokenSnapshot = {
      mint: 'So11111111111111111111111111111111111111112',
      name: 'Example',
      symbol: 'EXMPL',
      createdAt: 1,
      observedAt: 2,
      priceSol: null,
      marketCapSol: null,
      liquiditySol: null,
      totalSupply: '1000000000',
      deployerWallet: null,
      mintAuthority: null,
      freezeAuthority: null,
      tokenProgram: 'token',
      riskyExtensions: [],
      source: 'rpc',
    };

    const check: RiskCheck = {
      id: 'mint_authority_revoked',
      label: 'Mint authority revoked',
      status: 'pass',
      severity: 'critical',
      detail: 'No active mint authority.',
    };

    const report: RiskReport = {
      mint: snapshot.mint,
      score: 0,
      tier: 'low',
      checks: [check],
      sources: ['onchain'],
      computedAt: 3,
    };

    const deployer: DeployerProfile = {
      wallet: 'Deployer1111111111111111111111111111111111',
      firstSeen: 1,
      tokensLaunched: 1,
      knownRugs: 0,
      linkedWallets: [],
      riskScore: 0,
      notes: [],
    };

    const sentiment: SentimentScore = {
      subject: snapshot.symbol,
      velocity: 0,
      authenticityScore: 1,
      sampleSize: 0,
      computedAt: 4,
    };

    const signal: Signal = {
      type: 'watch',
      mint: snapshot.mint,
      reason: 'Example reason citing the risk report.',
      confidence: 0.5,
      createdAt: 5,
    };

    const trade: Trade = {
      id: 't1',
      mode: 'paper',
      side: 'buy',
      mint: snapshot.mint,
      amountSol: 0.05,
      tokenAmount: '1000',
      feeSol: 0,
      status: 'dry_run',
      createdAt: 6,
    };

    const exitPlan: ExitPlan = {
      mint: snapshot.mint,
      rungs: [{ trigger: 'take_profit', threshold: 2, sellFraction: 0.5 }],
      hardStopLossPct: -50,
      active: true,
      createdAt: 7,
    };

    const fillModel: FillModel = {
      commissionPct: 0.25,
      priorityFeeSol: 0.0005,
      latencyMs: 400,
      maxPriceImpactPct: 10,
      failOnThinLiquidity: true,
    };

    const simAccount: SimAccount = {
      id: 'sim1',
      mode: 'forward',
      startingBalanceSol: 10,
      cashSol: 9.95,
      positions: [{ mint: snapshot.mint, tokenAmount: '1000', avgEntrySol: 0.00005, decimals: 6 }],
      realizedPnlSol: 0,
      unrealizedPnlSol: 0,
      trades: [trade],
      equityCurve: [{ t: 6, equitySol: 10 }],
    };

    // Score direction is fixed: higher = riskier, so a zero score is low risk.
    expect(report.score).toBe(0);
    expect(report.tier).toBe('low');

    for (const obj of [
      snapshot,
      check,
      report,
      deployer,
      sentiment,
      signal,
      trade,
      exitPlan,
      fillModel,
      simAccount,
    ]) {
      expect(obj).toBeTruthy();
    }
  });
});
