import { describe, expect, it } from 'vitest';
import { askGemini, ADVISOR_SYSTEM_PROMPT, matchHelp } from '../src/core/advisor';
import type { HttpClient, HttpResult } from '../src/core/http';

function http(result: HttpResult<unknown>, capture?: (url: string, body: unknown, init?: RequestInit) => void): HttpClient {
  return {
    getJson<T>(): Promise<HttpResult<T>> {
      return Promise.resolve({ ok: false, status: 0, reason: 'network', retried: 0 });
    },
    postJson<T>(url: string, body: unknown, init?: RequestInit): Promise<HttpResult<T>> {
      capture?.(url, body, init);
      return Promise.resolve(result as HttpResult<T>);
    },
  };
}

describe('askGemini', () => {
  it('sends the system prompt + history and returns the reply text', async () => {
    let sentUrl = '';
    let sentBody: unknown;
    let sentInit: RequestInit | undefined;
    const client = http(
      { ok: true, status: 200, data: { candidates: [{ content: { parts: [{ text: 'Hello!' }] } }] } },
      (u, b, init) => {
        sentUrl = u;
        sentBody = b;
        sentInit = init;
      },
    );
    const out = await askGemini(client, {
      apiKey: 'k',
      model: 'gemini-2.5-flash',
      history: [{ role: 'user', text: 'hi' }],
    });
    expect(out).toBe('Hello!');
    expect(sentUrl).toContain('gemini-2.5-flash:generateContent');
    expect(sentUrl).not.toContain('key=');
    expect((sentInit?.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    const body = sentBody as { systemInstruction: { parts: { text: string }[] }; contents: unknown[] };
    expect(body.systemInstruction.parts[0]!.text).toBe(ADVISOR_SYSTEM_PROMPT);
    expect(body.contents).toHaveLength(1);
  });

  it('appends per-question response style guidance when provided', async () => {
    let sentBody: unknown;
    const client = http(
      { ok: true, status: 200, data: { candidates: [{ content: { parts: [{ text: 'Got it.' }] } }] } },
      (_u, b) => {
        sentBody = b;
      },
    );
    await askGemini(client, {
      apiKey: 'k',
      history: [{ role: 'user', text: 'explain drift' }],
      extraSystem: 'Response depth: default to simple mode.',
    });
    const body = sentBody as { systemInstruction: { parts: { text: string }[] } };
    expect(body.systemInstruction.parts[0]!.text).toContain(ADVISOR_SYSTEM_PROMPT);
    expect(body.systemInstruction.parts[0]!.text).toContain('default to simple mode');
  });

  it('returns null with no key or on a failed request', async () => {
    expect(await askGemini(http({ ok: true, status: 200, data: {} }), { apiKey: '', history: [{ role: 'user', text: 'hi' }] })).toBeNull();
    expect(
      await askGemini(http({ ok: false, status: 429, reason: 'http', retried: 0 }), {
        apiKey: 'k',
        history: [{ role: 'user', text: 'hi' }],
      }),
    ).toBeNull();
  });
});

describe('matchHelp', () => {
  const entries = [
    { id: 'drift', title: 'Drift', body: 'How far a holding is from its target.' },
    { id: 'costBasis', title: 'Cost basis', body: 'What you paid for what you hold.' },
  ];
  it('matches a term question to its help entry', () => {
    expect(matchHelp('what is drift?', entries)).toContain('How far a holding');
    expect(matchHelp('explain cost basis', entries)).toContain('What you paid');
  });
  it('returns null for an irrelevant question', () => {
    expect(matchHelp('zzzz qqqq', entries)).toBeNull();
    expect(matchHelp('', entries)).toBeNull();
  });
});

describe('system prompt', () => {
  it('grounds the advisor and keeps the not-a-licensed-advisor disclaimer', () => {
    expect(ADVISOR_SYSTEM_PROMPT.length).toBeGreaterThan(100);
    expect(ADVISOR_SYSTEM_PROMPT.toLowerCase()).toContain('not a licensed financial advisor');
  });

  it('defaults to brief plain-English answers but allows technical opt-in', () => {
    const prompt = ADVISOR_SYSTEM_PROMPT.toLowerCase();
    expect(prompt).toContain('plain english');
    expect(prompt).toContain('bottom line');
    expect(prompt).toContain('technical/deep/detailed');
  });
});
