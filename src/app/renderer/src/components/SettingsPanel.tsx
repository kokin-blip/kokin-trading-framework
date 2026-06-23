import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { COLORWAYS, applyTheme, saveTheme, loadTheme, swatchGradient } from '../theme';
import { ApiUsage } from './ApiUsage';
import type { StrategySettings } from '../../../ipc-types';

const SPRING = [0.32, 0.72, 0, 1] as const;

type Category = 'customize' | 'trading' | 'network' | 'about';

interface CategoryDef {
  id: Category;
  label: string;
  icon: React.ReactNode;
  soon?: boolean;
}

const ICON = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const CATEGORIES: CategoryDef[] = [
  {
    id: 'customize',
    label: 'Customize',
    icon: (
      <svg {...ICON}><circle cx="13.5" cy="6.5" r="2.5" /><path d="M3 6.5h8M16 6.5h5" /><circle cx="8" cy="17.5" r="2.5" /><path d="M3 17.5h2M10.5 17.5H21" /></svg>
    ),
  },
  {
    id: 'trading',
    label: 'Strategy',
    icon: <svg {...ICON}><path d="M3 17l5-5 3 3 7-8" /><path d="M14 7h5v5" /></svg>,
  },
  {
    id: 'network',
    label: 'Network',
    icon: <svg {...ICON}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18" /></svg>,
  },
  {
    id: 'about',
    label: 'About',
    soon: true,
    icon: <svg {...ICON}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>,
  },
];

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12.5 9.5 18 20 6.5" />
    </svg>
  );
}

/** A tiny in-context preview of a colorway, rendered with that colorway's color
 * regardless of the active theme. */
function MiniPreview({ rgb }: { rgb: string }) {
  const dot = (bg: string) => <span style={{ width: 6, height: 6, borderRadius: '50%', background: bg }} />;
  return (
    <div
      style={{
        position: 'relative',
        height: 88,
        borderRadius: 12,
        overflow: 'hidden',
        background: 'linear-gradient(180deg, #0b1013, #06090b)',
        border: '1px solid rgba(255,255,255,0.06)',
        padding: 12,
      }}
    >
      <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse 70% 60% at 18% -10%, rgb(${rgb} / 0.22), transparent 70%)` }} />
      <div style={{ position: 'relative', display: 'flex', gap: 5, marginBottom: 10 }}>
        {dot(`rgb(${rgb})`)}
        {dot('rgba(255,255,255,0.16)')}
        {dot('rgba(255,255,255,0.16)')}
      </div>
      <div style={{ position: 'relative', height: 6, width: '62%', borderRadius: 999, background: `rgb(${rgb} / 0.5)`, marginBottom: 6 }} />
      <div style={{ position: 'relative', height: 6, width: '40%', borderRadius: 999, background: 'rgba(255,255,255,0.10)' }} />
      <div
        style={{
          position: 'absolute',
          right: 12,
          bottom: 12,
          height: 16,
          width: 44,
          borderRadius: 999,
          background: `linear-gradient(180deg, rgb(${rgb}), color-mix(in srgb, rgb(${rgb}) 68%, #000))`,
          boxShadow: `0 4px 12px -4px rgb(${rgb} / 0.7)`,
        }}
      />
    </div>
  );
}

