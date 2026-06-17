import { describe, expect, it } from 'vitest';
import { renderAnalysis } from '../src/cli/render';
import type { RiskReport, TokenSnapshot } from '../src/core/types';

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
