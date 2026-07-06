/** Shared loading affordances so slow async views never read as "broken". */

/** A spinning ring. Size in px. */
export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden />;
}

/**
 * Spinner + message for a panel that's fetching. `hint` is a second, dimmer line
 * for the "why it's slow" context (e.g. rate-limited free data).
 */
export function LoadingState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', padding: '0.5rem 0', color: 'var(--text-muted)' }}
    >
      <Spinner size={18} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
        <span style={{ fontSize: '0.85rem', fontWeight: 500 }}>{message}</span>
        {hint !== undefined && <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{hint}</span>}
      </div>
    </div>
  );
}

/** A shimmering placeholder block. */
export function Skeleton({ height = 16, width = '100%', radius = 8 }: { height?: number | string; width?: number | string; radius?: number }) {
  return <div className="skeleton" style={{ height, width, borderRadius: radius }} />;
}

/** A card-shaped skeleton matching the rough layout of a content card. */
export function SkeletonCard() {
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <Skeleton width={70} height={14} />
        <Skeleton width={56} height={18} radius={6} />
      </div>
      <Skeleton width={120} height={22} />
      <Skeleton width="90%" height={12} />
      <Skeleton width="60%" height={12} />
    </div>
  );
}
