/**
 * Gemini social/news judge — the qualitative half of the social consensus. Reuses
 * the app's existing (free-tier, opt-in) Gemini key to get a reasoned directional
 * read over one asset's PUBLIC market context. Degrade-safe: any failure → null.
 *
 * It is a MODIFIER, never a trigger: the prompt forbids inventing breaking news or
 * prices and biases toward "neutral / low confidence" when unsure. No portfolio
 * data is ever sent — only the coin symbol + public price/trend/social context.
 */

import type { HttpClient } from '../http';
import type { SocialJudgment } from './index';

const HOST = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-2.5-flash';

const JUDGE_SYSTEM = `You are a disciplined crypto social-sentiment analyst for a defensive, long-term portfolio tool.
Given ONE asset's public market context, output a concise directional read as STRICT JSON ONLY:
{"stance":"bullish"|"neutral"|"bearish","confidence":0.0-1.0,"rationale":"one short sentence"}
Rules:
- Base it on the provided context plus your general knowledge of the asset. Do NOT invent specific breaking news, dates, or prices you were not given.
- Prefer "neutral" with LOW confidence when the picture is unclear. High confidence only when the context is genuinely one-sided.
- This is a MODIFIER to a price/trend strategy, never a standalone trade trigger. Not financial advice.
- Output JSON only. No markdown, no extra text.`;

export interface SocialJudgeContext {
  priceUsd?: number | null;
  change24hPct?: number | null;
  /** e.g. "above 200-day trend" / "below 200-day trend". */
  trend?: string;
  rsi?: number | null;
  /** "calm" | "volatile". */
  regime?: string;
  fearGreed?: number | null;
  /** accumulate | hold | trim | exit. */
  longTermAction?: string;
  /** Hand the primary quant metrics (e.g. CoinGecko) to Gemini too, when available. */
  galaxyScore?: number | null;
  socialSentiment?: number | null;
}

export interface SocialJudgeInput {
  symbol: string;
  name?: string;
  context: SocialJudgeContext;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

/** Parse Gemini's JSON reply into a {@link SocialJudgment}; null on anything invalid. Pure. */
export function parseSocialJudgment(symbol: string, text: string | undefined): SocialJudgment | null {
  if (!text) return null;
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    const o = JSON.parse(cleaned) as { stance?: unknown; confidence?: unknown; rationale?: unknown };
    const stance = o.stance === 'bullish' || o.stance === 'bearish' ? o.stance : 'neutral';
    const confidence =
      typeof o.confidence === 'number' && Number.isFinite(o.confidence)
        ? Math.max(0, Math.min(1, o.confidence))
        : 0;
    const rationale = typeof o.rationale === 'string' ? o.rationale.trim().slice(0, 240) : '';
    return { symbol: symbol.toUpperCase(), stance, confidence, rationale, source: 'gemini' };
  } catch {
    return null;
  }
}

/** Ask Gemini for a structured social read; null on any failure (degrade-safe). */
export async function askGeminiSocialJudge(
  http: HttpClient,
  apiKey: string,
  input: SocialJudgeInput,
  model = DEFAULT_MODEL,
): Promise<SocialJudgment | null> {
  if (!apiKey || !http.postJson) return null;
  const payload = { symbol: input.symbol, name: input.name, ...input.context };
  const url = `${HOST}/models/${model}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: JUDGE_SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: `Asset context:\n${JSON.stringify(payload)}\n\nReturn the JSON read.` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
  };
  const res = await http.postJson<GeminiResponse>(url, body, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!res.ok) return null;
  return parseSocialJudgment(input.symbol, res.data.candidates?.[0]?.content?.parts?.[0]?.text);
}
