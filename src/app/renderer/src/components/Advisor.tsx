import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { matchHelp, type HelpEntryLite } from '../../../../core/advisor/scripted';
import { HELP } from '../help';
import { SpriteAnim, type IznobAnim } from './SpriteAnim';

const HELP_ENTRIES: HelpEntryLite[] = Object.entries(HELP).map(([id, e]) => ({
  id,
  title: e.title,
  body: e.body,
}));

const MUTE_KEY = 'iznob_voice_muted';

interface Msg {
  role: 'user' | 'advisor';
  text: string;
}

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

function speechOn(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function Advisor({ tab }: { tab: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === '1');
  const scrollRef = useRef<HTMLDivElement>(null);

  const panelAnim: IznobAnim = greeting ? 'greet' : busy || speaking ? 'talk' : 'idle';

  function stopSpeech() {
    if (speechOn()) window.speechSynthesis.cancel();
    setSpeaking(false);
  }
  function speak(text: string) {
    if (muted || !speechOn()) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 1.4;
    u.onstart = () => {
      setSpeaking(true);
    };
    u.onend = () => {
      setSpeaking(false);
    };
    u.onerror = () => {
      setSpeaking(false);
    };
    window.speechSynthesis.speak(u);
  }

  // Onboarding: auto-open with a welcome on first ever launch.
  useEffect(() => {
    void window.pumpdeck.getAdvisorStatus().then((s) => {
      if (!s.seenWelcome) {
        setMsgs([
          {
            role: 'advisor',
            text: "👋 Hi! I'm Iznob Buddy, your kokintrader guide. I can explain what things mean and how to get around. Ask me anything, or tap a suggestion below.",
          },
        ]);
        openChat();
        void window.pumpdeck.markAdvisorWelcomeSeen();
      }
    });
    return () => {
      stopSpeech();
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [msgs, busy, open]);

  function openChat() {
    setGreeting(true);
    setOpen(true);
  }
  function toggle() {
    if (open) {
      setOpen(false);
      stopSpeech();
    } else {
      openChat();
    }
  }
  function toggleMute() {
    setMuted((m) => {
      const next = !m;
      localStorage.setItem(MUTE_KEY, next ? '1' : '0');
      if (next) stopSpeech();
      return next;
    });
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = msgs.map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('model' as const), text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    let answer: string | null;
    try {
      answer = await window.pumpdeck.askAdvisor({ question: q, history });
    } catch {
      answer = null;
    }
    if (!answer) answer = matchHelp(q, HELP_ENTRIES);
    const final = answer ?? FALLBACK;
    setMsgs((m) => [...m, { role: 'advisor', text: final }]);
    setBusy(false);
    speak(final);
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
  const iconBtn: CSSProperties = {
    background: 'transparent',
    border: 'none',
    color: 'var(--text-dim)',
    cursor: 'pointer',
    fontSize: '1rem',
    lineHeight: 1,
  };

  return (
    <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 200 }}>
      {open && (
        <div
          className="glass-card"
          style={{
            position: 'absolute',
            bottom: 70,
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
              padding: '0.5rem 0.85rem',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <SpriteAnim
              key={panelAnim}
              anim={panelAnim}
              height={40}
              onEnd={
                panelAnim === 'greet'
                  ? () => {
                      setGreeting(false);
                    }
                  : undefined
              }
            />
            <strong style={{ fontSize: '0.85rem', flex: 1 }}>Iznob Buddy</strong>
            {speechOn() && (
              <button
                aria-label={muted ? 'Unmute voice' : 'Mute voice'}
                title={muted ? 'Voice off' : 'Voice on'}
                onClick={toggleMute}
                style={{ ...iconBtn, color: muted ? 'var(--text-dim)' : 'var(--accent)' }}
              >
                {muted ? '🔇' : '🔊'}
              </button>
            )}
            <button aria-label="Close advisor" onClick={toggle} style={iconBtn}>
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
            {busy && <div style={{ ...bubble, alignSelf: 'flex-start', color: 'var(--text-dim)' }}>thinking…</div>}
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
              placeholder="Ask Iznob…"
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
        onClick={toggle}
        style={{
          width: 56,
          height: 56,
          borderRadius: '50%',
          border: '1px solid var(--border-bright)',
          background: 'var(--surface-2)',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
          boxShadow: '0 8px 24px -6px rgba(0,0,0,0.55)',
          overflow: 'hidden',
        }}
      >
        <SpriteAnim anim="idle" height={44} />
      </button>
    </div>
  );
}
