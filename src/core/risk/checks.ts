import type { RiskCheck, TokenSnapshot } from '../types';
import type { TokenHolder } from '../rpc';
import type { HoneypotProbe } from './providers/jupiter';

/** Tunable thresholds for the risk layer (sourced from config). */
export interface RiskThresholds {
  /** Top-10 share (%) at/above which concentration fails (BUILD_PLAN 1.3). */
  holderConcentrationHighPct: number;
  /** Liquidity (SOL) below which the pool is considered thin. */
  minLiquiditySol: number;
}

/** Inputs every on-chain risk check reads. Pure data in, a single RiskCheck out. */
export interface RiskInput {
  snapshot: TokenSnapshot;
  /** Largest token accounts (top holders) from the RPC layer; may be empty. */
  holders: TokenHolder[];
  /**
   * Owner wallet behind each holder in {@link holders}, same order — for the
   * insider-cluster check. Empty/absent when not resolved (e.g. the live feed
   * skips the extra RPC); the check then degrades to `unknown`.
   */
  holderOwners?: (string | null)[];
  /** Buy→sell round-trip simulation (Jupiter); absent ⇒ the sell-path check is `unknown`. */
  honeypot?: HoneypotProbe | null;
  /** Fresh-wallet probe over the top holders (count of brand-new sock-puppet wallets). */
  freshWallets?: { fresh: number; considered: number } | null;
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
 * Holder-diversity / insider-cluster check. Looks past per-account balances to
 * the wallets *behind* the top holders: a token where the top accounts collapse
 * to a handful of owners — or where one wallet holds via several accounts — is a
 * coordinated/insider distribution (the sock-puppet pattern rug detectors flag),
 * even when the headline top-10 percentage looks unremarkable. Needs owner data
 * ({@link RiskInput.holderOwners}); without it the check is `unknown` and weighs
 * nothing. Known LP/pool/excluded addresses are dropped so real AMMs don't trip it.
 */
export function checkInsiderCluster(input: RiskInput): RiskCheck {
  const id = 'insider_cluster';
  const label = 'Holder diversity (insiders)';
  const severity = 'high';
  const owners = input.holderOwners ?? [];

  if (owners.length === 0) {
    return { id, label, status: 'unknown', severity, detail: 'Holder owner data unavailable.' };
  }

  const supply = toBigInt(input.snapshot.totalSupply);
  const excluded = new Set<string>([...ALWAYS_EXCLUDED, ...input.excludeAddresses]);
  // Pair each top holder with its owner, dropping LP/excluded accounts & owners.
  const considered = input.holders
    .map((h, i) => ({ account: h.address, amount: toBigInt(h.amount), owner: owners[i] ?? null }))
    .filter((x) => x.owner !== null && !excluded.has(x.account) && !excluded.has(x.owner))
    .slice(0, 10);

  if (considered.length < 4) {
    return {
      id,
      label,
      status: 'unknown',
      severity,
      detail: 'Too few resolved holders to assess diversity.',
    };
  }

  // Roll the top accounts up to distinct owner wallets.
  const byOwner = new Map<string, { amount: bigint; accounts: number }>();
  for (const x of considered) {
    const cur = byOwner.get(x.owner as string) ?? { amount: 0n, accounts: 0 };
    byOwner.set(x.owner as string, { amount: cur.amount + x.amount, accounts: cur.accounts + 1 });
  }
  const distinct = byOwner.size;
  const accounts = considered.length;

  // Largest single owner's combined share, and whether it spans multiple accounts.
  let top = { owner: '', amount: 0n, accounts: 0 };
  for (const [owner, v] of byOwner) {
    if (v.amount > top.amount) top = { owner, amount: v.amount, accounts: v.accounts };
  }
  const topPct = supply > 0n ? Number((top.amount * 10000n) / supply) / 100 : 0;
  const highAt = input.thresholds.holderConcentrationHighPct;

  // Hidden whale: one wallet controls a high combined share across ≥2 accounts.
  if (top.accounts >= 2 && topPct >= highAt) {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: `One wallet holds ${topPct.toFixed(1)}% of supply across ${top.accounts} of the top accounts — hidden concentration.`,
    };
  }

