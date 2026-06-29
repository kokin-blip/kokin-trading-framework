import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { matchHelp, type HelpEntryLite } from '../../../../core/advisor/scripted';
import { HELP } from '../help';

const HELP_ENTRIES: HelpEntryLite[] = Object.entries(HELP).map(([id, e]) => ({
  id,
  title: e.title,
  body: e.body,
}));

interface Msg {
  role: 'user' | 'advisor';
  text: string;
}

/** Tab-aware starter questions shown when the chat is fresh. */
const SUGGESTIONS: Record<string, string[]> = {
  dashboard: ['What is unrealized P&L?', 'What does the Fear & Greed gauge mean?', 'How do I add holdings?'],
  portfolio: ['What is a lot?', 'What is cost basis?', 'How do I import from Coinbase?'],
  allocation: ['What is drift?', 'What is the rebalance band?', 'Does it actually trade?'],
  tax: ['What is realized P&L?', 'What do FIFO and HIFO mean?', 'What is short vs long term?'],
  longterm: ['What does the regime mean?', 'What is RSI?', 'What is the 200-day trend?'],
  settings: ['Is my data private?', 'How do I connect a wallet?', 'What is the cost-basis method?'],
};
const DEFAULT_SUGGESTIONS = ['How do I get started?', 'What is drift?', 'Does kokintrader trade for me?'];

const FALLBACK =
  "I can explain things like drift, cost basis, rebalancing, the tax ledger, imports, and more — try a suggested question. For free-form answers, connect a free Gemini key in Settings → Advisor.";

function Avatar({ size }: { size: number }) {
  const [ok, setOk] = useState(true);
  if (ok) {
    return (
      <img
        src="/advisor.png"
        alt="Advisor"
        width={size}
        height={size}
        onError={() => {
          setOk(false);
        }}
        style={{ width: size, height: size, objectFit: 'contain', imageRendering: 'pixelated' }}
      />
    );
  }
  // Placeholder until the sprite asset is dropped in (public/advisor.png).
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        background: 'linear-gradient(155deg, var(--accent) 0%, var(--accent-dim) 100%)',
        color: '#04130d',
        fontSize: size * 0.5,
      }}
    >
      🤖
    </span>
  );
}

export function Advisor({ tab }: { tab: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Onboarding: auto-open with a welcome on first ever launch.
  useEffect(() => {
    void window.pumpdeck.getAdvisorStatus().then((s) => {
      if (!s.seenWelcome) {
        setMsgs([
          {
            role: 'advisor',
            text: "👋 Hi! I'm your kokintrader guide. I can explain what things mean and how to get around. Ask me anything, or tap a suggestion below.",
          },
        ]);
        setOpen(true);
        void window.pumpdeck.markAdvisorWelcomeSeen();
      }
    });
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [msgs, busy, open]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = msgs.map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('model' as const), text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    let answer: string | null = null;
    try {
      answer = await window.pumpdeck.askAdvisor({ question: q, history });
    } catch {
      answer = null;
    }
    if (!answer) answer = matchHelp(q, HELP_ENTRIES);
    setMsgs((m) => [...m, { role: 'advisor', text: answer ?? FALLBACK }]);
    setBusy(false);
  }

  const suggestions = SUGGESTIONS[tab] ?? DEFAULT_SUGGESTIONS;
  const bubble: CSSProperties = {
    maxWidth: '85%',
    padding: '0.5rem 0.7rem',
    borderRadius: '0.7rem',
    fontSize: '0.8rem',
    lineHeight: 1.45,
    whiteSpace: 'pre-wrap',
  };

  return (
    <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 200 }}>
      {open && (
        <div
          className="glass-card"
          style={{
            position: 'absolute',
            bottom: 64,
            right: 0,
            width: 330,
            maxHeight: '62vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 50px -12px rgba(0,0,0,0.65)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.7rem 0.85rem',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <Avatar size={22} />
            <strong style={{ fontSize: '0.85rem', flex: 1 }}>Advisor</strong>
            <button
              aria-label="Close advisor"
              onClick={() => {
                setOpen(false);
              }}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '1rem' }}
            >
              ×
            </button>
          </div>

          <div
            ref={scrollRef}
            style={{ flex: 1, overflowY: 'auto', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
          >
            {msgs.map((m, i) => (
              <div
                key={i}
                style={{
                  ...bubble,
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  background: m.role === 'user' ? 'var(--accent-soft)' : 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  color: m.role === 'user' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {m.text}
              </div>
            ))}
            {busy && (
              <div style={{ ...bubble, alignSelf: 'flex-start', color: 'var(--text-dim)' }}>thinking…</div>
            )}
            {!busy && msgs.filter((m) => m.role === 'user').length === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.2rem' }}>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => void ask(s)}
                    style={{
                      textAlign: 'left',
                      background: 'var(--surface-2)',
                      border: '1px solid var(--border)',
                      borderRadius: '0.5rem',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      fontSize: '0.74rem',
                      padding: '0.35rem 0.55rem',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', padding: '0.6rem 0.7rem', borderTop: '1px solid var(--border)' }}>
            <input
              type="text"
              placeholder="Ask about the app…"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void ask(input);
              }}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button className="btn-primary" disabled={busy || !input.trim()} onClick={() => void ask(input)}>
              Send
            </button>
          </div>
        </div>
      )}

      <button
        aria-label="Open advisor"
        onClick={() => {
          setOpen((o) => !o);
        }}
        style={{
          width: 52,
          height: 52,
          borderRadius: '50%',
          border: '1px solid var(--border-bright)',
          background: 'var(--surface-2)',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
          boxShadow: '0 8px 24px -6px rgba(0,0,0,0.55)',
        }}
      >
        <Avatar size={40} />
      </button>
    </div>
  );
}
