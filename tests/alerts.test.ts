import { describe, expect, it } from 'vitest';
import {
  evaluateAlerts,
  applyCooldown,
  DEFAULT_ALERT_RULES,
  type AlertInput,
  type Alert,
  type AlertKind,
} from '../src/core/alerts';

const NOW = 1_000_000_000_000;

function input(over: Partial<AlertInput> = {}): AlertInput {
  return {
    drifts: [],
    regimes: [],
    movers: [],
    config: DEFAULT_ALERT_RULES,
    prevActions: {},
    now: NOW,
    ...over,
  };
}

describe('evaluateAlerts — allocation drift', () => {
  it('defaults paper notification controls on with a 5% profit step', () => {
    expect(DEFAULT_ALERT_RULES.paperEnabled).toBe(true);
    expect(DEFAULT_ALERT_RULES.paperTradeEnabled).toBe(true);
    expect(DEFAULT_ALERT_RULES.paperProfitEnabled).toBe(true);
    expect(DEFAULT_ALERT_RULES.paperProfitStepPct).toBe(5);
    expect(DEFAULT_ALERT_RULES.soundEnabled).toBe(true);
  });

  it('fires when |drift| ≥ band', () => {
    const { alerts } = evaluateAlerts(
      input({ drifts: [{ symbol: 'BTC', driftPct: 7, bandPct: 5 }] }),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.kind).toBe('allocation_drift');
    expect(alerts[0]!.key).toBe('drift:BTC');
    expect(alerts[0]!.title).toContain('over target');
  });

  it('stays quiet inside the band', () => {
    const { alerts } = evaluateAlerts(
      input({ drifts: [{ symbol: 'BTC', driftPct: 3, bandPct: 5 }] }),
    );
    expect(alerts).toHaveLength(0);
  });

  it('respects the rule toggle', () => {
    const { alerts } = evaluateAlerts(
      input({
        drifts: [{ symbol: 'BTC', driftPct: 9, bandPct: 5 }],
        config: { ...DEFAULT_ALERT_RULES, driftEnabled: false },
      }),
    );
    expect(alerts).toHaveLength(0);
  });
});

describe('evaluateAlerts — regime change', () => {
  it('fires only on a change from the previously-seen action', () => {
    const { alerts, actions } = evaluateAlerts(
      input({
        regimes: [{ symbol: 'ETH', action: 'accumulate', bull: true }],
        prevActions: { ETH: 'exit' },
      }),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.kind).toBe('regime_change');
    expect(alerts[0]!.title).toContain('exit → accumulate');
    expect(actions['ETH']).toBe('accumulate');
  });

  it('does not fire on first sight (no prior action)', () => {
    const { alerts, actions } = evaluateAlerts(
      input({ regimes: [{ symbol: 'ETH', action: 'hold', bull: true }] }),
    );
    expect(alerts).toHaveLength(0);
    expect(actions['ETH']).toBe('hold'); // seeded for next time
  });

  it('does not fire when the action is unchanged', () => {
    const { alerts } = evaluateAlerts(
      input({
        regimes: [{ symbol: 'ETH', action: 'hold', bull: true }],
        prevActions: { ETH: 'hold' },
      }),
    );
    expect(alerts).toHaveLength(0);
  });

  it('still refreshes the action map when the rule is off (no stale fire later)', () => {
    const { alerts, actions } = evaluateAlerts(
      input({
        regimes: [{ symbol: 'ETH', action: 'trim', bull: true }],
        prevActions: { ETH: 'hold' },
        config: { ...DEFAULT_ALERT_RULES, regimeEnabled: false },
      }),
    );
    expect(alerts).toHaveLength(0);
    expect(actions['ETH']).toBe('trim');
  });
});

describe('evaluateAlerts — big move', () => {
  it('fires past the threshold and ignores null moves', () => {
    const { alerts } = evaluateAlerts(
      input({
        movers: [
          { symbol: 'SOL', change24hPct: -14 },
          { symbol: 'XRP', change24hPct: 4 },
          { symbol: 'DOGE', change24hPct: null },
        ],
      }),
    );
    expect(alerts.map((a) => a.key)).toEqual(['move:SOL']);
  });
});

describe('applyCooldown', () => {
  const COOLDOWN: Record<AlertKind, number> = {
    allocation_drift: 1000,
    regime_change: 1000,
    big_move: 1000,
    paper_trade: 1000,
    paper_profit: 1000,
  };
  const a = (key: string, kind: AlertKind, at: number): Alert => ({
    key,
    kind,
    severity: 'info',
    title: key,
    body: key,
    at,
  });

  it('passes a first-seen key and records its time', () => {
    const { fresh, fired } = applyCooldown([a('move:SOL', 'big_move', NOW)], {}, NOW, COOLDOWN);
    expect(fresh).toHaveLength(1);
    expect(fired['move:SOL']).toBe(NOW);
  });

  it('suppresses a key still in cooldown but allows it after', () => {
    const r1 = applyCooldown([a('move:SOL', 'big_move', NOW)], { 'move:SOL': NOW - 500 }, NOW, COOLDOWN);
    expect(r1.fresh).toHaveLength(0);
    const r2 = applyCooldown([a('move:SOL', 'big_move', NOW)], { 'move:SOL': NOW - 1500 }, NOW, COOLDOWN);
    expect(r2.fresh).toHaveLength(1);
  });
});
