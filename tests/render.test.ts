import { describe, expect, it } from 'vitest';
import { renderAnalysis, renderSimAccount } from '../src/cli/render';
import type { RiskReport, TokenSnapshot } from '../src/core/types';
import type { SimAccount } from '../src/core/types/simulation';

const ESC = String.fromCharCode(27); // ANSI escape

const snapshot: TokenSnapshot = {
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  name: 'USD Coin',
  symbol: 'USDC',
  createdAt: 0,
  observedAt: 1_700_000_000_000,
  priceSol: 0.005,
  marketCapSol: null,
  liquiditySol: 250,
  totalSupply: '1000000',
  deployerWallet: null,
  mintAuthority: 'MintAuth1111',
  freezeAuthority: null,
  tokenProgram: 'token-2022',
  riskyExtensions: ['transfer_hook'],
  source: 'rpc',
};

const report: RiskReport = {
  mint: snapshot.mint,
  score: 100,
  tier: 'critical',
  checks: [
    {
      id: 'mint_authority_revoked',
      label: 'Mint authority revoked',
      status: 'fail',
      severity: 'critical',
      detail: 'Active mint authority can mint unlimited new supply.',
    },
    {
      id: 'holder_concentration',
      label: 'Holder concentration (top 10)',
      status: 'warn',
      severity: 'high',
      detail: 'Top 10 holders hold 25.00% of supply.',
    },
  ],
  sources: ['onchain'],
  computedAt: 1_700_000_000_000,
};

describe('renderAnalysis', () => {
  it('renders key snapshot + risk fields as plain text by default', () => {
    const out = renderAnalysis(snapshot, report);
    expect(out).not.toContain(ESC); // no ANSI when color is off
    expect(out).toContain(snapshot.mint);
    expect(out).toContain('USDC — USD Coin');
    expect(out).toContain('1000000'); // supply, a TokenSnapshot field
    expect(out).toContain('CRITICAL (100/100)');
    expect(out).toContain('Mint authority revoked');
    expect(out).toContain('Holder concentration (top 10)');
    expect(out).toContain('Token program');
    expect(out).toContain('transfer_hook');
    expect(out).toContain('Sources: onchain');
  });

  it('emits ANSI escapes when color is enabled', () => {
    const out = renderAnalysis(snapshot, report, { color: true });
    expect(out).toContain(ESC);
  });
});

const simAccount: SimAccount = {
  id: 'acct-1',
  mode: 'forward',
  startingBalanceSol: 10,
  cashSol: 8.99,
  positions: [{ mint: snapshot.mint, tokenAmount: '1000000000', avgEntrySol: 0.001, decimals: 6 }],
  realizedPnlSol: -0.01,
  unrealizedPnlSol: 1,
  trades: [],
  equityCurve: [
    { t: 1, equitySol: 10 },
    { t: 2, equitySol: 10.5 },
    { t: 3, equitySol: 10.99 },
  ],
};

describe('renderSimAccount', () => {
  it('renders balances, P&L split, positions, and an equity sparkline', () => {
    const out = renderSimAccount(simAccount);
    expect(out).not.toContain(ESC);
    expect(out).toContain('SimAccount acct-1');
    expect(out).toContain('Starting');
    expect(out).toContain('Realized P&L');
    expect(out).toContain('Unrealized P&L');
    expect(out).toContain('Equity');
    expect(out).toContain('10.9900 SOL'); // 10 + (−0.01) + 1
    expect(out).toMatch(/[▁▂▃▄▅▆▇█]/); // sparkline drawn
  });
});
