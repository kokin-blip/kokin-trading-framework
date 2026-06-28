import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { HELP } from '../help';

interface InfoHintProps {
  /** Look up copy from the shared HELP map. */
  id?: keyof typeof HELP;
  /** Or pass copy inline (overrides `id`). */
  title?: string;
  body?: string;
  /** Icon size in px (default 14). */
  size?: number;
  /** Anchor the popover to the left or right edge of the icon. */
  align?: 'left' | 'right';
}

const POPOVER_WIDTH = 248;

/**
 * A small clickable "ⓘ" that opens a popover explaining a term or button. The
 * popover is portaled to <body> with fixed positioning so it always renders on
 * the topmost layer (never trapped under a card's stacking context). Closes on
 * click-outside, Esc, scroll, or resize.
 */
export function InfoHint({ id, title, body, size = 14, align = 'left' }: InfoHintProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const entry = id ? HELP[id] : undefined;
  const t = title ?? entry?.title ?? '';
  const b = body ?? entry?.body ?? '';

  function place() {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const top = r.bottom + 6;
    const left =
      align === 'right'
        ? Math.max(8, r.right - POPOVER_WIDTH)
        : Math.min(r.left, window.innerWidth - POPOVER_WIDTH - 8);
    setPos({ top, left });
  }

  function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (!open) place();
    setOpen((o) => !o);
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    const close = () => {
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    // Position is fixed; close rather than chase the anchor on scroll/resize.
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  if (!t && !b) return null;

  const popover: CSSProperties = {
    position: 'fixed',
    top: pos.top,
    left: pos.left,
    width: POPOVER_WIDTH,
    zIndex: 1000,
    background: 'var(--surface-2)',
    border: '1px solid var(--border-bright)',
    borderRadius: '0.6rem',
    padding: '0.7rem 0.8rem',
    boxShadow: '0 12px 32px -8px rgba(0,0,0,0.55)',
    textAlign: 'left',
    cursor: 'default',
    textTransform: 'none',
    letterSpacing: 'normal',
    fontWeight: 400,
    whiteSpace: 'normal',
  };

  return (
    <span style={{ display: 'inline-flex', verticalAlign: 'middle' }}>
      <button
        ref={btnRef}
        type="button"
        aria-label={t ? `Help: ${t}` : 'Help'}
        aria-expanded={open}
        onClick={toggle}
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
      {open &&
        createPortal(
          <div
            ref={popRef}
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
            <span
              style={{ display: 'block', fontSize: '0.72rem', lineHeight: 1.45, color: 'var(--text-muted)' }}
            >
              {b}
            </span>
          </div>,
          document.body,
        )}
    </span>
  );
}
