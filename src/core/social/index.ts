/**
 * Social "intuition" layer — the opt-in confluence modifier ([[17]] Phase E).
 *
 * TWO reads of a coin's social/news picture, combined into a single bounded
 * conviction modifier:
 *   - PRIMARY     ({@link SocialSignal}): free CoinGecko community signals (crowd
 *     sentiment votes / watchlist attention / trending rank) → the main directional
 *     score. Source-agnostic by design — any provider that fills this shape works.
 *   - SECONDARY   ({@link SocialJudgment}): Gemini qualitative check over the same
 *     public market context → confirmation / caution / context.
 *
 * Consensus is the point (Erick's ask): when the two agree the modifier is
 * amplified and confidence is high; when they diverge it's damped toward zero and
 * flagged low-confidence. This is a MODIFIER to conviction/timing — never a trigger
 * on its own, and it must never override the price/trend/regime gate (CLAUDE.md).
 * Everything here is fail-safe: no data → no reads → the free price/trend path runs
 * exactly as before. Pure (CLAUDE.md §2).
 */

/** Quantitative social metrics for one asset (source-agnostic; today CoinGecko). */
export interface SocialSignal {
  symbol: string;
  /** Galaxy Score 0–100 (blend of price + social health). */
  galaxyScore: number | null;
  /** AltRank — 1 is best; lower is better. */
  altRank: number | null;
  /** Raw social volume (mentions/interactions). */
  socialVolume: number | null;
  /** Average social sentiment, normalized to −1..+1. */
  sentiment: number | null;
  /** Directional read distilled from the metrics, −1..+1. */
  score: number;
  source: 'coingecko';
}

/** A reasoned qualitative read (e.g. Gemini). */
export interface SocialJudgment {
  symbol: string;
  stance: 'bullish' | 'neutral' | 'bearish';
  /** Model's self-reported confidence, 0–1. */
  confidence: number;
  /** One-line justification (shown to the user). */
  rationale: string;
  source: 'gemini';
}

export type ConsensusVerdict = 'strong_agree' | 'agree' | 'mixed' | 'single_source' | 'none';

/** The combined result — a bounded modifier + how much to trust it. */
export interface SocialConsensus {
  symbol: string;
  /** Conviction modifier in [−1, 1]. Feeds confluence; never a standalone trigger. */
  modifier: number;
  verdict: ConsensusVerdict;
  /** 0–1 — high only when two independent reads agree. */
  confidence: number;
  signal: SocialSignal | null;
  judgment: SocialJudgment | null;
  /** Plain-English one-liner for the UI. */
  summary: string;
}

export interface ConsensusConfig {
  /** The quantitative social read is the main input when both reads are available. */
  primarySocialWeight: number;
  /** Gemini is a secondary check: confirmation/caution/context, not the main input. */
  aiCheckWeight: number;
  /** A primary-only read (no AI check) can still carry useful weight. */
  primaryOnlyWeight: number;
  /** A Gemini-only read is intentionally low weight. */
  aiOnlyWeight: number;
  /** |score| at/above which a read counts as "strong". */
  strongThreshold: number;
  /** Amplify the modifier when both sources strongly agree. */
  consensusBoost: number;
  /** Damp the modifier toward zero when the two disagree. */
  disagreeDampen: number;
}

