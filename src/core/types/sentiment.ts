/**
 * Social-signal score for a ticker or mint. This is a *secondary* input only —
 * never a standalone trigger, only a modifier on on-chain signals
 * (CLAUDE.md §5, BUILD_PLAN 4.2).
 */
export interface SentimentScore {
  /** Ticker or mint the sentiment is about. */
  subject: string;
  /** Rate of new distinct mentions over the measurement window. */
  velocity: number;
  /** 0–1, weighted by account age / follower quality (bots down-weighted). */
  authenticityScore: number;
  /** How many mentions the score is based on. */
  sampleSize: number;
  /** When this score was computed, unix milliseconds. */
  computedAt: number;
}
