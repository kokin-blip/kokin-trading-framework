/**
 * Decision layer — config-driven rules over risk/deployer/liquidity produce
 * Signal[], each citing the structures that justified it. BUILD_PLAN 4.1.
 *
 * Design principles:
 *  - Pure functions: all inputs passed in, no I/O, no globals.
 *  - Multiple signals can fire for one token; consumers call hasAvoidSignal()
 *    before acting on buy/watch signals.
 *  - Each signal's reason cites the actual values (scores, check labels,
 *    deployer counts) so the UI can render it verbatim as a traceable explanation.
 */

import type { TokenSnapshot } from '../types/token';
import type { RiskReport } from '../types/risk';
import type { DeployerProfile } from '../types/deployer';
import type { SentimentScore } from '../types/sentiment';
import type { TokenMomentum } from '../ingestion/enricher';
import type { Signal } from '../types/signal';
import type { Thresholds } from '../config/schema';

export { evaluateExitPlan, type PositionMark, type ExitAction, type ExitEvaluation } from './exit';

// ---------------------------------------------------------------------------
// Public API types
// ---------------------------------------------------------------------------

export interface DecisionInput {
  snapshot: TokenSnapshot;
  report: RiskReport;
  /** Null when the deployer wallet could not be resolved. */
  deployer: DeployerProfile | null;
  /** Phase 4.2 — optional; ignored when absent. */
  sentiment?: SentimentScore | null;
  /** Early-demand signals (DexScreener recent activity); absent ⇒ unconfirmed. */
  momentum?: TokenMomentum | null;
}

export interface DecisionOptions {
  thresholds: Thresholds;
}

// ---------------------------------------------------------------------------
// Internal rule type
// ---------------------------------------------------------------------------

type Rule = (input: DecisionInput, options: DecisionOptions, now: number) => Signal | null;

// ---------------------------------------------------------------------------
// Rules (one condition each — independently testable)
// ---------------------------------------------------------------------------

/**
 * Any check with severity 'critical' that failed is a hard avoid.
 * Covers active mint authority, active freeze authority, etc.
 */
const ruleCriticalChecks: Rule = ({ snapshot, report }, _opts, now) => {
  const critFails = report.checks.filter((c) => c.status === 'fail' && c.severity === 'critical');
  if (critFails.length === 0) return null;
  const labels = critFails.map((c) => c.label).join(', ');
  return {
    type: 'avoid',
    mint: snapshot.mint,
    reason: `Critical risk check${critFails.length > 1 ? 's' : ''} failed: ${labels}`,
    confidence: 0.95,
    createdAt: now,
  };
};

/**
 * Deployer has at least one confirmed rug — strong avoid regardless of current score.
 */
const ruleKnownRugger: Rule = ({ snapshot, deployer }, _opts, now) => {
  if (!deployer || deployer.knownRugs === 0) return null;
  const rugRate = ((deployer.knownRugs / deployer.tokensLaunched) * 100).toFixed(0);
  return {
    type: 'avoid',
    mint: snapshot.mint,
    reason: `Deployer ${deployer.wallet.slice(0, 8)}… has ${deployer.knownRugs} known rug${deployer.knownRugs > 1 ? 's' : ''} / ${deployer.tokensLaunched} launches (${rugRate}% rug rate)`,
    confidence: Math.min(0.97, 0.7 + deployer.knownRugs * 0.05),
    createdAt: now,
  };
};

/**
 * Aggregate risk score at or above the configured avoid threshold.
 */
const ruleHighRiskScore: Rule = ({ snapshot, report }, { thresholds }, now) => {
  if (report.score < thresholds.riskScoreAvoidAtOrAbove) return null;
  const excess = report.score - thresholds.riskScoreAvoidAtOrAbove;
  return {
    type: 'avoid',
    mint: snapshot.mint,
    reason: `Risk score ${report.score}/100 meets the avoid threshold of ${thresholds.riskScoreAvoidAtOrAbove} (tier: ${report.tier})`,
    confidence: Math.min(0.95, 0.6 + excess / 100),
    createdAt: now,
  };
};

/**
 * Liquidity known and below the configured minimum — execution risk too high.
 */
const ruleThinLiquidity: Rule = ({ snapshot }, { thresholds }, now) => {
  if (snapshot.liquiditySol === null) return null;
  if (snapshot.liquiditySol >= thresholds.minLiquiditySol) return null;
  return {
    type: 'avoid',
    mint: snapshot.mint,
    reason: `Liquidity ${snapshot.liquiditySol.toFixed(2)} SOL is below the minimum ${thresholds.minLiquiditySol} SOL`,
    confidence: 0.8,
    createdAt: now,
  };
};

