/**
 * Fingerprint and running history of a token deployer wallet. Persisted in
 * SQLite and updated on every launch we observe, so a repeat deployer — and
 * especially a repeat rugger — is recognized across runs (BUILD_PLAN 1.5).
 */
export interface DeployerProfile {
  /** The deployer wallet address. */
  wallet: string;
  /** First time we ever saw this wallet, unix milliseconds. */
  firstSeen: number;
  /** Count of tokens we've observed this wallet launch. */
  tokensLaunched: number;
  /** Of those, how many we later identified as rugs / honeypots. */
  knownRugs: number;
  /** Funding-graph neighbors, if computed (may be empty). */
  linkedWallets: string[];
  /** 0–100, higher = riskier deployer (same direction as RiskReport). */
  riskScore: number;
  /** Free-form analyst notes accumulated over time. */
  notes: string[];
}
