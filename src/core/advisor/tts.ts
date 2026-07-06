/**
 * Gemini text-to-speech — neural "AI voice" for Iznob, via the same free key.
 * Returns base64 PCM (L16, mono) + its sample rate, or null on any failure
 * (degrade-safe → the caller falls back to the system Web Speech voice). The
 * preview TTS model occasionally replies with text instead of audio; that just
 * yields null here.
 */

import type { HttpClient } from '../http';

const HOST = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
export const DEFAULT_AI_VOICE = 'Enceladus';
/** A handful of distinct prebuilt Gemini voices to offer. */
export const AI_VOICES = ['Puck', 'Kore', 'Zephyr', 'Enceladus'] as const;

export interface TtsAudio {
  /** base64-encoded little-endian 16-bit PCM, mono. */
  dataBase64: string;
  sampleRate: number;
}

interface TtsResponse {
  candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[];
}

export interface TtsOptions {
  apiKey: string;
  voice: string;
  text: string;
  model?: string;
}

export async function synthesizeSpeech(http: HttpClient, opts: TtsOptions): Promise<TtsAudio | null> {
  const { apiKey, voice, text, model = DEFAULT_TTS_MODEL } = opts;
  if (!apiKey || !text.trim() || !http.postJson) return null;

  const url = `${HOST}/models/${model}:generateContent`;
  const body = {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  };

  const res = await http.postJson<TtsResponse>(url, body, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!res.ok) return null;
  const inline = res.data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline || typeof inline.data !== 'string') return null;
  const rate = /rate=(\d+)/.exec(inline.mimeType ?? '')?.[1];
  return { dataBase64: inline.data, sampleRate: rate ? Number(rate) : 24000 };
}