/**
 * Medium risk tier: worth watching but not worth buying without more information.
 */
const ruleMediumRisk: Rule = ({ snapshot, report }, { thresholds }, now) => {
  if (report.tier !== 'medium') return null;
  if (report.score >= thresholds.riskScoreAvoidAtOrAbove) return null; // ruleHighRiskScore handles this
  const warnLabels = report.checks
    .filter((c) => c.status === 'warn')
    .slice(0, 2)
    .map((c) => c.label);
  const detail = warnLabels.length > 0 ? `: ${warnLabels.join(', ')}` : '';
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: `Medium risk score ${report.score}/100${detail} — proceed with caution`,
    confidence: 0.6,
    createdAt: now,
  };
};

/**
 * Deployer has multiple clean launches — informational, slight positive signal.
 */
const ruleRepeatCleanDeployer: Rule = ({ snapshot, deployer }, _opts, now) => {
  if (!deployer || deployer.tokensLaunched <= 1 || deployer.knownRugs > 0) return null;
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: `Deployer ${deployer.wallet.slice(0, 8)}… has ${deployer.tokensLaunched} launches with no known rugs — track record exists`,
    confidence: 0.55,
    createdAt: now,
  };
};

/**
 * Deployer wallet has exactly one observed launch — no track record to evaluate.
 */
const ruleFreshDeployer: Rule = ({ snapshot, deployer }, _opts, now) => {
  if (!deployer || deployer.tokensLaunched !== 1) return null;
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: `Deployer ${deployer.wallet.slice(0, 8)}… has only 1 observed launch — no prior track record`,
    confidence: 0.5,
    createdAt: now,
  };
};

/**
 * Deployer wallet could not be resolved — cannot assess history.
 */
const ruleUnknownDeployer: Rule = ({ snapshot, deployer }, _opts, now) => {
  if (deployer !== null) return null;
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: 'Deployer wallet could not be resolved — no prior history available',
    confidence: 0.5,
    createdAt: now,
  };
};

/**
 * A positive *reason to buy*, not merely the absence of red flags. Returns the
 * catalyst note when one is present:
 *  - a clean repeat-deployer track record (≥2 launches, no known rugs), or
 *  - genuine social velocity (≥50 mentions/hr at ≥65% authenticity).
 * This is what separates a real entry from "just isn't an obvious scam".
 */
function buyCatalyst({ deployer, sentiment, momentum }: DecisionInput): string | null {
  if (momentum && hasConfirmedDemand(momentum, 0)) {
    const change = momentum.priceChangePctM5 ?? momentum.priceChangePctH1 ?? 0;
    const window = momentum.priceChangePctM5 !== null ? '5m' : '1h';
    return `early demand: ${change.toFixed(0)}% / ${window}, ${momentum.buysM5}↑ vs ${momentum.sellsM5}↓ buys`;
  }
  if (deployer && deployer.tokensLaunched > 1 && deployer.knownRugs === 0) {
    return `deployer has ${deployer.tokensLaunched} clean launches`;
  }
  if (sentiment && sentiment.velocity >= 50 && sentiment.authenticityScore >= 0.65) {
    return `social velocity ${sentiment.velocity.toFixed(0)}/hr at ${(sentiment.authenticityScore * 100).toFixed(0)}% authenticity`;
  }
  return null;
}

/**
 * Confirmed early demand = recent price momentum at/above `minPctM5` AND net buy
 * pressure (more buys than sells in the last 5 min). Requires both the 5-min
 * change and the txn counts to be present — a fresh mint with no pair yet has
 * neither, so it reads as unconfirmed (caller declines the buy).
 */
function hasConfirmedDemand(m: TokenMomentum, minPctM5: number): boolean {
  // Prefer the 5-min change; fall back to the 1-hour change when the provider
  // omits m5 (common right after launch). Either way demand must be rising.
  const change = m.priceChangePctM5 ?? m.priceChangePctH1;
  if (change === null || change < minPctM5) return false;
  // Net buy pressure over the last 5 minutes — requires the txn counts.
  if (m.buysM5 === null || m.sellsM5 === null) return false;
  return m.buysM5 > m.sellsM5;
}

