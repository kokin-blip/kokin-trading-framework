import type { RiskCheck, RiskTier, Severity } from '../types';

/** Per-severity weight a failing check adds to the 0–100 risk score. */
const SEVERITY_WEIGHT: Record<Severity, number> = {
  info: 0,
  low: 5,
  medium: 12,
  high: 25,
  critical: 50,
};

/** A failed check adds its full severity weight; a warn, half; pass/unknown, none. */
function contribution(check: RiskCheck): number {
  const weight = SEVERITY_WEIGHT[check.severity];
  if (check.status === 'fail') return weight;
  if (check.status === 'warn') return weight / 2;
  return 0;
}

/**
 * Map a 0–100 score (higher = riskier) plus a critical-failure flag to a tier.
 * A single critical-severity failure floors the tier at `high`, even if the
 * numeric score alone would land lower.
 */
export function toTier(score: number, hasCriticalFailure: boolean): RiskTier {
  if (score >= 75) return 'critical';
  if (score >= 40 || hasCriticalFailure) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}

/** Aggregate checks into a 0–100 risk score (higher = riskier) and a tier. */
export function scoreChecks(checks: RiskCheck[]): { score: number; tier: RiskTier } {
  const raw = checks.reduce((sum, check) => sum + contribution(check), 0);
  const score = Math.min(100, Math.round(raw));
  const hasCriticalFailure = checks.some((c) => c.severity === 'critical' && c.status === 'fail');
  return { score, tier: toTier(score, hasCriticalFailure) };
}