function ColorwayGrid() {
  const [theme, setTheme] = useState(loadTheme);

  function choose(id: string) {
    setTheme(id);
    applyTheme(id);
    saveTheme(id);
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))', gap: '0.875rem' }}>
      {COLORWAYS.map((c) => {
        const active = theme === c.id;
        return (
          <button
            key={c.id}
            onClick={() => { choose(c.id); }}
            className="glass-card card-hover"
            style={{
              padding: '0.75rem',
              cursor: 'pointer',
              fontFamily: 'inherit',
              textAlign: 'left',
              border: active ? '1px solid var(--border-bright)' : undefined,
              background: active ? 'var(--accent-soft)' : undefined,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.625rem',
            }}
          >
            <MiniPreview rgb={c.rgb} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0 0.125rem' }}>
              <span style={{ width: 14, height: 14, borderRadius: '50%', background: swatchGradient(c.rgb), flexShrink: 0, boxShadow: '0 0 0 1px rgba(255,255,255,0.12) inset' }} />
              <span style={{ flex: 1, fontSize: '0.8125rem', fontWeight: active ? 600 : 500, color: 'var(--text)' }}>{c.label}</span>
              {active && <span style={{ color: 'var(--accent)', display: 'inline-flex' }}><CheckIcon /></span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function SettingsPanel() {
  const [category, setCategory] = useState<Category>('customize');

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', height: '100%' }}>
      <div className="fade-up" style={{ marginBottom: '1.5rem' }}>
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Settings</p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>Make it yours.</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '208px 1fr', gap: '1.5rem', alignItems: 'start' }}>
        {/* ── Category rail ── */}
        <nav style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                disabled={cat.soon}
                onClick={() => { if (!cat.soon) setCategory(cat.id); }}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.625rem',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '0.75rem',
                  border: `1px solid ${active ? 'var(--border-bright)' : 'transparent'}`,
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: cat.soon ? 'var(--text-dim)' : active ? 'var(--accent)' : 'var(--text-muted)',
                  cursor: cat.soon ? 'default' : 'pointer',
                  fontFamily: 'inherit',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 600 : 500,
                  transition: 'all 180ms var(--ease-spring)',
                }}
              >
                {cat.icon}
                <span style={{ flex: 1, textAlign: 'left' }}>{cat.label}</span>
                {cat.soon && (
                  <span style={{ fontSize: '0.5625rem', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-dim)', border: '1px solid var(--border)', borderRadius: 999, padding: '0.05rem 0.35rem' }}>
                    Soon
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* ── Category content ── */}
        <motion.div
          key={category}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.26, ease: SPRING } }}
        >
          {category === 'customize' && <CustomizeContent />}
          {category === 'trading' && <StrategyContent />}
          {category === 'network' && <ApiUsage />}
        </motion.div>
      </div>
    </div>
  );
}

// Presets for the entry knobs.
const SELECTIVE_PRESET: StrategySettings = {
  requireMomentumForBuy: true,
  minPriceChangePctM5: 0,
  riskScoreBuyAtOrBelow: 15,
  minLiquiditySolForBuy: 30,
  requireBuyCatalyst: true,
};
const GATHER_PRESET: StrategySettings = {
  requireMomentumForBuy: false,
  minPriceChangePctM5: -100,
  riskScoreBuyAtOrBelow: 19,
  minLiquiditySolForBuy: 0,
  requireBuyCatalyst: false,
};

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      style={{
        width: 38,
        height: 22,
        borderRadius: 999,
        border: '1px solid var(--border)',
        background: on ? 'var(--accent-soft)' : 'var(--surface-2)',
        position: 'relative',
        cursor: 'pointer',
        transition: 'all 180ms var(--ease-spring)',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: on ? 18 : 2,
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: on ? 'var(--accent)' : 'var(--text-dim)',
          transition: 'left 180ms var(--ease-spring)',
        }}
      />
    </button>
  );
}

function Row({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', padding: '0.7rem 0', borderTop: '1px solid var(--border)' }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text)' }}>{label}</div>
        <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', lineHeight: 1.4 }}>{hint}</div>
      </div>
      <div style={{ flexShrink: 0 }}>{children}</div>
    </div>
  );
}

const numInput: React.CSSProperties = {
  width: 76,
  background: 'var(--surface-2)',
  border: '1px solid var(--border)',
  color: 'var(--text)',
  borderRadius: 'var(--radius-inner)',
  padding: '0.4rem 0.55rem',
  fontFamily: 'inherit',
  fontSize: '0.8rem',
  textAlign: 'right',
};

