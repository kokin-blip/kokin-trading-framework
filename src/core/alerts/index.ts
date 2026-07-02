/**
 * Alert rules — pure (CLAUDE.md §2) mapping of the portfolio's current state to
 * the things worth telling the user about: allocation that has drifted past their
 * band, a major changing its long-term regime (e.g. reclaiming/losing its 200-day
 * trend), and big 24-hour moves on coins they hold. The engine is stateless; the
 * caller owns cooldown/dedupe (so we don't re-nag) and persistence. Firing native
 * OS notifications + the history log live in the app shell, not here.
 */

/** What an alert is about. */
export type AlertKind = 'allocation_drift' | 'regime_change' | 'big_move' | 'paper_trade' | 'paper_profit';

/** How loud an alert is. `warn` = needs attention; `info` = FYI. */
export type AlertSeverity = 'info' | 'warn';

/** One thing worth surfacing to the user. */
export interface Alert {
  /** Stable identity for cooldown/dedupe (e.g. `drift:BTC`). */
  key: string;
  kind: AlertKind;
  severity: AlertSeverity;
  /** Short headline (notification title). */
  title: string;
  /** One-line detail (notification body). */
  body: string;
  /** Unix ms the alert was evaluated. */
  at: number;
}

/** Which rules are on, plus the big-move threshold. Persisted by the app. */
export interface AlertRulesConfig {
  driftEnabled: boolean;
  regimeEnabled: boolean;
  bigMoveEnabled: boolean;
  /** Absolute 24h percent move on a held coin that fires a big-move alert. */
  bigMovePct: number;
  /** Paper-wallet / paper-auto-trade simulation notifications. */
  paperEnabled: boolean;
  /** Notify when paper-auto simulates a trade or stands down by guardrail. */
  paperTradeEnabled: boolean;
  /** Notify when the paper wallet crosses a profit milestone. */
  paperProfitEnabled: boolean;
  /** Profit milestone size for paper alerts, in percent. */
  paperProfitStepPct: number;
  /** Play an audible OS beep when a fresh notification batch fires. */
  soundEnabled: boolean;
}

export const DEFAULT_ALERT_RULES: AlertRulesConfig = {
  driftEnabled: true,
  regimeEnabled: true,
  bigMoveEnabled: true,
  bigMovePct: 10,
  paperEnabled: true,
  paperTradeEnabled: true,
  paperProfitEnabled: true,
  paperProfitStepPct: 5,
  soundEnabled: true,
};

/** Current-state inputs the rules read (all derived from existing app views). */
export interface AlertInput {
  /** Per-slice drift vs target, plus the user's rebalance band (pp). */
  drifts: { symbol: string; driftPct: number; bandPct: number }[];
  /** Long-term reads on majors: current action + whether above the 200-day. */
  regimes: { symbol: string; action: string; bull: boolean }[];
  /** Held coins' 24h moves. */
  movers: { symbol: string; change24hPct: number | null }[];
  config: AlertRulesConfig;
  /** Last-seen long-term action per symbol — to detect a *change*. */
  prevActions: Record<string, string>;
  now: number;
}

/** Result: the candidate alerts + the refreshed last-seen action map. */
export interface AlertResult {
  alerts: Alert[];
  actions: Record<string, string>;
}

function fmtPct(n: number, dp = 1): string {
  return `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(dp)}`;
}

/**
 * Evaluate the rules against current state. Returns candidate alerts (the caller
 * still applies cooldown before firing) and the updated action map for next time.
 * Regime alerts only fire on a genuine change from the previously-seen action.
 */
export function evaluateAlerts(input: AlertInput): AlertResult {
  const { config, now } = input;
  const alerts: Alert[] = [];

  if (config.driftEnabled) {
    for (const d of input.drifts) {
      if (Number.isFinite(d.driftPct) && Math.abs(d.driftPct) >= d.bandPct && d.bandPct > 0) {
        const over = d.driftPct > 0;
        alerts.push({
          key: `drift:${d.symbol}`,
          kind: 'allocation_drift',
          severity: 'warn',
          title: `${d.symbol} drifted ${over ? 'over' : 'under'} target`,
          body: `${d.symbol} is ${fmtPct(d.driftPct)}pp ${over ? 'overweight' : 'underweight'} (band ±${d.bandPct}pp). Consider rebalancing.`,
          at: now,
        });
      }
    }
  }

  // Refresh the action map regardless of whether the rule is on (so toggling the
  // rule on later doesn't immediately fire stale transitions).
  const actions: Record<string, string> = { ...input.prevActions };
  for (const r of input.regimes) {
    const prev = input.prevActions[r.symbol];
    if (config.regimeEnabled && prev !== undefined && prev !== r.action) {
      alerts.push({
        key: `regime:${r.symbol}:${prev}->${r.action}`,
        kind: 'regime_change',
        severity: 'info',
        title: `${r.symbol}: ${prev} → ${r.action}`,
        body: `${r.symbol}'s long-term read changed to ${r.action.toUpperCase()} — now ${r.bull ? 'above' : 'below'} its 200-day trend.`,
        at: now,
      });
    }
    actions[r.symbol] = r.action;
  }

  if (config.bigMoveEnabled) {
    for (const m of input.movers) {
      if (m.change24hPct !== null && Math.abs(m.change24hPct) >= config.bigMovePct) {
        const up = m.change24hPct > 0;
        alerts.push({
          key: `move:${m.symbol}`,
          kind: 'big_move',
          severity: 'info',
          title: `${m.symbol} ${fmtPct(m.change24hPct)}% today`,
          body: `${m.symbol} is ${up ? 'up' : 'down'} ${Math.abs(m.change24hPct).toFixed(1)}% in 24h.`,
          at: now,
        });
      }
    }
  }

  return { alerts, actions };
}

/**
 * Filter candidate alerts to those that should actually fire now, given when each
 * key last fired. Returns the survivors + the updated fired-at map. Pure so the
 * cooldown policy is testable; the caller persists `fired`.
 */
export function applyCooldown(
  candidates: Alert[],
  fired: Record<string, number>,
  now: number,
  cooldownMsByKind: Record<AlertKind, number>,
): { fresh: Alert[]; fired: Record<string, number> } {
  const out: Alert[] = [];
  const next = { ...fired };
  for (const a of candidates) {
    const last = fired[a.key];
    if (last === undefined || now - last >= cooldownMsByKind[a.kind]) {
      out.push(a);
      next[a.key] = now;
    }
  }
  return { fresh: out, fired: next };
}
