import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { iznobSpriteUrl } from '../sprite-url';

/** Per-animation geometry + config — mirrors public/iznob/meta.json
 *  (regenerate both with scripts/build-advisor-sprites.py). */
export const IZNOB_ANIMS = {
  idle: { frames: 5, fps: 5, loop: true, fw: 81, fh: 112 },
  greet: { frames: 9, fps: 12, loop: false, fw: 80, fh: 112 },
  talk: { frames: 9, fps: 8, loop: true, fw: 78, fh: 112 },
  point: { frames: 3, fps: 8, loop: false, fw: 124, fh: 111 },
  wave: { frames: 5, fps: 10, loop: false, fw: 154, fh: 112 },
  mouthflap: { frames: 2, fps: 6, loop: true, fw: 78, fh: 112 },
  flourish: { frames: 6, fps: 10, loop: false, fw: 123, fh: 125 },
  ponder: { frames: 6, fps: 6, loop: true, fw: 77, fh: 111 },
} as const;

export type IznobAnim = keyof typeof IZNOB_ANIMS;

/**
 * Plays one Iznob Buddy animation strip by stepping background-position. Mount
 * with a `key` equal to `anim` so switching animations restarts cleanly. Calls
 * `onEnd` once for non-looping anims (e.g. the greet pop-out). Pass `frame` to
 * drive the frame externally (e.g. mouth-flap synced to speech) — that disables
 * the internal timer.
 */
export function SpriteAnim({
  anim,
  height,
  onEnd,
  frame,
  style,
}: {
  anim: IznobAnim;
  height: number;
  onEnd?: (() => void) | undefined;
  frame?: number;
  style?: CSSProperties;
}) {
  const { frames, fps, loop, fw, fh } = IZNOB_ANIMS[anim];
  const external = frame !== undefined;
  const [auto, setAuto] = useState(0);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    if (external) return; // frame controlled by the caller
    setAuto(0);
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      if (i >= frames) {
        if (loop) {
          i = 0;
        } else {
          clearInterval(id);
          setAuto(frames - 1);
          onEndRef.current?.();
          return;
        }
      }
      setAuto(i);
    }, 1000 / fps);
    return () => {
      clearInterval(id);
    };
  }, [anim, frames, fps, loop, external]);

  const idx = external ? Math.max(0, Math.min(frames - 1, frame)) : auto;
  const boxW = Math.round((height * fw) / fh);
  return (
    <div
      aria-hidden
      style={{
        width: boxW,
        height,
        backgroundImage: `url(${iznobSpriteUrl(anim, document.baseURI)})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${boxW * frames}px ${height}px`,
        backgroundPosition: `${-idx * boxW}px 0`,
        ...style,
      }}
    />
  );
}