function StrategyContent() {
  const [s, setS] = useState<StrategySettings | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    void window.pumpdeck.getStrategySettings().then(setS);
  }, []);

  function apply(patch: Partial<StrategySettings>) {
    void window.pumpdeck.setStrategySettings(patch).then((next) => {
      setS(next);
      setSavedAt(Date.now());
    });
  }

  function presetMatches(p: StrategySettings): boolean {
    return !!s && (Object.keys(p) as (keyof StrategySettings)[]).every((k) => s[k] === p[k]);
  }

  if (!s) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h2 className="section-title" style={{ marginBottom: '0.3rem' }}>Signal entry</h2>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.8125rem', lineHeight: 1.5 }}>
          What it takes for the signal strategy to buy. Tighter = fewer, higher-conviction entries.
          Looser = more entries for gathering win/loss data faster. Changes apply live and are remembered.
        </p>
      </div>

      {/* Presets */}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          className={presetMatches(SELECTIVE_PRESET) ? 'btn-primary' : 'btn-ghost'}
          onClick={() => { apply(SELECTIVE_PRESET); }}
        >
          Selective (default)
        </button>
        <button
          className={presetMatches(GATHER_PRESET) ? 'btn-primary' : 'btn-ghost'}
          onClick={() => { apply(GATHER_PRESET); }}
        >
          Gather data (loose)
        </button>
        {savedAt !== null && (
          <span style={{ alignSelf: 'center', fontSize: '0.7rem', color: 'var(--tier-low)' }}>Saved ✓</span>
        )}
      </div>

      <div className="glass-card" style={{ padding: '0.4rem 1.1rem' }}>
        <Row label="Require momentum" hint="Only buy on confirmed early demand (rising price + net buyers).">
          <Toggle on={s.requireMomentumForBuy} onClick={() => { apply({ requireMomentumForBuy: !s.requireMomentumForBuy }); }} />
        </Row>
        <Row label="Min 5-min price change (%)" hint="Reject launches fading over the last 5 minutes.">
          <input type="number" style={numInput} defaultValue={s.minPriceChangePctM5}
            onBlur={(e) => { apply({ minPriceChangePctM5: Number(e.target.value) }); }} />
        </Row>
        <Row label="Max risk score to buy" hint="0–100, lower = safer. Buys only at/below this.">
          <input type="number" style={numInput} defaultValue={s.riskScoreBuyAtOrBelow}
            onBlur={(e) => { apply({ riskScoreBuyAtOrBelow: Number(e.target.value) }); }} />
        </Row>
        <Row label="Min liquidity to buy (SOL)" hint="Skip thin pools — high slippage, easy to dump.">
          <input type="number" style={numInput} defaultValue={s.minLiquiditySolForBuy}
            onBlur={(e) => { apply({ minLiquiditySolForBuy: Number(e.target.value) }); }} />
        </Row>
        <Row label="Require a catalyst" hint="Demand a positive reason (momentum / clean deployer / social), not just absence of red flags.">
          <Toggle on={s.requireBuyCatalyst} onClick={() => { apply({ requireBuyCatalyst: !s.requireBuyCatalyst }); }} />
        </Row>
      </div>

      <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
        Tip: switch to <strong>Gather data</strong> to collect a sample quickly, then read the closed-trade
        export and tighten back up once you can see the win rate.
      </p>
    </div>
  );
}

function CustomizeContent() {
  // Sub-tabs within Customize — Colorway today, room for more (typography, density…).
  const [sub, setSub] = useState<'colorway'>('colorway');
  const SUBS: { id: 'colorway'; label: string }[] = [{ id: 'colorway', label: 'Colorway' }];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* sub-tab bar */}
      <div style={{ display: 'inline-flex', gap: '0.125rem', padding: '0.25rem', borderRadius: '0.75rem', background: 'var(--surface-2)', border: '1px solid var(--border)', width: 'max-content' }}>
        {SUBS.map((s) => {
          const active = sub === s.id;
          return (
            <button
              key={s.id}
              onClick={() => { setSub(s.id); }}
              style={{
                position: 'relative',
                border: 'none',
                background: 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-muted)',
                borderRadius: '0.5rem',
                padding: '0.35rem 0.875rem',
                fontSize: '0.78125rem',
                fontWeight: active ? 600 : 500,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {active && (
                <motion.span
                  layoutId="settings-sub-pill"
                  transition={{ duration: 0.3, ease: SPRING }}
                  style={{ position: 'absolute', inset: 0, borderRadius: '0.5rem', background: 'var(--accent-soft)', border: '1px solid var(--border-bright)', zIndex: 0 }}
                />
              )}
              <span style={{ position: 'relative', zIndex: 1 }}>{s.label}</span>
            </button>
          );
        })}
      </div>

      {sub === 'colorway' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
          <div>
            <h2 className="section-title" style={{ marginBottom: '0.3rem' }}>Colorway</h2>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
              Pick an accent. The whole interface re-tints around it instantly — your choice is remembered.
            </p>
          </div>
          <ColorwayGrid />
        </div>
      )}
    </div>
  );
}
