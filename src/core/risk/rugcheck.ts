import type { CheckStatus, RiskCheck, Severity } from '../types';

/** A single risk RugCheck reports for a token. */
export interface RugCheckRisk {
  name: string;
  description: string;
  /** RugCheck severity label, e.g. 'warn' | 'danger' | 'info'. */
  level: string;
}

/**
 * Normalized subset of a RugCheck token report. The live response carries much
 * more; this is a defensive subset (CLAUDE.md §8 — verify shapes live).
 */
export interface RugCheckReport {
  mint: string;
  /** RugCheck's own normalized score (0–100, higher = riskier) if present, else null. */
  score: number | null;
  risks: RugCheckRisk[];
}

function levelToStatus(level: string): CheckStatus {
  const l = level.toLowerCase();
  if (l === 'danger' || l === 'critical' || l === 'high') return 'fail';
  if (l === 'warn' || l === 'warning' || l === 'medium') return 'warn';
  return 'unknown';
}

function levelToSeverity(level: string): Severity {
  const l = level.toLowerCase();
  if (l === 'danger' || l === 'critical' || l === 'high') return 'high';
  if (l === 'warn' || l === 'warning' || l === 'medium') return 'medium';
  return 'info';
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Convert a RugCheck report into our `RiskCheck` shape so it merges into the same
 * weighted score as our on-chain checks (BUILD_PLAN 1.4). Severities are capped
 * at `high` — RugCheck is a corroborating second opinion, not the primary verdict.
 */
export function rugCheckToChecks(report: RugCheckReport): RiskCheck[] {
  return report.risks.map((risk) => ({
    id: `rugcheck_${slug(risk.name)}`,
    label: `RugCheck: ${risk.name}`,
    status: levelToStatus(risk.level),
    severity: levelToSeverity(risk.level),
    detail: risk.description || risk.name,
  }));
}