/** Clamp `x` into [lo, hi]. */
function clamp(x: number, lo = 0, hi = 1): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Buy conviction (0–1) for a token that has ALREADY cleared the {@link ruleLowRiskBuy}
 * gate — a confluence score that grades *how good* the entry is, so position
 * sizing can scale with edge (research: size by conviction, never beyond a cap).
 * Higher = stronger. A weighted blend of independent axes:
 *  - risk headroom (30%): how far the score sits below the buy ceiling;
 *  - momentum (30%): 5-min (or 1-h) price change + net buy pressure;
 *  - liquidity (20%): depth above the buy floor (a deeper pool = a cleaner fill);
 *  - deployer (10%): a clean repeat track record vs unknown/fresh;
 *  - social (10%): authentic velocity, when present.
 * Pure: a function of the same inputs the rules already read.
 */
export function buyConviction(input: DecisionInput, thresholds: Thresholds): number {
  const { snapshot, report, deployer, sentiment, momentum } = input;

  // Risk headroom: score 0 → 1, at the buy ceiling → 0.
  const ceiling = Math.max(1, thresholds.riskScoreBuyAtOrBelow);
  const riskHeadroom = clamp((ceiling - report.score) / ceiling);

  // Momentum: change saturates at +20%; buy pressure from the buy/sell split.
  let momentumScore = 0;
  if (momentum) {
    const change = momentum.priceChangePctM5 ?? momentum.priceChangePctH1 ?? 0;
    const changeScore = clamp(change / 20);
    const buys = momentum.buysM5 ?? 0;
    const sells = momentum.sellsM5 ?? 0;
    const ratio = buys + sells > 0 ? buys / (buys + sells) : 0.5;
    const pressureScore = clamp((ratio - 0.5) / 0.5);
    momentumScore = 0.6 * changeScore + 0.4 * pressureScore;
  }

  // Liquidity depth above the buy floor; saturates at ~3× the floor.
  const floor = Math.max(1, thresholds.minLiquiditySolForBuy);
  const liquidityScore =
    snapshot.liquiditySol === null ? 0 : clamp((snapshot.liquiditySol - floor) / (2 * floor));

  // Deployer: a clean multi-launch record is a positive; unknown/fresh is neutral-low.
  const deployerScore =
    deployer && deployer.tokensLaunched > 1 && deployer.knownRugs === 0 ? 1 : deployer ? 0.4 : 0.4;

  // Social: authentic velocity adds, otherwise neutral-zero.
  const socialScore =
    sentiment && sentiment.velocity >= 50 ? clamp(sentiment.authenticityScore) : 0;

  const conviction =
    0.3 * riskHeadroom +
    0.3 * momentumScore +
    0.2 * liquidityScore +
    0.1 * deployerScore +
    0.1 * socialScore;

  // Never report zero for a token that cleared the buy gate — it IS a buy.
  return clamp(conviction, 0.1, 1);
}

/**
 * A genuine entry — not just "not a rug". A buy requires positive conviction on
 * every axis: a comfortably-low score (not merely low tier), real liquidity
 * depth (well above the bare watchlist floor — thin liquidity is a bad,
 * easily-dumped entry), non-concentrated supply, a deployer with no known rugs,
 * and (when `requireBuyCatalyst`) an actual catalyst. Tokens that are low-risk
 * but fail these gates are left to the `watch` rules, not bought.
 */
const ruleLowRiskBuy: Rule = (input, { thresholds }, now) => {
  const { snapshot, report, deployer } = input;
  if (report.tier !== 'low') return null;
  // Comfortably low score, not just inside the low tier.
  if (report.score > thresholds.riskScoreBuyAtOrBelow) return null;
  // No critical/high check failures.
  if (
    report.checks.some(
      (c) => c.status === 'fail' && (c.severity === 'critical' || c.severity === 'high'),
    )
  ) {
    return null;
  }
  // Liquidity must be KNOWN and deep enough for a sane entry.
  if (snapshot.liquiditySol === null || snapshot.liquiditySol < thresholds.minLiquiditySolForBuy) {
    return null;
  }
  // Don't buy into concentrated supply — whales can dump on you.
  const conc = report.checks.find((c) => c.id === 'holder_concentration');
  if (conc && (conc.status === 'fail' || conc.status === 'warn')) return null;
  // Never buy from a confirmed rugger.
  if (deployer && deployer.knownRugs > 0) return null;
  // Demand confirmation: only buy launches showing early momentum + net buying,
  // never ones already fading (or with no market data yet). The real entry edge.
  if (thresholds.requireMomentumForBuy) {
    if (!input.momentum || !hasConfirmedDemand(input.momentum, thresholds.minPriceChangePctM5)) {
      return null;
    }
  }
  // Require a positive catalyst unless explicitly disabled.
  const catalyst = buyCatalyst(input);
  if (thresholds.requireBuyCatalyst && catalyst === null) return null;

  const note = catalyst !== null ? `; ${catalyst}` : '';
  const conviction = buyConviction(input, thresholds);
  return {
    type: 'buy',
    mint: snapshot.mint,
    reason: `Low risk ${report.score}/100, ${snapshot.liquiditySol.toFixed(0)} SOL liquidity${note} — favorable entry (conviction ${conviction.toFixed(2)})`,
    confidence: conviction,
    createdAt: now,
  };
};

