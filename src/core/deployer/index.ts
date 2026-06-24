import type { Db } from '../storage';
import type { DeployerProfile } from '../types/deployer';

interface DeployerRow {
  wallet: string;
  first_seen: number;
  tokens_launched: number;
  known_rugs: number;
  linked_wallets: string;
  risk_score: number;
  notes: string;
}

function rowToProfile(row: DeployerRow): DeployerProfile {
  return {
    wallet: row.wallet,
    firstSeen: row.first_seen,
    tokensLaunched: row.tokens_launched,
    knownRugs: row.known_rugs,
    linkedWallets: JSON.parse(row.linked_wallets) as string[],
    riskScore: row.risk_score,
    notes: JSON.parse(row.notes) as string[],
  };
}

/** 0–100, higher = riskier. Rug ratio weighted 80%; serial-launch pressure 20%. */
function computeRiskScore(tokensLaunched: number, knownRugs: number): number {
  if (tokensLaunched === 0) return 0;
  const rugRatio = knownRugs / tokensLaunched;
  const launchPressure = Math.min(tokensLaunched / 20, 1) * 20;
  return Math.min(Math.round(rugRatio * 80 + launchPressure), 100);
}

/**
 * Load an existing `DeployerProfile` from SQLite or return a fresh unsaved one.
 * Call {@link upsertDeployer} to persist.
 */
export function resolveDeployer(wallet: string, db: Db): DeployerProfile {
  const row = db.prepare('SELECT * FROM deployers WHERE wallet = ?').get(wallet) as
    | DeployerRow
    | undefined;

  if (row) return rowToProfile(row);

  return {
    wallet,
    firstSeen: Date.now(),
    tokensLaunched: 0,
    knownRugs: 0,
    linkedWallets: [],
    riskScore: 0,
    notes: [],
  };
}

/**
 * Top deployers seen this far, for the creator leaderboard — ranked by launch
 * volume, then rug count (most active, most repeat-offending first). Read-only;
 * the pipeline accrues this via {@link incrementLaunch} / {@link markRug}.
 */
export function getDeployerLeaderboard(db: Db, limit = 12): DeployerProfile[] {
  const rows = db
    .prepare(
      `SELECT * FROM deployers
       WHERE tokens_launched > 0
       ORDER BY tokens_launched DESC, known_rugs DESC, risk_score DESC
       LIMIT ?`,
    )
    .all(limit) as DeployerRow[];
  return rows.map(rowToProfile);
}

/** Upsert a `DeployerProfile` into the `deployers` table. */
export function upsertDeployer(profile: DeployerProfile, db: Db): void {
  db.prepare(
    `
    INSERT INTO deployers (wallet, first_seen, tokens_launched, known_rugs,
                           linked_wallets, risk_score, notes)
    VALUES (@wallet, @first_seen, @tokens_launched, @known_rugs,
            @linked_wallets, @risk_score, @notes)
    ON CONFLICT (wallet) DO UPDATE SET
      tokens_launched = excluded.tokens_launched,
      known_rugs      = excluded.known_rugs,
      linked_wallets  = excluded.linked_wallets,
      risk_score      = excluded.risk_score,
      notes           = excluded.notes
  `,
  ).run({
    wallet: profile.wallet,
    first_seen: profile.firstSeen,
    tokens_launched: profile.tokensLaunched,
    known_rugs: profile.knownRugs,
    linked_wallets: JSON.stringify(profile.linkedWallets),
    risk_score: profile.riskScore,
    notes: JSON.stringify(profile.notes),
  });
}

/**
 * Increment `tokensLaunched` for `wallet`, recompute `riskScore`, and persist.
 * Creates the profile if not yet tracked.
 */
export function incrementLaunch(wallet: string, db: Db): DeployerProfile {
  const profile = resolveDeployer(wallet, db);
  const updated: DeployerProfile = {
    ...profile,
    tokensLaunched: profile.tokensLaunched + 1,
  };
  updated.riskScore = computeRiskScore(updated.tokensLaunched, updated.knownRugs);
  upsertDeployer(updated, db);
  return updated;
}

/**
 * Mark a deployer's token as a rug/honeypot. Increments `knownRugs`,
 * recomputes `riskScore`, and persists.
 */
export function markRug(wallet: string, db: Db): DeployerProfile {
  const profile = resolveDeployer(wallet, db);
  const updated: DeployerProfile = {
    ...profile,
    knownRugs: profile.knownRugs + 1,
  };
  updated.riskScore = computeRiskScore(updated.tokensLaunched, updated.knownRugs);
  upsertDeployer(updated, db);
  return updated;
}