export const DEFAULT_CONSENSUS_CONFIG: ConsensusConfig = {
  primarySocialWeight: 0.7,
  aiCheckWeight: 0.3,
  primaryOnlyWeight: 0.7,
  aiOnlyWeight: 0.25,
  strongThreshold: 0.35,
  consensusBoost: 1.25,
  disagreeDampen: 0.25,
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Distill the quantitative metrics into a directional −1..+1 score. The 0–100 health
 * score is the spine (centered at 50); sentiment nudges it; a strong rank adds a tilt.
 * Any missing metric simply doesn't contribute. Returns null when nothing is usable.
 */
export function socialSignalScore(
  m: Pick<SocialSignal, 'galaxyScore' | 'altRank' | 'socialVolume' | 'sentiment'>,
): number | null {
  const parts: number[] = [];
  const weights: number[] = [];
  if (m.galaxyScore !== null && Number.isFinite(m.galaxyScore)) {
    parts.push(clamp((m.galaxyScore - 50) / 50, -1, 1)); // 0→−1, 50→0, 100→+1
    weights.push(0.6);
  }
  if (m.sentiment !== null && Number.isFinite(m.sentiment)) {
    parts.push(clamp(m.sentiment, -1, 1));
    weights.push(0.3);
  }
  if (m.altRank !== null && Number.isFinite(m.altRank) && m.altRank > 0) {
    // Top-50 AltRank is a mild positive; deep ranks a mild negative.
    parts.push(clamp((100 - m.altRank) / 100, -1, 1));
    weights.push(0.1);
  }
  if (parts.length === 0) return null;
  const wsum = weights.reduce((s, w) => s + w, 0);
  return clamp(parts.reduce((s, p, i) => s + p * weights[i]!, 0) / wsum, -1, 1);
}

function judgmentScore(j: SocialJudgment): number {
  const dir = j.stance === 'bullish' ? 1 : j.stance === 'bearish' ? -1 : 0;
  return dir * clamp(j.confidence, 0, 1);
}

function fmtPct(n: number): string {
  return `${Math.round(Math.abs(n) * 100)}%`;
}

/**
 * Combine the quantitative signal + qualitative judgment into a consensus modifier.
 * Pure: the caller fetches the two reads (either may be null) and this decides how
 * much they agree and how strongly to nudge conviction.
 */
export function combineSocialConsensus(
  symbol: string,
  signal: SocialSignal | null,
  judgment: SocialJudgment | null,
  config: ConsensusConfig = DEFAULT_CONSENSUS_CONFIG,
): SocialConsensus {
  const s = signal ? clamp(signal.score, -1, 1) : null;
  const j = judgment ? clamp(judgmentScore(judgment), -1, 1) : null;
  const base = { symbol, signal, judgment };

  if (s === null && j === null) {
    return { ...base, modifier: 0, verdict: 'none', confidence: 0, summary: 'No social data (opt-in — connect a source).' };
  }

  if (s !== null && j === null) {
    const dir = s >= 0 ? 'positive' : 'negative';
    return {
      ...base,
      modifier: clamp(s * config.primaryOnlyWeight, -1, 1),
      verdict: 'single_source',
      confidence: Math.abs(s) * 0.65,
      summary: `Primary social read is ${dir} (${fmtPct(s)}). AI check unavailable, so confidence is capped.`,
    };
  }

  if (s === null && j !== null) {
    const only = j;
    const dir = only >= 0 ? 'positive' : 'negative';
    return {
      ...base,
      modifier: clamp(only * config.aiOnlyWeight, -1, 1),
      verdict: 'single_source',
      confidence: Math.abs(only) * 0.25,
      summary: `AI-only ${dir} context check (${fmtPct(only)}) — low weight until primary social metrics are available.`,
    };
  }

  if (s === null || j === null) {
    return { ...base, modifier: 0, verdict: 'none', confidence: 0, summary: 'No social data (opt-in — connect a source).' };
  }

  const social = s;
  const ai = j;
  const agree = (social > 0 && ai > 0) || (social < 0 && ai < 0);
  const bothStrong =
    Math.abs(social) >= config.strongThreshold && Math.abs(ai) >= config.strongThreshold;
  const weighted = social * config.primarySocialWeight + ai * config.aiCheckWeight;

  if (agree) {
    const verdict: ConsensusVerdict = bothStrong ? 'strong_agree' : 'agree';
    const modifier = clamp(weighted * (bothStrong ? config.consensusBoost : 1), -1, 1);
    const confidence = clamp(
      (Math.abs(social) * config.primarySocialWeight + Math.abs(ai) * config.aiCheckWeight) *
        (bothStrong ? 1 : 0.85),
      0,
      1,
    );
    const dir = modifier >= 0 ? 'bullish' : 'bearish';
    return {
      ...base,
      modifier,
      verdict,
      confidence,
      summary: `${bothStrong ? 'Strong ' : ''}${dir} conclusion — primary social metrics and the AI check agree (${fmtPct(modifier)}).`,
    };
  }

  // Disagreement → keep the primary read weighted, but damp hard and flag low confidence.
  return {
    ...base,
    modifier: clamp(weighted * config.disagreeDampen, -1, 1),
    verdict: 'mixed',
    confidence: 0.2,
    summary: 'Primary social metrics and the AI check disagree — conclusion is damped and low-confidence.',
  };
}