/**
 * High authentic social velocity (≥50 mentions/hr, ≥65% authenticity) is genuine
 * community interest worth *watching* — but on its own it is not a buy (hype is
 * not edge). It feeds {@link buyCatalyst}; a buy still requires the full
 * {@link ruleLowRiskBuy} gate to clear.
 */
const ruleSentimentPositive: Rule = ({ snapshot, sentiment }, _opts, now) => {
  if (!sentiment) return null;
  if (sentiment.velocity < 50 || sentiment.authenticityScore < 0.65) return null;
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: `${sentiment.subject} social velocity ${sentiment.velocity.toFixed(0)}/hr with ${(sentiment.authenticityScore * 100).toFixed(0)}% authenticity score — genuine community interest`,
    confidence: Math.min(0.7, 0.45 + sentiment.authenticityScore * 0.35),
    createdAt: now,
  };
};

/**
 * Velocity spike paired with low authenticity suggests coordinated bot activity
 * or a manufactured pump — flag for extra scrutiny.
 */
const ruleSentimentSuspicious: Rule = ({ snapshot, sentiment }, _opts, now) => {
  if (!sentiment) return null;
  if (sentiment.velocity < 30 || sentiment.authenticityScore >= 0.35) return null;
  return {
    type: 'watch',
    mint: snapshot.mint,
    reason: `${sentiment.subject} has ${sentiment.velocity.toFixed(0)}/hr mentions but only ${(sentiment.authenticityScore * 100).toFixed(0)}% authenticity — possible coordinated activity`,
    confidence: 0.6,
    createdAt: now,
  };
};

// ---------------------------------------------------------------------------
// Ordered rule list (avoids first, then watches, buy last)
// ---------------------------------------------------------------------------

const RULES: Rule[] = [
  ruleCriticalChecks,
  ruleKnownRugger,
  ruleHighRiskScore,
  ruleThinLiquidity,
  ruleMediumRisk,
  ruleRepeatCleanDeployer,
  ruleFreshDeployer,
  ruleUnknownDeployer,
  ruleSentimentSuspicious,
  ruleLowRiskBuy,
  ruleSentimentPositive,
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Run all decision rules against the provided input. Returns every signal any
 * rule emitted — multiple signals can fire for one token.
 *
 * Consumers should call {@link hasAvoidSignal} before acting on any buy/watch
 * signal, since avoid signals take precedence.
 *
 * @param input   - Snapshot, risk report, deployer profile, optional sentiment.
 * @param options - Thresholds from user config.
 * @param now     - Injectable clock (unix ms); defaults to Date.now().
 */
export function evaluate(
  input: DecisionInput,
  options: DecisionOptions,
  now = Date.now(),
): Signal[] {
  return RULES.flatMap((rule) => {
    const sig = rule(input, options, now);
    return sig !== null ? [sig] : [];
  });
}

/**
 * True if any signal in the array is an 'avoid' — the consumer should not
 * attempt to buy this token.
 */
export function hasAvoidSignal(signals: Signal[]): boolean {
  return signals.some((s) => s.type === 'avoid');
}

/**
 * Returns only the highest-confidence signal of each type, sorted by
 * confidence descending. Useful for compact UI display.
 */
export function topSignals(signals: Signal[]): Signal[] {
  const byType = new Map<string, Signal>();
  for (const sig of signals) {
    const existing = byType.get(sig.type);
    if (!existing || sig.confidence > existing.confidence) {
      byType.set(sig.type, sig);
    }
  }
  return [...byType.values()].sort((a, b) => b.confidence - a.confidence);
}
