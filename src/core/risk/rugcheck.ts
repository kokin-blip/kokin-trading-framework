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

const SEVERITY_RANK: Record<Severity, number> = {
  info: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/** Pick the more severe of two severities (never downgrades). */
function maxSeverity(a: Severity, b: Severity): Severity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

/**
 * High-signal coordinated-launch categories RugCheck reports. We give these
 * stable ids + plain labels and floor their severity, so the bundle/insider/
 * sniper detection RugCheck specializes in reads as a first-class signal instead
 * of a generic "RugCheck: …" line. Matched on the risk name (case-insensitive).
 */
const CATEGORIES: { match: RegExp; id: string; label: string; floor: Severity }[] = [
  { match: /insider/i, id: 'rc_insider', label: 'Insider holders', floor: 'high' },
  { match: /bundl/i, id: 'rc_bundled', label: 'Bundled launch', floor: 'high' },
  { match: /sniper/i, id: 'rc_sniper', label: 'Sniper activity', floor: 'medium' },
];

/**
 * Convert a RugCheck report into our `RiskCheck` shape so it merges into the same
 * weighted score as our on-chain checks (BUILD_PLAN 1.4). Severities are capped
 * at `high` — RugCheck is a corroborating second opinion, not the primary verdict
 * — except that the coordinated-launch {@link CATEGORIES} are floored so a known
 * bundle/insider signal can't slip through as a low-weight warning.
 */
export function rugCheckToChecks(report: RugCheckReport): RiskCheck[] {
  return report.risks.map((risk) => {
    const category = CATEGORIES.find((c) => c.match.test(risk.name));
    return {
      id: category ? category.id : `rugcheck_${slug(risk.name)}`,
      label: category ? category.label : `RugCheck: ${risk.name}`,
      status: levelToStatus(risk.level),
      severity: category
        ? maxSeverity(levelToSeverity(risk.level), category.floor)
        : levelToSeverity(risk.level),
      detail: risk.description || risk.name,
    };
  });
}
