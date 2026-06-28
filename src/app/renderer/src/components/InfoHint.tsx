import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { HELP } from '../help';

interface InfoHintProps {
  /** Look up copy from the shared HELP map. */
  id?: keyof typeof HELP;
  /** Or pass copy inline (overrides `id`). */
  title?: string;
  body?: string;
  /** Icon size in px (default 14). */
  size?: number;
  /** Anchor the popover to the right edge of the icon (for items near the screen edge). */
  align?: 'left' | 'right';
}

/**
 * A small clickable "ⓘ" that opens a popover explaining a term or button.
 * Click-outside and Esc close it. Copy comes from {@link HELP} via `id`, or inline.
 */
export function InfoHint({ id, title, body, size = 14, align = 'left' }: InfoHintProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  const entry = id ? HELP[id] : undefined;
  const t = title ?? entry?.title ?? '';
  const b = body ?? entry?.body ?? '';

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!t && !b) return null;

  const popover: CSSProperties = {
    position: 'absolute',
    top: `calc(100% + 6px)`,
    [align]: 0,
    width: 248,
    zIndex: 60,
    background: 'var(--surface-2)',
    border: '1px solid var(--border-bright)',
    borderRadius: '0.6rem',
    padding: '0.7rem 0.8rem',
    boxShadow: '0 12px 32px -8px rgba(0,0,0,0.55)',
    textAlign: 'left',
    cursor: 'default',
    // Reset inherited eyebrow/header styling (uppercase, letter-spacing, weight).
    textTransform: 'none',
    letterSpacing: 'normal',
    fontWeight: 400,
    whiteSpace: 'normal',
  };

  return (
    <span ref={ref} style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle' }}>
      <button
        type="button"
        aria-label={t ? `Help: ${t}` : 'Help'}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        style={{
          width: size,
          height: size,
          padding: 0,
          marginLeft: '0.3rem',
          display: 'inline-grid',
          placeItems: 'center',
          borderRadius: '50%',
          border: '1px solid var(--border)',
          background: open ? 'var(--accent-soft)' : 'transparent',
          color: open ? 'var(--accent)' : 'var(--text-dim)',
          cursor: 'pointer',
          fontSize: size * 0.66,
          fontWeight: 700,
          lineHeight: 1,
          fontStyle: 'italic',
          fontFamily: 'Georgia, serif',
        }}
      >
        i
      </button>
      {open && (
        <span
          role="dialog"
          aria-label={t}
          onClick={(e) => {
            e.stopPropagation();
          }}
          style={popover}
        >
          {t && (
            <span
              style={{
                display: 'block',
                fontSize: '0.74rem',
                fontWeight: 700,
                color: 'var(--text)',
                marginBottom: '0.3rem',
              }}
            >
              {t}
            </span>
          )}
          <span style={{ display: 'block', fontSize: '0.72rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>
            {b}
          </span>
        </span>
      )}
    </span>
  );
}
