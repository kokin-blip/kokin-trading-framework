import { describe, expect, it } from 'vitest';
import {
  evaluateAlerts,
  applyCooldown,
  isQuietHour,
  DEFAULT_ALERT_RULES,
  type AlertInput,
  type Alert,
  type AlertKind,
  type PriceTarget,
} from '../src/core/alerts';
import type { AssetRef } from '../src/core/types/portfolio';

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

describe('evaluateAlerts — price targets', () => {
  const btc: AssetRef = {
    id: 'BTC',
    symbol: 'BTC',
    name: 'Bitcoin',
    coinbaseProductId: 'BTC-USD',
    coingeckoId: 'bitcoin',
  };
  const target = (over: Partial<PriceTarget> = {}): PriceTarget => ({
    id: 't1',
    asset: btc,
    direction: 'above',
    price: 100_000,
    note: null,
    enabled: true,
    createdAt: NOW,
    triggeredAt: null,
    ...over,
  });

  it('fires when spot ≥ an above-target', () => {
    const { alerts } = evaluateAlerts(
      input({ priceTargets: [target()], prices: { BTC: 101_000 } }),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.kind).toBe('price_target');
    expect(alerts[0]!.key).toBe('price:t1');
  });

  it('does not fire when spot is below an above-target', () => {
    const { alerts } = evaluateAlerts(
      input({ priceTargets: [target()], prices: { BTC: 99_000 } }),
    );
    expect(alerts).toHaveLength(0);
  });

  it('fires when spot ≤ a below-target', () => {
    const { alerts } = evaluateAlerts(
      input({ priceTargets: [target({ direction: 'below', price: 90_000 })], prices: { BTC: 88_000 } }),
    );
    expect(alerts.map((a) => a.kind)).toEqual(['price_target']);
  });

  it('ignores disabled targets and the master toggle', () => {
    expect(
      evaluateAlerts(input({ priceTargets: [target({ enabled: false })], prices: { BTC: 200_000 } }))
        .alerts,
    ).toHaveLength(0);
    expect(
      evaluateAlerts(
        input({
          config: { ...DEFAULT_ALERT_RULES, priceTargetEnabled: false },
          priceTargets: [target()],
          prices: { BTC: 200_000 },
        }),
      ).alerts,
    ).toHaveLength(0);
  });

  it('skips a target with no live price', () => {
    const { alerts } = evaluateAlerts(input({ priceTargets: [target()], prices: {} }));
    expect(alerts).toHaveLength(0);
  });
});

describe('isQuietHour', () => {
  it('handles a window that wraps midnight (22 → 8)', () => {
    expect(isQuietHour(23, 22, 8)).toBe(true);
    expect(isQuietHour(2, 22, 8)).toBe(true);
    expect(isQuietHour(8, 22, 8)).toBe(false); // end is exclusive
    expect(isQuietHour(12, 22, 8)).toBe(false);
  });

  it('handles a same-day window (9 → 17)', () => {
    expect(isQuietHour(10, 9, 17)).toBe(true);
    expect(isQuietHour(17, 9, 17)).toBe(false);
    expect(isQuietHour(8, 9, 17)).toBe(false);
  });

  it('is never quiet when start === end', () => {
    expect(isQuietHour(5, 0, 0)).toBe(false);
  });
});

describe('applyCooldown', () => {
  const COOLDOWN: Record<AlertKind, number> = {
    allocation_drift: 1000,
    regime_change: 1000,
    big_move: 1000,
    price_target: 1000,
    policy_event: 1000,
    evidence_change: 1000,
    paper_trade: 1000,
    paper_profit: 1000,
    algo_alpha: 1000,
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
