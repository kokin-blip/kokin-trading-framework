import { useEffect, useState } from 'react';

/**
 * Iznob Buddy's voice — a thin layer over the Web Speech API (free, offline,
 * keyless). Prefs (voice name / rate / pitch / muted) live in localStorage.
 * `useSpeech` also exposes a `flap` that toggles on each spoken word so the
 * mouth animation can move in rhythm (approximate lip-sync; the sprites have no
 * true visemes).
 */

const K_NAME = 'iznob_voice_name';
const K_RATE = 'iznob_voice_rate';
const K_PITCH = 'iznob_voice_pitch';
const K_MUTED = 'iznob_voice_muted';

export const DEFAULT_RATE = 1.05;
export const DEFAULT_PITCH = 1.4;

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}
export function isMuted(): boolean {
  return localStorage.getItem(K_MUTED) === '1';
}
export function setMuted(on: boolean): void {
  localStorage.setItem(K_MUTED, on ? '1' : '0');
  if (on && speechSupported()) window.speechSynthesis.cancel();
}

const clamp = (n: number, lo: number, hi: number, dflt: number): number =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;

export interface VoicePrefs {
  name: string;
  rate: number;
  pitch: number;
}
export function getVoicePrefs(): VoicePrefs {
  return {
    name: localStorage.getItem(K_NAME) ?? '',
    rate: clamp(Number(localStorage.getItem(K_RATE)), 0.5, 1.6, DEFAULT_RATE),
    pitch: clamp(Number(localStorage.getItem(K_PITCH)), 0, 2, DEFAULT_PITCH),
  };
}
export function setVoicePrefs(p: Partial<VoicePrefs>): void {
  if (p.name !== undefined) localStorage.setItem(K_NAME, p.name);
  if (p.rate !== undefined) localStorage.setItem(K_RATE, String(p.rate));
  if (p.pitch !== undefined) localStorage.setItem(K_PITCH, String(p.pitch));
}

/** Resolve the voice list (which can populate asynchronously). English first. */
export function listVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (!speechSupported()) return resolve([]);
    const get = () =>
      window.speechSynthesis
        .getVoices()
        .filter((v) => v.lang.toLowerCase().startsWith('en'))
        .sort((a, b) => a.name.localeCompare(b.name));
    const now = get();
    if (now.length) return resolve(now);
    const handler = () => {
      window.speechSynthesis.removeEventListener('voiceschanged', handler);
      resolve(get());
    };
    window.speechSynthesis.addEventListener('voiceschanged', handler);
    setTimeout(() => resolve(get()), 1200); // fallback if the event never fires
  });
}

/** Iznob's preferred default voice (Daniel — a warm en-GB macOS voice). */
export const DEFAULT_VOICE_MATCH = /daniel/i;

/** Store Daniel as the voice on first run when nothing is set yet. */
export function ensureDefaultVoice(voices: SpeechSynthesisVoice[]): void {
  if (localStorage.getItem(K_NAME)) return;
  const d = voices.find((v) => DEFAULT_VOICE_MATCH.test(v.name));
  if (d) localStorage.setItem(K_NAME, d.name);
}

function buildUtterance(text: string): SpeechSynthesisUtterance {
  const { name, rate, pitch } = getVoicePrefs();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  u.pitch = pitch;
  const voices = window.speechSynthesis.getVoices();
  // Chosen voice, else Daniel, else the browser default.
  const v = (name && voices.find((x) => x.name === name)) || voices.find((x) => DEFAULT_VOICE_MATCH.test(x.name));
  if (v) u.voice = v;
  return u;
}

/** Fire-and-forget speak honoring prefs. `force` bypasses mute (Settings test). */
export function speakOnce(text: string, force = false): void {
  if ((!force && isMuted()) || !speechSupported() || !text.trim()) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(buildUtterance(text));
}

/** React hook: speak/cancel + `speaking` state + `flap` (toggles per word). */
export function useSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [flap, setFlap] = useState(0);

  function cancel() {
    if (speechSupported()) window.speechSynthesis.cancel();
    setSpeaking(false);
    setFlap(0);
  }
  function speak(text: string) {
    if (isMuted() || !speechSupported() || !text.trim()) return;
    window.speechSynthesis.cancel();
    const u = buildUtterance(text);
    u.onstart = () => {
      setSpeaking(true);
    };
    u.onboundary = () => {
      setFlap((f) => (f === 0 ? 1 : 0));
    };
    const done = () => {
      setSpeaking(false);
      setFlap(0);
    };
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.speak(u);
  }

  useEffect(() => {
    return () => {
      if (speechSupported()) window.speechSynthesis.cancel();
    };
  }, []);

  return { speak, cancel, speaking, flap };
}
