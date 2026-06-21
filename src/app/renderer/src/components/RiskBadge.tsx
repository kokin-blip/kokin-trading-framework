import type { RiskTier } from '../../../../core/types';

const TIER_COLOR: Record<RiskTier, string> = {
  low:      '#22c55e',
  medium:   '#f59e0b',
  high:     '#ef4444',
  critical: '#dc2626',
};

const TIER_BG: Record<RiskTier, string> = {
  low:      'rgba(34,197,94,0.12)',
  medium:   'rgba(245,158,11,0.12)',
  high:     'rgba(239,68,68,0.12)',
  critical: 'rgba(220,38,38,0.15)',
};

interface Props {
  tier: RiskTier;
  score: number;
  size?: 'sm' | 'md' | 'lg';
}

export function RiskBadge({ tier, score, size = 'md' }: Props) {
  const color = TIER_COLOR[tier];
  const bg = TIER_BG[tier];
  const isCritical = tier === 'critical';

  const fontSize = size === 'sm' ? '0.75rem' : size === 'lg' ? '1rem' : '0.8125rem';
  const padding  = size === 'sm' ? '0.2rem 0.6rem' : size === 'lg' ? '0.5rem 1rem' : '0.3rem 0.75rem';

  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.375rem',
      background: bg,
      color,
      border: `1px solid ${color}30`,
      borderRadius: '9999px',
      fontSize,
      fontWeight: 700,
      padding,
      letterSpacing: '0.02em',
      animation: isCritical ? 'pulse-red 2s ease-in-out infinite' : undefined,
      whiteSpace: 'nowrap',
    }}>
      <span style={{
        width: '6px',
        height: '6px',
        borderRadius: '50%',
        background: color,
        flexShrink: 0,
        boxShadow: `0 0 6px ${color}`,
      }} />
      {tier.toUpperCase()}
      <span style={{ fontWeight: 400, opacity: 0.75 }}>{score}</span>
    </span>
  );
}
