import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { SpriteAnim, type IznobAnim, IZNOB_ANIMS } from './SpriteAnim';
import type { Tab } from '../App';

/**
 * Iznob the on-screen buddy (walk style). He does NOT roam unsolicited — that
 * got annoying. Instead:
 *
 *  • Idle: he waits in the corner cycling fun animations until you click him.
 *  • Guide: when you ask something (or run the tour), he teleports to the nav
 *    item in question, points at it, and explains from a speech bubble — then
 *    returns to his corner.
 *
 * Movement is an instant teleport (gliding felt slow). The BonziBuddy rip has no
 * walk cycle anyway; the "poses" are the wave / point / talk / flourish / ponder
 * strips.
 */

const SPRITE_H = 66;
const SPRITE_W = Math.round((SPRITE_H * IZNOB_ANIMS.idle.fw) / IZNOB_ANIMS.idle.fh);
const EDGE = 16;
const TOP_INSET = 84; // floor for the bottom-most resting band
const TOUR_TOP = 54; // tuck him just under the top nav when pointing at it
const CORNER_INSET = 24; // resting spot from the bottom-right
const PARK_POSES: IznobAnim[] = ['wave', 'flourish', 'ponder', 'point', 'talk'];

/** A tour step, or a one-off "explain this" spotlight. Both teleport + point. */
export type Guide =
  | {
      kind: 'tour';
      step: number;
      total: number;
      text: string;
      tab: Tab;
      pose: IznobAnim;
      onBack: () => void;
      onSkip: () => void;
      onNext: () => void;
    }
  | { kind: 'spotlight'; text: string; tab: Tab; onDismiss: () => void };

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
const maxX = () => Math.max(EDGE, window.innerWidth - SPRITE_W - EDGE);
const maxY = () => Math.max(TOP_INSET, window.innerHeight - SPRITE_H - EDGE);
const corner = () => ({ left: maxX() + EDGE - CORNER_INSET, top: window.innerHeight - SPRITE_H - CORNER_INSET });

