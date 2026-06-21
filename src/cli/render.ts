import type { CheckStatus, RiskCheck, RiskReport, RiskTier, TokenSnapshot } from '../core/types';
import type { PipelineEvent } from '../core/pipeline';
import type { SimAccount } from '../core/types/simulation';
import { equitySol } from '../core/simulation';

/**
 * Terminal renderer for `analyze <mint>`. PURE: it maps a {@link TokenSnapshot}
 * and {@link RiskReport} to a string and shows nothing that isn't a field on
 * those core types — this is what proves the single-source-of-truth rule
 * (BUILD_PLAN 1.6). Color is opt-in so piped/captured output stays plain.
 */

const ESC = String.fromCharCode(27); // ANSI escape ()

type Style = 'reset' | 'bold' | 'dim' | 'red' | 'green' | 'yellow' | 'cyan' | 'gray';

const ANSI: Record<Style, string> = {
  reset: `${ESC}[0m`,
  bold: `${ESC}[1m`,
  dim: `${ESC}[2m`,
  red: `${ESC}[31m`,
  green: `${ESC}[32m`,
  yellow: `${ESC}[33m`,
  cyan: `${ESC}[36m`,
  gray: `${ESC}[90m`,
};

export interface RenderOptions {
  /** Emit ANSI colors. Default false (safe for pipes and tests). */
  color?: boolean;
}

type Paint = (text: string, ...styles: Style[]) => string;

function makePaint(enabled: boolean): Paint {
  return (text, ...styles) =>
    enabled ? styles.map((s) => ANSI[s]).join('') + text + ANSI.reset : text;
}

const TIER_STYLE: Record<RiskTier, Style> = {
  low: 'green',
  medium: 'yellow',
  high: 'red',
  critical: 'red',
};

const STATUS_ICON: Record<CheckStatus, string> = {
  pass: '✓',
  warn: '!',
  fail: '✗',
  unknown: '?',
};

const STATUS_STYLE: Record<CheckStatus, Style> = {
  pass: 'green',
  warn: 'yellow',
  fail: 'red',
  unknown: 'gray',
};

function num(value: number | null): string {
  return value === null ? '—' : String(value);
}

function time(ms: number): string {
  return ms > 0 ? new Date(ms).toISOString() : '—';
}

function renderCheck(check: RiskCheck, paint: Paint): string {
  const icon = paint(STATUS_ICON[check.status], STATUS_STYLE[check.status]);
  return `  ${icon} ${check.label.padEnd(28)} ${paint(check.detail, 'dim')}`;
}

export function renderAnalysis(
  snapshot: TokenSnapshot,
  report: RiskReport,
  options: RenderOptions = {},
): string {
  const paint = makePaint(options.color ?? false);
  const row = (label: string, value: string): string => `  ${label.padEnd(16)} ${value}`;
  const revoked = paint('revoked', 'green');

  const lines: string[] = [
    paint(`${snapshot.symbol || '???'} — ${snapshot.name || 'Unknown token'}`, 'bold', 'cyan'),
    paint(snapshot.mint, 'dim'),
    '',
    paint('Token', 'bold'),
    row('Supply', snapshot.totalSupply),
    row('Price (SOL)', num(snapshot.priceSol)),
    row('Market cap', num(snapshot.marketCapSol)),
    row('Liquidity (SOL)', num(snapshot.liquiditySol)),
    row('Deployer', snapshot.deployerWallet ?? '—'),
    row('Mint authority', snapshot.mintAuthority ?? revoked),
    row('Freeze authority', snapshot.freezeAuthority ?? revoked),
    row('Token program', snapshot.tokenProgram),
    row(
      'Extensions',
      snapshot.riskyExtensions.length > 0 ? snapshot.riskyExtensions.join(', ') : 'none',
    ),
    row('Source', snapshot.source),
    row('Created', time(snapshot.createdAt)),
    row('Observed', time(snapshot.observedAt)),
    '',
    `${paint('Risk', 'bold')}  ${paint(
      `${report.tier.toUpperCase()} (${report.score}/100)`,
      TIER_STYLE[report.tier],
      'bold',
    )}`,
    ...report.checks.map((check) => renderCheck(check, paint)),
    '',
    paint(`Sources: ${report.sources.join(', ')}`, 'dim'),
  ];

  return lines.join('\n');
}

