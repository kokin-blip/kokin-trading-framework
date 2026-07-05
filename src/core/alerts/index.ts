/**
 * Alert rules — pure (CLAUDE.md §2) mapping of the portfolio's current state to
 * the things worth telling the user about: allocation that has drifted past their
 * band, a major changing its long-term regime (e.g. reclaiming/losing its 200-day
 * trend), and big 24-hour moves on coins they hold. The engine is stateless; the
 * caller owns cooldown/dedupe (so we don't re-nag) and persistence. Firing native
 * OS notifications + the history log live in the app shell, not here.
 */

import type { AssetRef } from '../types/portfolio';

/** What an alert is about. */
export type AlertKind =
  | 'allocation_drift'
  | 'regime_change'
  | 'big_move'
  | 'price_target'
  | 'paper_trade'
  | 'paper_profit'
  | 'algo_alpha'
  | 'policy_event'
  | 'evidence_change';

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

/**
 * A user-set price alert on one coin: notify when its live USD spot crosses the
 * threshold. One-shot by design — the app disables it once it fires (`triggeredAt`)
 * so it never re-nags; the user can re-arm it. `asset` is carried so any Coinbase
 * coin can be priced, not just held ones.
 */
export interface PriceTarget {
  id: string;
  asset: AssetRef;
  /** `above` fires when spot ≥ price; `below` fires when spot ≤ price. */
  direction: 'above' | 'below';
  /** USD threshold. */
  price: number;
  /** Optional user label, shown in the notification. */
  note: string | null;
  /** False = muted / already fired. */
  enabled: boolean;
  createdAt: number;
  /** Unix ms it last fired, or `null` if it hasn't. */
  triggeredAt: number | null;
}

/** Which rules are on, plus the big-move threshold. Persisted by the app. */
export interface AlertRulesConfig {
  driftEnabled: boolean;
  regimeEnabled: boolean;
  bigMoveEnabled: boolean;
  /** Absolute 24h percent move on a held coin that fires a big-move alert. */
  bigMovePct: number;
  /** Master toggle for user-set per-coin price targets. */
  priceTargetEnabled: boolean;
  /** Paper-wallet / paper-auto-trade simulation notifications. */
  paperEnabled: boolean;
  /** Notify when paper-auto simulates a trade or stands down by guardrail. */
  paperTradeEnabled: boolean;
  /** Notify when the paper wallet crosses a profit milestone. */
  paperProfitEnabled: boolean;
  /** Profit milestone size for paper alerts, in percent. */
  paperProfitStepPct: number;
  /** Notify when the algorithm's paper alpha vs buy-and-hold crosses a band. */
  algoAlphaEnabled: boolean;
  /** Absolute alpha (pp) vs hold that fires an attribution alert. */
  algoAlphaPct: number;
  /** Play an audible OS beep when a fresh notification batch fires. */
  soundEnabled: boolean;
  /** Suppress native notifications during a nightly window (alerts still log). */
  quietHoursEnabled: boolean;
  /** Quiet-hours start/end as local 24h hours [0–23]. Wraps midnight if start > end. */
  quietStartHour: number;
  quietEndHour: number;
}

/** True when `hour` (local 0–23) is inside the [start,end) quiet window (wraps midnight). */
export function isQuietHour(hour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false;
  return startHour < endHour
    ? hour >= startHour && hour < endHour
    : hour >= startHour || hour < endHour;
}

export const DEFAULT_ALERT_RULES: AlertRulesConfig = {
  driftEnabled: true,
  regimeEnabled: true,
  bigMoveEnabled: true,
  bigMovePct: 10,
  priceTargetEnabled: true,
  paperEnabled: true,
  paperTradeEnabled: true,
  paperProfitEnabled: true,
  paperProfitStepPct: 5,
  algoAlphaEnabled: true,
  algoAlphaPct: 3,
  soundEnabled: true,
  quietHoursEnabled: false,
  quietStartHour: 22,
  quietEndHour: 8,
};

/** Current-state inputs the rules read (all derived from existing app views). */
export interface AlertInput {
  /** Per-slice drift vs target, plus the user's rebalance band (pp). */
  drifts: { symbol: string; driftPct: number; bandPct: number }[];
  /** Long-term reads on majors: current action + whether above the 200-day. */
  regimes: { symbol: string; action: string; bull: boolean }[];
  /** Held coins' 24h moves. */
  movers: { symbol: string; change24hPct: number | null }[];
  /** User-set price alerts (any coin). Optional — defaults to none. */
  priceTargets?: PriceTarget[];
  /** Live USD spot by `AssetRef.id`, for evaluating price targets. */
  prices?: Record<string, number>;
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

function fmtUsd(n: number): string {
  // Sub-dollar coins need more precision than whole-dollar majors.
  const dp = Math.abs(n) >= 1 ? 2 : 6;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dp })}`;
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

  // User-set per-coin price targets. Fires when live spot crosses the threshold;
  // one-shot (the app disables the target on fire), so `key` is per-target, not
  // per-crossing. `enabled` is the master + per-target gate.
  if (config.priceTargetEnabled && input.priceTargets && input.prices) {
    for (const t of input.priceTargets) {
      if (!t.enabled) continue;
      const price = input.prices[t.asset.id];
      if (price === undefined || !Number.isFinite(price)) continue;
      const hit = t.direction === 'above' ? price >= t.price : price <= t.price;
      if (!hit) continue;
      alerts.push({
        key: `price:${t.id}`,
        kind: 'price_target',
        severity: 'warn',
        title: `${t.asset.symbol} ${t.direction === 'above' ? 'hit' : 'fell to'} ${fmtUsd(t.price)}`,
        body: `${t.asset.symbol} is at ${fmtUsd(price)} — your alert for ${
          t.direction === 'above' ? '≥' : '≤'
        } ${fmtUsd(t.price)}${t.note ? ` (${t.note})` : ''}.`,
        at: now,
      });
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
