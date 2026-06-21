import type { RiskCheck, CheckStatus } from '../../../../core/types';

const STATUS_COLOR: Record<CheckStatus, string> = {
  pass: 'var(--tier-low)',
  warn: 'var(--tier-medium)',
  fail: 'var(--tier-high)',
  unknown: 'var(--text-muted)',
};

function StatusGlyph({ status }: { status: CheckStatus }) {
  const common = {
    width: 13,
    height: 13,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.1,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  const glyph =
    status === 'pass' ? (
      <svg {...common}><path d="M4 12.5 9.5 18 20 6.5" /></svg>
    ) : status === 'fail' ? (
      <svg {...common}><path d="M6 6 18 18M18 6 6 18" /></svg>
    ) : status === 'warn' ? (
      <svg {...common}><path d="M12 4 21.5 20H2.5L12 4Z" /><path d="M12 10.5v3.5" /><path d="M12 17.2h.01" /></svg>
    ) : (
      <svg {...common}><path d="M9.2 9.4a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.1.9-1.1 1.8" /><path d="M12 17.2h.01" /></svg>
    );

  const color = STATUS_COLOR[status];
  return (
    <span
      style={{
        flexShrink: 0,
        width: '1.375rem',
        height: '1.375rem',
        borderRadius: '0.5rem',
        display: 'grid',
        placeItems: 'center',
        color,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        border: `1px solid color-mix(in srgb, ${color} 26%, transparent)`,
        marginTop: '0.0625rem',
      }}
    >
      {glyph}
    </span>
  );
}

interface Props {
  checks: RiskCheck[];
  /** Show only non-passing checks. Default false. */
  failsOnly?: boolean;
}

export function RiskChecks({ checks, failsOnly = false }: Props) {
  const visible = failsOnly ? checks.filter((c) => c.status !== 'pass') : checks;

  if (visible.length === 0) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--tier-low)', fontSize: '0.8125rem' }}>
        <StatusGlyph status="pass" />
        No issues detected
      </div>
    );
  }

  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {visible.map((check) => (
        <li key={check.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.625rem' }}>
          <StatusGlyph status={check.status} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text)', lineHeight: 1.35, fontWeight: 500 }}>
              {check.label}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.125rem', lineHeight: 1.4 }}>
              {check.detail}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
