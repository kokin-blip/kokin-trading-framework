import { useEffect, useRef, useState } from 'react';
export { AI_VOICES } from '../../../core/advisor';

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
const K_ENGINE = 'iznob_voice_engine'; // 'ai' (Gemini) | 'system' (Web Speech)
const K_AIVOICE = 'iznob_ai_voice';

export type VoiceEngine = 'ai' | 'system';
export function getEngine(): VoiceEngine {
  return localStorage.getItem(K_ENGINE) === 'system' ? 'system' : 'ai';
}
export function setEngine(e: VoiceEngine): void {
  localStorage.setItem(K_ENGINE, e);
}
export function getAiVoice(): string {
  return localStorage.getItem(K_AIVOICE) || 'Enceladus';
}
export function setAiVoice(v: string): void {
  localStorage.setItem(K_AIVOICE, v);
}

/** How Iznob presents himself: roaming the window, or a tidy chat bubble/modal. */
export type GuideStyle = 'walk' | 'bubble';
const K_GUIDE = 'iznob_guide_style';
export function getGuideStyle(): GuideStyle {
  return localStorage.getItem(K_GUIDE) === 'bubble' ? 'bubble' : 'walk';
}
export function setGuideStyle(s: GuideStyle): void {
  localStorage.setItem(K_GUIDE, s);
}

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

// ── AI-voice playback (Gemini PCM via Web Audio) ─────────────────────────────

interface TtsAudio {
  dataBase64: string;
  sampleRate: number;
}

/**
 * Synthesized-audio cache, keyed by `voice::text`. Gemini TTS is a network
 * round-trip (the perceptible delay before Iznob talks); caching makes repeated
 * lines instant and lets us pre-warm the scripted ones. Module-level so it
 * survives component remounts; small + bounded (a handful of short phrases).
 */
const ttsCache = new Map<string, TtsAudio>();
/** In-flight synths, so a prewarm and an on-demand speak of the same line share
 *  one request instead of double-hitting (and rate-limiting) the API. */
const ttsInflight = new Map<string, Promise<TtsAudio | null>>();
const ttsKey = (voice: string, text: string): string => `${voice}::${text}`;

/** Fetch (or reuse cached / in-flight) Gemini audio for a line. null → fall back. */
async function fetchTts(text: string, voice: string): Promise<TtsAudio | null> {
  const key = ttsKey(voice, text);
  const hit = ttsCache.get(key);
  if (hit) return hit;
  const pending = ttsInflight.get(key);
  if (pending) return pending;
  const p = window.kokintrader
    .synthesizeSpeech({ text, voice })
    .then((audio) => {
      if (audio) ttsCache.set(key, audio);
      return audio;
    })
    .finally(() => ttsInflight.delete(key));
  ttsInflight.set(key, p);
  return p;
}

/**
 * Warm the cache for the tour lines so they play with no delay. Starts a beat
 * late (so an immediately-started tour grabs the voice first) and stays gentle
 * on the free TTS quota; errors are swallowed (the line just stays uncached).
 * No-op unless the AI engine is on and the user isn't muted.
 */
export async function prefetchSpeech(texts: string[]): Promise<void> {
  if (getEngine() !== 'ai' || isMuted()) return;
  await new Promise((r) => setTimeout(r, 300)); // start warming the intro line right away
  const voice = getAiVoice();
  for (const t of texts) {
    if (getEngine() !== 'ai' || isMuted()) return; // bail if prefs changed mid-warm
    if (!t.trim() || ttsCache.has(ttsKey(voice, t))) continue;
    try {
      await fetchTts(t, voice);
    } catch {
      /* leave uncached; live synth will retry on demand */
    }
    await new Promise((r) => setTimeout(r, 700));
  }
}

let _ctx: AudioContext | null = null;
function audioCtx(): AudioContext {
  _ctx ??= new AudioContext();
  return _ctx;
}

/**
 * Play base64 little-endian 16-bit PCM. `onAmp` is called each frame with the
 * RMS amplitude (0–1) for amplitude-driven lip-sync. Returns a stop() fn.
 */
function playPcmBase64(
  b64: string,
  sampleRate: number,
  onAmp: (level: number) => void,
  onEnd: () => void,
): () => void {
  const ctx = audioCtx();
  const bin = atob(b64);
  const n = Math.floor(bin.length / 2);
  const buf = ctx.createBuffer(1, n, sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const lo = bin.charCodeAt(i * 2);
    const hi = bin.charCodeAt(i * 2 + 1);
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000; // signed
    ch[i] = val / 32768;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const an = ctx.createAnalyser();
  an.fftSize = 256;
  src.connect(an);
  an.connect(ctx.destination);
  const data = new Uint8Array(an.fftSize);
  let raf = 0;
  let stopped = false;
  const tick = () => {
    an.getByteTimeDomainData(data);
    let s = 0;
    for (const v of data) {
      const x = (v - 128) / 128;
      s += x * x;
    }
    onAmp(Math.sqrt(s / data.length));
    raf = requestAnimationFrame(tick);
  };
  src.onended = () => {
    if (stopped) return;
    cancelAnimationFrame(raf);
    onEnd();
  };
  void ctx.resume();
  src.start();
  tick();
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  };
}

/** React hook: speak/cancel + `speaking` + `flap` (mouth). Uses the AI voice
 *  (Gemini, amplitude-synced) when the engine is 'ai' and it succeeds; otherwise
 *  the system Web Speech voice (word-boundary flap). */
export function useSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [flap, setFlap] = useState(0);
  const stopRef = useRef<() => void>(() => {});
  const genRef = useRef(0);

  function cancel() {
    genRef.current += 1;
    stopRef.current();
    stopRef.current = () => {};
    if (speechSupported()) window.speechSynthesis.cancel();
    setSpeaking(false);
    setFlap(0);
  }

  function speakSystem(text: string) {
    if (!speechSupported()) return;
    window.speechSynthesis.cancel();
    const u = buildUtterance(text);
    u.onstart = () => setSpeaking(true);
    u.onboundary = () => setFlap((f) => (f === 0 ? 1 : 0));
    const done = () => {
      setSpeaking(false);
      setFlap(0);
    };
    u.onend = done;
    u.onerror = done;
    stopRef.current = () => window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  function speak(text: string) {
    if (isMuted() || !text.trim()) return;
    cancel();
    const gen = genRef.current;
    if (getEngine() === 'ai') {
      void fetchTts(text, getAiVoice())
        .then((audio) => {
          if (gen !== genRef.current) return; // superseded/cancelled
          if (!audio) return speakSystem(text); // fall back
          setSpeaking(true);
          stopRef.current = playPcmBase64(
            audio.dataBase64,
            audio.sampleRate,
            (lvl) => setFlap(lvl > 0.06 ? 1 : 0),
            () => {
              setSpeaking(false);
              setFlap(0);
            },
          );
        })
        .catch(() => {
          if (gen === genRef.current) speakSystem(text);
        });
      return;
    }
    speakSystem(text);
  }

  useEffect(() => {
    return () => {
      cancel();
    };
  }, []);

  return { speak, cancel, speaking, flap };
}
