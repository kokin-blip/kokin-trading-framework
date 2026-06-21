import type { RiskCheck, CheckStatus } from '../../../../core/types';

const STATUS_ICON: Record<CheckStatus, string> = {
  pass: '✓', warn: '!', fail: '✗', unknown: '?',
};

const STATUS_COLOR: Record<CheckStatus, string> = {
  pass:    '#22c55e',
  warn:    '#f59e0b',
  fail:    '#ef4444',
  unknown: 'var(--text-dim)',
};

interface Props {
  checks: RiskCheck[];
  /** Show only non-passing checks. Default false. */
  failsOnly?: boolean;
}

export function RiskChecks({ checks, failsOnly = false }: Props) {
  const visible = failsOnly ? checks.filter((c) => c.status !== 'pass') : checks;

  if (visible.length === 0) {
    return (
      <p style={{ color: 'var(--tier-low)', fontSize: '0.8125rem', margin: 0 }}>
        ✓ No issues detected
      </p>
    );
  }

  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      {visible.map((check) => (
        <li key={check.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem' }}>
          <span style={{
            color: STATUS_COLOR[check.status],
            fontWeight: 700,
            fontSize: '0.8125rem',
            flexShrink: 0,
            width: '1rem',
            textAlign: 'center',
          }}>
            {STATUS_ICON[check.status]}
          </span>
          <div>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text)', lineHeight: 1.3 }}>
              {check.label}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.125rem' }}>
              {check.detail}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
