import type { RiskCheck, TokenSnapshot } from '../types';
import type { TokenHolder } from '../rpc';

/** Tunable thresholds for the risk layer (sourced from config). */
export interface RiskThresholds {
  /** Top-10 share (%) at/above which concentration fails (BUILD_PLAN 1.3). */
  holderConcentrationHighPct: number;
}

/** Inputs every on-chain risk check reads. Pure data in, a single RiskCheck out. */
export interface RiskInput {
  snapshot: TokenSnapshot;
  /** Largest token accounts (top holders) from the RPC layer; may be empty. */
  holders: TokenHolder[];
  thresholds: RiskThresholds;
  /** Addresses excluded from concentration (LP/pool/curve, known programs). */
  excludeAddresses: string[];
}

/** Addresses always excluded from holder concentration. */
const ALWAYS_EXCLUDED = new Set<string>([
  '1nc1nerator11111111111111111111111111111111', // SOL incinerator (burn address)
]);

function toBigInt(value: string): bigint {
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function compareDesc(a: bigint, b: bigint): number {
  if (a < b) return 1;
  if (a > b) return -1;
  return 0;
}

/** Active mint authority means new supply can be minted at will — critical. */
export function checkMintAuthority(input: RiskInput): RiskCheck {
  const authority = input.snapshot.mintAuthority;
  const revoked = authority === null;
  return {
    id: 'mint_authority_revoked',
    label: 'Mint authority revoked',
    status: revoked ? 'pass' : 'fail',
    severity: 'critical',
    detail: revoked
      ? 'Mint authority is revoked — supply is fixed.'
      : `Active mint authority (${authority}) can mint unlimited new supply.`,
  };
}

/** Active freeze authority can freeze holder accounts — honeypot vector, critical. */
export function checkFreezeAuthority(input: RiskInput): RiskCheck {
  const authority = input.snapshot.freezeAuthority;
  const revoked = authority === null;
  return {
    id: 'freeze_authority_revoked',
    label: 'Freeze authority revoked',
    status: revoked ? 'pass' : 'fail',
    severity: 'critical',
    detail: revoked
      ? 'Freeze authority is revoked — accounts cannot be frozen.'
      : `Active freeze authority (${authority}) can freeze holders' accounts.`,
  };
}

/** Top-10 holder share of supply, excluding LP/known addresses. */
export function checkHolderConcentration(input: RiskInput): RiskCheck {
  const id = 'holder_concentration';
  const label = 'Holder concentration (top 10)';
  const severity = 'high';

  const supply = toBigInt(input.snapshot.totalSupply);
  const excluded = new Set<string>([...ALWAYS_EXCLUDED, ...input.excludeAddresses]);
  const considered = input.holders.filter((h) => !excluded.has(h.address));

  if (supply <= 0n || considered.length === 0) {
    return { id, label, status: 'unknown', severity, detail: 'Supply or holder data unavailable.' };
  }

  const top10 = [...considered]
    .sort((a, b) => compareDesc(toBigInt(a.amount), toBigInt(b.amount)))
    .slice(0, 10)
    .reduce((sum, h) => sum + toBigInt(h.amount), 0n);

  const pct = Number((top10 * 10000n) / supply) / 100;
  const highAt = input.thresholds.holderConcentrationHighPct;
  const warnAt = highAt * 0.6;
  const status = pct >= highAt ? 'fail' : pct >= warnAt ? 'warn' : 'pass';

  return {
    id,
    label,
    status,
    severity,
    detail: `Top 10 holders hold ${pct.toFixed(2)}% of supply (high ≥ ${highAt}%).`,
  };
}

/**
 * Token-2022 risky extensions (transfer hook / permanent delegate /
 * default-frozen accounts). Reported as `unknown` until the RPC layer can detect
 * the Token-2022 program and parse extensions, so it contributes nothing to the
 * score in the meantime (BUILD_PLAN 1.3).
 */
export function checkToken2022Extensions(): RiskCheck {
  return {
    id: 'token2022_extensions',
    label: 'Token-2022 risky extensions',
    status: 'unknown',
    severity: 'high',
    detail: 'Not yet evaluated — requires Token-2022 program detection and extension parsing.',
  };
}

/**
 * Liquidity locked or burned. Reported as `unknown` until LP/pool identification
 * and lock/burn inspection are wired in (BUILD_PLAN 1.3).
 */
export function checkLiquidityLockedOrBurned(): RiskCheck {
  return {
    id: 'liquidity_locked_or_burned',
    label: 'Liquidity locked or burned',
    status: 'unknown',
    severity: 'high',
    detail: 'Not yet evaluated — requires LP/pool identification and lock/burn inspection.',
  };
}
