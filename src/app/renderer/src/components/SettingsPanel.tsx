import { useState } from 'react';
import { motion } from 'framer-motion';
import { COLORWAYS, applyTheme, saveTheme, loadTheme, swatchGradient } from '../theme';

/**
 * Settings — theme picker for now. The memecoin strategy/risk knobs were retired
 * in the kokintrader pivot; the real portfolio settings (base currency,
 * cost-basis method, rebalance band, data-source prefs) land with the config
 * rewrite.
 */
export function SettingsPanel() {
  const [theme, setTheme] = useState(loadTheme);

  function pick(id: string) {
    setTheme(id);
    applyTheme(id);
    saveTheme(id);
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <h1
        style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text)', margin: '0 0 0.25rem' }}
      >
        Settings
      </h1>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', lineHeight: 1.6, marginTop: 0 }}>
        Portfolio settings — base currency, cost-basis method (FIFO/LIFO/HIFO/average), rebalance
        band, and data-source preferences — arrive with the next build phase.
      </p>

      <h2
        style={{
          fontSize: '0.8125rem',
          fontWeight: 600,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          margin: '1.75rem 0 0.75rem',
        }}
      >
        Appearance
      </h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem' }}>
        {COLORWAYS.map((c) => {
          const active = c.id === theme;
          return (
            <motion.button
              key={c.id}
              onClick={() => {
                pick(c.id);
              }}
              whileTap={{ scale: 0.96 }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.5rem 0.75rem',
                borderRadius: '0.75rem',
                background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                border: `1px solid ${active ? 'var(--border-bright)' : 'var(--border)'}`,
                color: active ? 'var(--accent)' : 'var(--text-muted)',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: '0.8125rem',
                fontWeight: active ? 600 : 500,
              }}
            >
              <span
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: swatchGradient(c),
                  boxShadow: '0 0 0 1px rgba(255,255,255,0.12) inset',
                }}
              />
              {c.label}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
