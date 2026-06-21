import { useEffect, useState } from 'react';
import { animate } from 'framer-motion';
import type { RiskTier } from '../../../../core/types';

const TIER_COLOR: Record<RiskTier, string> = {
  low: '#34d399',
  medium: '#fbbf24',
  high: '#fb7185',
  critical: '#f43f5e',
};

const TIER_BG: Record<RiskTier, string> = {
  low: 'rgba(52,211,153,0.12)',
  medium: 'rgba(251,191,36,0.12)',
  high: 'rgba(251,113,133,0.12)',
  critical: 'rgba(244,63,94,0.16)',
};

/** Count a number up from 0 → target with spring easing. */
function useCountUp(target: number, enabled: boolean): number {
  const [value, setValue] = useState(enabled ? 0 : target);
  useEffect(() => {
    if (!enabled) {
      setValue(target);
      return;
    }
    const controls = animate(0, target, {
      duration: 0.9,
      ease: [0.32, 0.72, 0, 1],
      onUpdate: (v) => { setValue(Math.round(v)); },
    });
    return () => { controls.stop(); };
  }, [target, enabled]);
  return value;
}

interface Props {
  tier: RiskTier;
  score: number;
  size?: 'sm' | 'md' | 'lg';
  /** Animate the score counting up on mount. */
  countUp?: boolean;
}

export function RiskBadge({ tier, score, size = 'md', countUp = false }: Props) {
  const color = TIER_COLOR[tier];
  const bg = TIER_BG[tier];
  const isCritical = tier === 'critical';
  const shown = useCountUp(score, countUp);

  const fontSize = size === 'sm' ? '0.75rem' : size === 'lg' ? '0.9375rem' : '0.8125rem';
  const padding = size === 'sm' ? '0.2rem 0.6rem 0.2rem 0.5rem' : size === 'lg' ? '0.45rem 0.9rem 0.45rem 0.7rem' : '0.3rem 0.75rem 0.3rem 0.6rem';

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        background: bg,
        color,
        border: `1px solid ${color}33`,
        borderRadius: '9999px',
        fontSize,
        fontWeight: 700,
        padding,
        letterSpacing: '0.04em',
        boxShadow: `0 0 0 1px ${color}10, inset 0 1px 0 rgba(255,255,255,0.06)`,
        animation: isCritical ? 'pulse-soft 2s ease-in-out infinite' : undefined,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: size === 'lg' ? '8px' : '6px',
          height: size === 'lg' ? '8px' : '6px',
          borderRadius: '50%',
          background: color,
          flexShrink: 0,
          boxShadow: `0 0 8px ${color}, 0 0 2px ${color}`,
        }}
      />
      {tier.toUpperCase()}
      <span style={{ fontWeight: 500, opacity: 0.7, fontVariantNumeric: 'tabular-nums' }}>{shown}</span>
    </span>
  );
}