/**
 * Compact two-line summary for the `watch` command live stream. Shows only the
 * fields that matter at a glance — tier, score, symbol/name, mint, and any
 * failed/warned checks. Pure: all values come from core types.
 */
export function renderWatchEvent(event: PipelineEvent, options: RenderOptions = {}): string {
  const paint = makePaint(options.color ?? false);
  const { snapshot, report, deployer, processingMs } = event;

  const tierBadge = paint(
    report.tier.toUpperCase().padEnd(8),
    TIER_STYLE[report.tier],
    'bold',
  );
  const score = paint(`${report.score}/100`, TIER_STYLE[report.tier]);
  const timestamp = new Date().toTimeString().slice(0, 8);
  const mintShort = `${snapshot.mint.slice(0, 4)}…${snapshot.mint.slice(-4)}`;
  const symbol = paint(snapshot.symbol || '???', 'bold');
  const name = snapshot.name || 'Unknown token';
  const latency = paint(`${processingMs}ms`, 'dim');

  const headerLine = `${paint(timestamp, 'dim')}  ${tierBadge} ${score}  ${symbol} — ${name}  ${paint(mintShort, 'dim')}  ${latency}`;

  const badChecks = report.checks.filter((c) => c.status === 'fail' || c.status === 'warn');
  const checksLine =
    badChecks.length === 0
      ? paint('           no issues', 'green')
      : '           ' +
        badChecks
          .map((c) => {
            const icon = paint(STATUS_ICON[c.status], STATUS_STYLE[c.status]);
            return `${icon} ${paint(c.label, 'dim')}`;
          })
          .join('  ');

  const deployerLine =
    deployer.wallet && deployer.tokensLaunched > 1
      ? paint(
          `           deployer ${deployer.wallet.slice(0, 8)}… — ${deployer.tokensLaunched} launches, ${deployer.knownRugs} rugs`,
          deployer.knownRugs > 0 ? 'red' : 'dim',
        )
      : null;

  return [headerLine, checksLine, ...(deployerLine ? [deployerLine] : [])].join('\n');
}

const SPARK = '▁▂▃▄▅▆▇█';

/** Render an equity series as a unicode sparkline. Empty/flat series degrade gracefully. */
function sparkline(values: number[]): string {
  if (values.length === 0) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  return values
    .map((v) => {
      const idx = span === 0 ? 0 : Math.round(((v - min) / span) * (SPARK.length - 1));
      return SPARK[idx];
    })
    .join('');
}

function sol(value: number): string {
  return `${value.toFixed(4)} SOL`;
}

/**
 * Summary of a paper-trading {@link SimAccount} — balances, the realized/
 * unrealized P&L split, open positions, and the equity curve as a sparkline.
 * Pure: every value is a field on the account (or derived by {@link equitySol}).
 */
export function renderSimAccount(account: SimAccount, options: RenderOptions = {}): string {
  const paint = makePaint(options.color ?? false);
  const row = (label: string, value: string): string => `  ${label.padEnd(16)} ${value}`;
  const eq = equitySol(account);
  const pnl = account.realizedPnlSol + account.unrealizedPnlSol;
  const pnlStyle: Style = pnl > 0 ? 'green' : pnl < 0 ? 'red' : 'gray';

  const lines: string[] = [
    paint(`SimAccount ${account.id}`, 'bold', 'cyan'),
    paint(`${account.mode} · ${account.trades.length} trades`, 'dim'),
    '',
    row('Starting', sol(account.startingBalanceSol)),
    row('Cash', sol(account.cashSol)),
    row('Realized P&L', paint(sol(account.realizedPnlSol), account.realizedPnlSol >= 0 ? 'green' : 'red')),
    row('Unrealized P&L', paint(sol(account.unrealizedPnlSol), account.unrealizedPnlSol >= 0 ? 'green' : 'red')),
    row('Equity', paint(sol(eq), pnlStyle, 'bold')),
  ];

  if (account.positions.length > 0) {
    lines.push('', paint('Positions', 'bold'));
    for (const p of account.positions) {
      lines.push(`  ${paint(`${p.mint.slice(0, 4)}…${p.mint.slice(-4)}`, 'dim')}  ${p.tokenAmount} @ ${p.avgEntrySol} SOL`);
    }
  }

  if (account.equityCurve.length > 1) {
    lines.push('', `${paint('Equity', 'bold')}  ${sparkline(account.equityCurve.map((e) => e.equitySol))}`);
  }

  return lines.join('\n');
}