export function WalkAround({ onOpen, guide }: { onOpen: () => void; guide: Guide | null }) {
  const [coord, setCoord] = useState(corner);
  const [pose, setPose] = useState<IznobAnim>('idle');
  const guiding = !!guide;
  const poseTimer = useRef<number | undefined>(undefined);
  const revert = useRef<number | undefined>(undefined);
  const lastPark = useRef<IznobAnim>('idle');

  const guideKey = guide ? (guide.kind === 'tour' ? `t${guide.step}` : `s${guide.tab}:${guide.text}`) : '';

  function backToIdle() {
    setPose('idle');
  }

  // Idle: park in the corner and cycle fun animations (no movement, no speech).
  useEffect(() => {
    if (guiding) {
      window.clearTimeout(poseTimer.current);
      return;
    }
    setCoord(corner());
    setPose('idle');
    const tick = () => {
      let p = lastPark.current;
      while (p === lastPark.current) p = PARK_POSES[Math.floor(Math.random() * PARK_POSES.length)]!; // never twice in a row
      lastPark.current = p;
      setPose(p);
      // hold the pose a beat (one-shots rest on their final frame, loops loop),
      // then settle to idle before the next, varied pose.
      window.clearTimeout(revert.current);
      revert.current = window.setTimeout(backToIdle, 2400);
      poseTimer.current = window.setTimeout(tick, 4200 + Math.random() * 4000);
    };
    poseTimer.current = window.setTimeout(tick, 2500 + Math.random() * 2500);
    return () => {
      window.clearTimeout(poseTimer.current);
      window.clearTimeout(revert.current);
    };
  }, [guiding]);

  // Guide: after the tab swap settles, teleport to the nav item and point.
  useEffect(() => {
    if (!guide) return;
    const to = window.setTimeout(() => {
      const el = document.querySelector(`[data-tour-tab="${guide.tab}"]`);
      const r = el?.getBoundingClientRect();
      if (r && r.width) {
        setCoord({
          left: clamp(r.left + r.width / 2 - SPRITE_W / 2, EDGE, maxX()),
          top: clamp(r.bottom + 14, TOUR_TOP, maxY()),
        });
      } else {
        setCoord({ left: clamp(window.innerWidth / 2 - SPRITE_W / 2, EDGE, maxX()), top: TOUR_TOP });
      }
      setPose(guide.kind === 'tour' ? guide.pose : 'point');
    }, 320);
    return () => window.clearTimeout(to);
  }, [guideKey]);

  // Keep him on-screen across resizes (recompute the corner when idle).
  useEffect(() => {
    const onResize = () => {
      if (!guiding) setCoord(corner());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [guiding]);

  const facing = coord.left + SPRITE_W / 2 > window.innerWidth / 2 ? -1 : 1; // point inward
  const bubbleAbove = coord.top > 150;
  const showPose = pose !== 'idle';
  const navBtn: CSSProperties = { background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '0.74rem', fontFamily: 'inherit', padding: '0.15rem 0.2rem' };

  // Keep the bubble within the viewport (it would otherwise overflow off the
  // right edge when he points at the far-right Settings gear in a narrow window).
  const BUBBLE_W = 244;
  const bubbleLeftVp = clamp(coord.left + SPRITE_W / 2 - BUBBLE_W / 2, EDGE, Math.max(EDGE, window.innerWidth - BUBBLE_W - EDGE));
  const bubbleLeft = bubbleLeftVp - coord.left; // relative to the container

  let bubble: React.ReactNode = null;
  if (guide?.kind === 'tour') {
    bubble = (
      <div className="glass-card fade-up" style={bubbleStyle(bubbleAbove, bubbleLeft, BUBBLE_W)}>
        <div style={{ fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>{guide.text}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.6rem' }}>
          <button onClick={guide.onBack} disabled={guide.step === 0} style={{ ...navBtn, opacity: guide.step === 0 ? 0.4 : 1 }}>← Back</button>
          <button onClick={guide.onSkip} style={{ ...navBtn, flex: 1, textAlign: 'left' }}>Skip tour</button>
          <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)' }}>{guide.step + 1}/{guide.total}</span>
          <button className="btn-primary" onClick={guide.onNext} style={{ fontSize: '0.74rem', padding: '0.3rem 0.6rem' }}>
            {guide.step + 1 >= guide.total ? 'Done' : 'Next →'}
          </button>
        </div>
      </div>
    );
  } else if (guide?.kind === 'spotlight') {
    bubble = (
      <div className="glass-card fade-up" style={bubbleStyle(bubbleAbove, bubbleLeft, BUBBLE_W)}>
        <div style={{ fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>{guide.text}</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.55rem' }}>
          <button className="btn-primary" onClick={guide.onDismiss} style={{ fontSize: '0.74rem', padding: '0.3rem 0.7rem' }}>Got it</button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        left: coord.left,
        top: coord.top,
        zIndex: 200,
        pointerEvents: 'none', // only the sprite + bubble capture clicks
        filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.45))',
      }}
    >
      {bubble}
      <button
        aria-label={guiding ? 'Iznob' : 'Ask Iznob'}
        title={guiding ? '' : 'Ask Iznob'}
        onClick={guiding ? undefined : onOpen}
        style={{ pointerEvents: 'auto', padding: 0, border: 'none', background: 'transparent', cursor: guiding ? 'default' : 'pointer', display: 'block' }}
      >
        <div style={{ transform: `scaleX(${facing})`, transformOrigin: 'center bottom' }}>
          <div style={{ width: SPRITE_W, height: SPRITE_H, display: 'flex', justifyContent: 'center', alignItems: 'flex-end' }}>
            {showPose ? (
              // No onEnd revert: one-shot poses hold their final frame (so he
              // keeps pointing while guiding); park mode settles via its timer.
              <SpriteAnim key={pose} anim={pose} height={SPRITE_H} style={{ flex: 'none' }} />
            ) : (
              <SpriteAnim anim="idle" height={SPRITE_H} style={{ flex: 'none' }} />
            )}
          </div>
        </div>
      </button>
    </div>
  );
}

/** Speech-bubble box, anchored above or below Iznob's head at a clamped left. */
function bubbleStyle(above: boolean, leftPx: number, width: number): CSSProperties {
  return {
    position: 'absolute',
    [above ? 'bottom' : 'top']: SPRITE_H + 10,
    left: leftPx,
    width,
    padding: '0.6rem 0.7rem',
    pointerEvents: 'auto',
  };
}
