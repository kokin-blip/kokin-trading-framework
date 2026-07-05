import { useMemo } from 'react';
import type { BotView } from '../../../ipc-types';

export type BotMood = 'halted' | 'sleeping' | 'watching' | 'working';

/** Derive Kokibot's mood + speech line from the real bot state (shared by Bot tab + Dashboard). */
export function botMoodFor(view: BotView | null, runningLabel: string): { mood: BotMood; line: string } {
  if (!view) return { mood: 'sleeping', line: 'Booting up…' };
  if (view.state.killed) return { mood: 'halted', line: 'Kill switch is on — I touch nothing until you say so.' };
  if (!view.armed) return { mood: 'sleeping', line: 'Zzz… arm Auto · Paper up top and I’ll get to work. (Paper money only, promise.)' };
  if (view.planSource && !view.exposure)
    return { mood: 'watching', line: 'I’m awake but I have no target mix to manage — give me targets and watch me go.' };
  if (view.plan?.wouldTrade)
    return { mood: 'working', line: `Trades queued! ${view.plan.legs.length} simulated move${view.plan.legs.length === 1 ? '' : 's'} lined up for the next cycle.` };
  if (view.dryPowderUsd > 0 && view.exposure !== null && view.exposure.investedPct < 50)
    return { mood: 'watching', line: `Sitting on $${Math.round(view.dryPowderUsd)} of dry powder — I redeploy when the tested re-entry conditions fire, not on dip guesses. Running ${runningLabel}.` };
  return { mood: 'watching', line: `All quiet — the book is on target, so the smart move is no move. Running ${runningLabel}.` };
}

/**
 * Kokibot — the Bot tab's characterized face. Pure SVG + CSS keyframes, no
 * assets. Its mood mirrors the real automation state: sleeping when tracking
 * only, watching when armed and on target, working when trades are queued,
 * and powered down when the kill switch is on. Personality, zero authority.
 */
export function BotBuddy({ mood, line }: { mood: BotMood; line: string }) {
  const { eyeColor, antenna, bodyOpacity } = useMemo(() => {
    switch (mood) {
      case 'halted':
        return { eyeColor: 'var(--tier-high)', antenna: 'var(--tier-high)', bodyOpacity: 0.55 };
      case 'sleeping':
        return { eyeColor: 'var(--text-dim)', antenna: 'var(--text-dim)', bodyOpacity: 0.8 };
      case 'working':
        return { eyeColor: 'var(--tier-low)', antenna: 'var(--tier-low)', bodyOpacity: 1 };
      default:
        return { eyeColor: 'var(--accent)', antenna: 'var(--accent)', bodyOpacity: 1 };
    }
  }, [mood]);

  const animate = mood === 'watching' || mood === 'working';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
      <style>{`
        @keyframes kb-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes kb-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.12); } }
        @keyframes kb-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.25; } }
        @keyframes kb-zzz { 0% { opacity: 0; transform: translate(0,0); } 40% { opacity: 0.9; } 100% { opacity: 0; transform: translate(7px,-11px); } }
        @keyframes kb-scan { 0%,100% { transform: translateX(-1.6px); } 50% { transform: translateX(1.6px); } }
      `}</style>
      <div style={{ position: 'relative', width: 64, height: 64, flexShrink: 0 }}>
        <svg
          viewBox="0 0 64 64"
          width={64}
          height={64}
          style={{ animation: animate ? `kb-bob ${mood === 'working' ? 1.1 : 2.6}s ease-in-out infinite` : undefined, opacity: bodyOpacity }}
        >
          {/* antenna */}
          <line x1="32" y1="12" x2="32" y2="20" stroke="var(--text-dim)" strokeWidth="2" />
          <circle cx="32" cy="9.5" r="3" fill={antenna} style={{ animation: animate ? 'kb-pulse 1.6s ease-in-out infinite' : undefined }} />
          {/* head */}
          <rect x="14" y="20" width="36" height="28" rx="7" fill="var(--surface-2)" stroke="var(--border-bright)" strokeWidth="1.6" />
          {/* ears */}
          <rect x="9" y="30" width="5" height="9" rx="2" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="1.2" />
          <rect x="50" y="30" width="5" height="9" rx="2" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="1.2" />
          {/* eyes */}
          {mood === 'halted' ? (
            <g stroke={eyeColor} strokeWidth="2" strokeLinecap="round">
              <path d="M22 30 l6 6 M28 30 l-6 6" />
              <path d="M36 30 l6 6 M42 30 l-6 6" />
            </g>
          ) : mood === 'sleeping' ? (
            <g stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round">
              <path d="M21 34 h8" />
              <path d="M35 34 h8" />
            </g>
          ) : (
            <g style={{ animation: 'kb-blink 4.2s infinite', transformOrigin: '32px 33px' }}>
              <g style={{ animation: mood === 'working' ? 'kb-scan 0.9s ease-in-out infinite' : undefined }}>
                <circle cx="25" cy="33" r="3.4" fill={eyeColor} />
                <circle cx="39" cy="33" r="3.4" fill={eyeColor} />
              </g>
            </g>
          )}
          {/* mouth */}
          {mood === 'working' ? (
            <path d="M25 42 q7 5 14 0" stroke="var(--text-muted)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          ) : mood === 'halted' ? (
            <path d="M25 44 q7 -4 14 0" stroke="var(--text-muted)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          ) : (
            <path d="M26 43 h12" stroke="var(--text-muted)" strokeWidth="1.8" strokeLinecap="round" />
          )}
          {/* body hint */}
          <rect x="22" y="50" width="20" height="8" rx="3" fill="var(--surface-2)" stroke="var(--border)" strokeWidth="1.2" />
        </svg>
        {mood === 'sleeping' && (
          <>
            <span style={{ position: 'absolute', top: 4, right: 2, fontSize: 11, color: 'var(--text-dim)', animation: 'kb-zzz 2.8s ease-out infinite' }}>z</span>
            <span style={{ position: 'absolute', top: 12, right: -4, fontSize: 8, color: 'var(--text-dim)', animation: 'kb-zzz 2.8s 1.2s ease-out infinite' }}>z</span>
          </>
        )}
      </div>
      <div
        style={{
          position: 'relative',
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          borderRadius: '0.6rem',
          padding: '0.45rem 0.65rem',
          fontSize: '0.7rem',
          color: 'var(--text-muted)',
          lineHeight: 1.45,
          maxWidth: 340,
        }}
      >
        <span
          style={{
            position: 'absolute',
            left: -5,
            top: '50%',
            width: 8,
            height: 8,
            background: 'var(--surface-2)',
            borderLeft: '1px solid var(--border)',
            borderBottom: '1px solid var(--border)',
            transform: 'translateY(-50%) rotate(45deg)',
          }}
        />
        {line}
      </div>
    </div>
  );
}
