/**
 * Gemini (Google AI) backend for the advisor — free-tier, key-only. Degrade-safe:
 * any failure returns null so the caller can fall back to scripted help. The key
 * is supplied per-call (read from the keychain in the shell); it is never logged.
 */

import type { HttpClient } from '../http';
import { ADVISOR_SYSTEM_PROMPT } from './system-prompt';

const HOST = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

/** One chat turn. `model` = the assistant (Gemini's role name). */
export interface AdvisorTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  /** Prior turns + the new user message (last item should be the question). */
  history: AdvisorTurn[];
  /** Optional extra system context (e.g. the user's name) appended to the prompt. */
  extraSystem?: string;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

/** Ask Gemini; returns the reply text, or null on any failure (degrade-safe). */
export async function askGemini(http: HttpClient, opts: GeminiOptions): Promise<string | null> {
  const { apiKey, model = DEFAULT_GEMINI_MODEL, history, extraSystem } = opts;
  if (!apiKey || history.length === 0 || !http.postJson) return null;

  const system = extraSystem ? `${ADVISOR_SYSTEM_PROMPT}\n\n${extraSystem}` : ADVISOR_SYSTEM_PROMPT;
  const url = `${HOST}/models/${model}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: history.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
  };

  const res = await http.postJson<GeminiResponse>(url, body, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!res.ok) return null;
  const text = res.data.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}