  // Coordinated distribution: the top accounts trace back to very few wallets.
  if (distinct <= Math.ceil(accounts / 2)) {
    return {
      id,
      label,
      status: 'warn',
      severity,
      detail: `Top ${accounts} holders trace to only ${distinct} wallet${distinct === 1 ? '' : 's'} — looks coordinated/insider.`,
    };
  }

  return {
    id,
    label,
    status: 'pass',
    severity,
    detail: `Top ${accounts} holders are ${distinct} distinct wallets — no obvious clustering.`,
  };
}

/**
 * Deployer supply share — the classic memecoin red flag (research: a dev holding
 * more than ~5–6% of supply can dump on buyers). The deployer's bag is the sum of
 * top-holder token accounts whose OWNER is the deployer wallet, so it needs the
 * snapshot's `deployerWallet` + resolved {@link RiskInput.holderOwners}; without
 * either it's `unknown`. A deployer absent from the top holders reads as `pass`.
 */
export function checkDeployerHoldings(input: RiskInput): RiskCheck {
  const id = 'deployer_holdings';
  const label = 'Deployer supply share';
  const severity = 'high';
  const dev = input.snapshot.deployerWallet;
  const owners = input.holderOwners ?? [];
  const supply = toBigInt(input.snapshot.totalSupply);

  if (!dev || owners.length === 0 || supply <= 0n) {
    return { id, label, status: 'unknown', severity, detail: 'Deployer holdings unavailable.' };
  }

  let devAmount = 0n;
  input.holders.forEach((h, i) => {
    if (owners[i] === dev) devAmount += toBigInt(h.amount);
  });
  const pct = Number((devAmount * 10000n) / supply) / 100;

  if (pct >= 10) {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: `The deployer holds ${pct.toFixed(1)}% of supply — a large bag it can dump on buyers.`,
    };
  }
  if (pct >= 5) {
    return {
      id,
      label,
      status: 'warn',
      severity,
      detail: `The deployer holds ${pct.toFixed(1)}% of supply — above the ~5% caution line.`,
    };
  }
  return {
    id,
    label,
    status: 'pass',
    severity,
    detail:
      devAmount > 0n
        ? `The deployer holds ${pct.toFixed(1)}% of supply — modest.`
        : 'The deployer is not among the top holders.',
  };
}

/**
 * Fresh-wallet cluster — the 2026 bundle-rug tactic: a creator spins up 20–30
 * brand-new wallets, funds them from one source right before launch, and snipes
 * its own token so the holder list looks distributed. A high share of *freshly-
 * minted* wallets (almost no transaction history) among the top holders is the
 * tell. Needs the probe ({@link RiskInput.freshWallets}); without it the check is
 * `unknown` (the live feed skips the extra RPC; only the Analyze path probes).
 */
export function checkFreshWallets(input: RiskInput): RiskCheck {
  const id = 'fresh_wallets';
  const label = 'Fresh-wallet cluster';
  const severity = 'high';
  const fw = input.freshWallets;

  if (!fw || fw.considered < 4) {
    return {
      id,
      label,
      status: 'unknown',
      severity,
      detail: 'Holder wallet-age data unavailable.',
    };
  }
  const ratio = fw.fresh / fw.considered;
  const pct = Math.round(ratio * 100);
  if (ratio >= 0.7) {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: `${fw.fresh}/${fw.considered} top holders are brand-new wallets (${pct}%) — a coordinated bundle/sniper launch.`,
    };
  }
  if (ratio >= 0.5) {
    return {
      id,
      label,
      status: 'warn',
      severity,
      detail: `${fw.fresh}/${fw.considered} top holders are brand-new wallets (${pct}%) — possible insider cluster.`,
    };
  }
  return {
    id,
    label,
    status: 'pass',
    severity,
    detail: `${fw.fresh}/${fw.considered} top holders are fresh wallets — no obvious bundle pattern.`,
  };
}

