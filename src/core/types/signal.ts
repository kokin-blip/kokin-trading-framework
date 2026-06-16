/** The kinds of actionable conclusion the decision engine can emit. */
export type SignalType = 'buy' | 'sell' | 'avoid' | 'watch';

/**
 * A decision-engine conclusion about one mint. Every signal must cite the
 * structures that justified it via {@link reason}; signals are produced by the
 * rules layer, never by the UI (CLAUDE.md §5, BUILD_PLAN 4.1).
 */
export interface Signal {
  /** What action this signal suggests. */
  type: SignalType;
  /** The mint this signal concerns. */
  mint: string;
  /** Why — references the risk / deployer / sentiment structures behind it. */
  reason: string;
  /** 0–1 confidence in this signal. */
  confidence: number;
  /** When this signal was created, unix milliseconds. */
  createdAt: number;
}
