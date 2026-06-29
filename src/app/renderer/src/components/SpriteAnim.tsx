import { useState, useEffect, useRef, type CSSProperties } from 'react';

/** Frame geometry + per-animation config — mirrors public/iznob/meta.json
 *  (regenerate both with scripts/build-advisor-sprites.py). */
const FRAME_W = 81;
const FRAME_H = 112;

export const IZNOB_ANIMS = {
  idle: { frames: 5, fps: 5, loop: true },
  greet: { frames: 9, fps: 12, loop: false },
  talk: { frames: 9, fps: 8, loop: true },
} as const;

export type IznobAnim = keyof typeof IZNOB_ANIMS;

/**
 * Plays one Iznob Buddy animation strip by stepping background-position. Mount
 * with a `key` equal to `anim` so switching animations restarts cleanly. Calls
 * `onEnd` once for non-looping anims (e.g. the greet pop-out).
 */
export function SpriteAnim({
  anim,
  height,
  onEnd,
  style,
}: {
  anim: IznobAnim;
  height: number;
  onEnd?: () => void;
  style?: CSSProperties;
}) {
  const { frames, fps, loop } = IZNOB_ANIMS[anim];
  const [frame, setFrame] = useState(0);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    setFrame(0);
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      if (i >= frames) {
        if (loop) {
          i = 0;
        } else {
          clearInterval(id);
          setFrame(frames - 1);
          onEndRef.current?.();
          return;
        }
      }
      setFrame(i);
    }, 1000 / fps);
    return () => {
      clearInterval(id);
    };
  }, [anim, frames, fps, loop]);

  const boxW = Math.round((height * FRAME_W) / FRAME_H);
  return (
    <div
      aria-hidden
      style={{
        width: boxW,
        height,
        backgroundImage: `url(/iznob/${anim}.png)`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${boxW * frames}px ${height}px`,
        backgroundPosition: `${-frame * boxW}px 0`,
        ...style,
      }}
    />
  );
}