/**
 * Sell-path / honeypot check from a simulated buy→sell round-trip (Jupiter). A
 * token you can buy but not sell is the canonical honeypot; a round-trip that
 * loses most of its value is a punitive transfer tax. Both are hard sell signals.
 * Degrades to `unknown` (weighs nothing) when the probe is absent, the token
 * isn't on Jupiter yet (pre-migration), or a quote was only transiently
 * unavailable — we never accuse on a flaky network.
 */
export function checkSellPath(input: RiskInput): RiskCheck {
  const id = 'sell_path';
  const label = 'Sell path (honeypot)';
  const severity = 'critical';
  const p = input.honeypot;

  if (!p) {
    return { id, label, status: 'unknown', severity, detail: 'Sell-path simulation unavailable.' };
  }
  if (p.reason === 'not-listed') {
    return {
      id,
      label,
      status: 'unknown',
      severity,
      detail:
        'Not tradable on Jupiter yet (pre-migration / unlisted) — the sell path can’t be simulated.',
    };
  }
  if (p.reason === 'unavailable') {
    return {
      id,
      label,
      status: 'unknown',
      severity,
      detail: 'Sell quote was temporarily unavailable.',
    };
  }
  if (p.reason === 'sell-blocked') {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: 'Buys route but a SELL does not — selling appears blocked. Honeypot pattern.',
    };
  }
  // reason 'ok' — judge the round-trip retention.
  const ratio = p.roundTripRatio ?? 1;
  const lossPct = (1 - ratio) * 100;
  if (ratio < 0.5) {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: `A simulated round-trip loses ${lossPct.toFixed(0)}% instantly — punitive sell tax or trap.`,
    };
  }
  if (ratio < 0.85) {
    return {
      id,
      label,
      status: 'warn',
      severity: 'high',
      detail: `A simulated round-trip loses ${lossPct.toFixed(0)}% to tax/slippage — hard to exit cleanly.`,
    };
  }
  return {
    id,
    label,
    status: 'pass',
    severity,
    detail: `Sell simulated cleanly (~${(ratio * 100).toFixed(0)}% retained on a round-trip).`,
  };
}

/**
 * Risky Token-2022 extensions — transfer hook (can block/redirect sells),
 * permanent delegate (can move anyone's tokens), default-frozen accounts. Any
 * present is a serious honeypot vector (BUILD_PLAN 1.3).
 */
export function checkToken2022Extensions(input: RiskInput): RiskCheck {
  const id = 'token2022_extensions';
  const label = 'Token-2022 risky extensions';
  const present = input.snapshot.riskyExtensions;

  if (present.length > 0) {
    return {
      id,
      label,
      status: 'fail',
      severity: 'high',
      detail: `Risky extensions present: ${present.join(', ')}.`,
    };
  }
  return {
    id,
    label,
    status: 'pass',
    severity: 'high',
    detail:
      input.snapshot.tokenProgram === 'token-2022'
        ? 'Token-2022 mint with no risky extensions.'
        : 'Standard SPL token (no Token-2022 extensions).',
  };
}

/**
 * Liquidity depth — thin liquidity is itself a rug/exit risk (easy to pull or
 * drain). Whether the LP is actually locked or burned is a harder, venue-specific
 * question delegated to the RugCheck second opinion (BUILD_PLAN 1.4).
 */
export function checkLiquidityDepth(input: RiskInput): RiskCheck {
  const id = 'liquidity_depth';
  const label = 'Liquidity depth';
  const severity = 'medium';
  const liquidity = input.snapshot.liquiditySol;
  const min = input.thresholds.minLiquiditySol;

  if (liquidity === null) {
    return {
      id,
      label,
      status: 'unknown',
      severity,
      detail: 'Liquidity unavailable; lock/burn status via RugCheck.',
    };
  }
  if (liquidity < min) {
    return {
      id,
      label,
      status: 'fail',
      severity,
      detail: `Thin liquidity: ${liquidity.toFixed(2)} SOL (min ${min}). Easy to pull or exit.`,
    };
  }
  if (liquidity < min * 2) {
    return {
      id,
      label,
      status: 'warn',
      severity,
      detail: `Modest liquidity: ${liquidity.toFixed(2)} SOL.`,
    };
  }
  return { id, label, status: 'pass', severity, detail: `Liquidity: ${liquidity.toFixed(2)} SOL.` };
}
