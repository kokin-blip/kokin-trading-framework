import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { matchHelp, type HelpEntryLite } from '../../../../core/advisor/scripted';
import { HELP } from '../help';
import { SpriteAnim, type IznobAnim } from './SpriteAnim';
import { useSpeech, isMuted, setMuted as persistMuted, speechSupported, listVoices, ensureDefaultVoice, prefetchSpeech, getGuideStyle, setGuideStyle, type GuideStyle } from '../voice';
import { TOUR_STEPS } from '../tour';
import { WalkAround, type Guide } from './WalkAround';
import type { Tab } from '../App';

const HELP_ENTRIES: HelpEntryLite[] = Object.entries(HELP).map(([id, e]) => ({ id, title: e.title, body: e.body }));
const NAME_KEY = 'iznob_user_name';
const MODE_KEY = 'iznob_mode';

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
  paper: ['What is the paper wallet?', 'How does the backtest work?', 'Does this affect my real holdings?'],
  watch: ['Whose wallets can I track?', 'Why are attributions unverified?', 'Does this count in my portfolio?'],
  settings: ['Is my data private?', 'How do I connect a wallet?', 'What is the cost-basis method?'],
};
const DEFAULT_SUGGESTIONS = ['How do I get started?', 'What is drift?', 'Does kokintrader trade for me?'];
const FALLBACK =
  "I can explain things like drift, cost basis, rebalancing, the tax ledger, imports, and more — try a suggested question. For free-form answers, connect a free Gemini key in Settings → Advisor.";

/** Keywords that route a question to the app section it's about (walk style:
 *  Iznob teleports there to explain). First section with a hit wins; null → no
 *  obvious place, so the answer just shows in the chat. */
const TAB_KEYWORDS: [Tab, string[]][] = [
  ['allocation', ['drift', 'rebalance', 'allocation', 'target', 'weight', 'band']],
  ['tax', ['tax', 'realized', 'disposal', 'fifo', 'hifo', 'lifo', 'short term', 'long term', 'sale', 'sold', 'gain']],
  // paper/watch before portfolio so "pretend"/"public wallet" don't get caught by portfolio's "wallet".
  ['paper', ['paper wallet', 'pretend', 'paper trading', 'paper backtest', 'fared']],
  ['watch', ['watch list', 'watchlist', 'politician', 'arkham', 'public wallet', 'whose wallet', 'unverified']],
  ['portfolio', ['portfolio', 'holding', 'lot', 'cost basis', 'import', 'coinbase', 'wallet', 'add ', 'position']],
  ['longterm', ['long-term', 'longterm', 'trend', 'rsi', 'regime', '200-day', '200 day', 'accumulate']],
  ['settings', ['setting', 'voice', 'connect', 'api key', 'private', 'data', 'theme']],
  ['dashboard', ['dashboard', 'home', 'overview', 'fear', 'greed', 'mover', 'p&l', 'pnl', 'profit and loss', 'unrealized']],
];
function routeTab(question: string): Tab | null {
  const q = question.toLowerCase();
  for (const [tab, words] of TAB_KEYWORDS) {
    if (words.some((w) => q.includes(w))) return tab;
  }
  return null;
}

export function Advisor({ tab, onNavigate }: { tab: string; onNavigate: (tab: Tab) => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'buddy' | 'chat'>(() => (localStorage.getItem(MODE_KEY) === 'chat' ? 'chat' : 'buddy'));
  const [userName, setUserName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [askingName, setAskingName] = useState(false);
  const [askingStyle, setAskingStyle] = useState(false);
  const [guideStyle, setStyleState] = useState<GuideStyle>(getGuideStyle);
  const [nameInput, setNameInput] = useState('');
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [spotlight, setSpotlight] = useState<{ tab: Tab; text: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const goRef = useRef<(i: number) => void>(() => {});
  const { speak, cancel, speaking, flap } = useSpeech();

  // First launch → ask name, then run the tour. Also listen for "replay tour".
  useEffect(() => {
    void listVoices().then(ensureDefaultVoice);
    // Warm the TTS cache for the tour lines so Iznob narrates without the
    // first-call network delay.
    void prefetchSpeech(TOUR_STEPS.map((s) => s.text));
    void window.kokintrader.getAdvisorStatus().then((s) => {
      if (!s.seenWelcome) {
        setAskingName(true);
        setOpen(true);
      }
    });
    const replay = () => {
      setAskingName(false);
      setOpen(true);
      goRef.current(0);
    };
    const syncPrefs = () => {
      setMode(localStorage.getItem(MODE_KEY) === 'chat' ? 'chat' : 'buddy');
      setUserName(localStorage.getItem(NAME_KEY) ?? '');
      setStyleState(getGuideStyle());
    };
    const say = (e: Event) => {
      const t = (e as CustomEvent).detail;
      if (typeof t === 'string') speak(t);
    };
    window.addEventListener('iznob:tour', replay);
    window.addEventListener('iznob:prefs', syncPrefs);
    window.addEventListener('iznob:say', say);
    return () => {
      window.removeEventListener('iznob:tour', replay);
      window.removeEventListener('iznob:prefs', syncPrefs);
      window.removeEventListener('iznob:say', say);
      cancel();
    };
  }, []);

  // Go to a tour step imperatively (navigate + narrate). No effect → no
  // StrictMode double-fire / races. goRef keeps the event listener current.
  function go(i: number) {
    const idx = Math.max(0, i);
    if (idx >= TOUR_STEPS.length) {
      endTour();
      return;
    }
    const step = TOUR_STEPS[idx]!;
    setTourStep(idx);
    onNavigate(step.tab);
    speak(step.text);
  }
  goRef.current = go;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [msgs, busy]);

  function finishOnboarding() {
    void window.kokintrader.markAdvisorWelcomeSeen();
  }
  function endTour() {
    cancel();
    setTourStep(null);
    setOpen(false); // hand off to free-roam once the walkthrough is done
    finishOnboarding();
  }
  function submitName(skip: boolean) {
    const name = skip ? '' : nameInput.trim();
    if (name) {
      localStorage.setItem(NAME_KEY, name);
      setUserName(name);
    }
    setAskingName(false);
    setAskingStyle(true); // ask how he should present himself, then tour
  }
  function chooseStyle(style: GuideStyle) {
    setGuideStyle(style);
    setStyleState(style);
    setAskingStyle(false);
    go(0); // begin the walkthrough in the chosen style
  }
  function toggle() {
    if (open) {
      setOpen(false);
      cancel();
      if (tourStep !== null) endTour();
    } else {
      setGreeting(true); // pop-out greet animation on open
      setOpen(true);
    }
  }
  function toggleMute() {
    setMutedState((m) => {
      const next = !m;
      persistMuted(next);
      if (next) cancel();
      return next;
    });
  }
  function switchMode(next: 'buddy' | 'chat') {
    localStorage.setItem(MODE_KEY, next);
    setMode(next);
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
      answer = await window.kokintrader.askAdvisor({ question: q, history, userName: localStorage.getItem(NAME_KEY) ?? '' });
    } catch {
      answer = null;
    }
    if (!answer) answer = matchHelp(q, HELP_ENTRIES);
    const final = answer ?? FALLBACK;
    setMsgs((m) => [...m, { role: 'advisor', text: final }]);
    setBusy(false);
    // Walk style: if the question is about a specific section, leave the chat
    // and have Iznob teleport there to explain it in place. Otherwise (or in
    // bubble style) the answer just stays in the chat card.
    const target = getGuideStyle() === 'walk' ? routeTab(q) : null;
    if (target) {
      setOpen(false);
      onNavigate(target);
      setSpotlight({ tab: target, text: final });
    }
    speak(final);
  }

  const suggestions = SUGGESTIONS[tab] ?? DEFAULT_SUGGESTIONS;
  const lastReply = [...msgs].reverse().find((m) => m.role === 'advisor')?.text;
  const noUserYet = msgs.filter((m) => m.role === 'user').length === 0;

  const iconBtn: CSSProperties = { background: 'transparent', border: 'none', color: 'var(--text-dim)', cursor: 'pointer', fontSize: '1rem', lineHeight: 1 };
  const card: CSSProperties = {
    position: 'absolute',
    bottom: 70,
    right: 0,
    width: 340,
    maxHeight: '70vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '0 20px 50px -12px rgba(0,0,0,0.65)',
  };
  const muteBtn = speechSupported() && (
    <button aria-label={muted ? 'Unmute voice' : 'Mute voice'} title={muted ? 'Voice off' : 'Voice on'} onClick={toggleMute} style={{ ...iconBtn, color: muted ? 'var(--text-dim)' : 'var(--accent)' }}>
      {muted ? '🔇' : '🔊'}
    </button>
  );

  // The staged sprite (big Iznob for name/tour/buddy). Lip-flaps while speaking.
  function bigIznob(pose: IznobAnim) {
    return speaking ? (
      <SpriteAnim anim="mouthflap" frame={flap} height={120} />
    ) : (
      <SpriteAnim key={pose} anim={pose} height={120} onEnd={pose === 'greet' ? () => setGreeting(false) : undefined} />
    );
  }

  function header(extra?: React.ReactNode) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.85rem', borderBottom: '1px solid var(--border)' }}>
        <strong style={{ fontSize: '0.85rem', flex: 1 }}>Iznob Buddy{userName ? ` · ${userName}` : ''}</strong>
        {extra}
        {muteBtn}
        <button aria-label="Close advisor" onClick={toggle} style={iconBtn}>×</button>
      </div>
    );
  }

  function renderBody() {
    // 1) First-launch name prompt
    if (askingName) {
      return (
        <div className="glass-card" style={card}>
          {header()}
          <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem' }}>
            <SpriteAnim anim="wave" height={120} />
            <div style={{ fontSize: '0.85rem', color: 'var(--text)', textAlign: 'center' }}>
              Hi! I&apos;m Iznob Buddy. What should I call you?
            </div>
            <input
              type="text"
              placeholder="Your name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitName(false);
              }}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'stretch' }}>
              <button className="btn-primary" style={{ flex: 1 }} onClick={() => submitName(false)}>
                Nice to meet you
              </button>
              <button onClick={() => submitName(true)} style={{ ...iconBtn, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                Skip
              </button>
            </div>
          </div>
        </div>
      );
    }

    // 2) Style choice — how should Iznob present himself?
    if (askingStyle) {
      return (
        <div className="glass-card" style={card}>
          {header()}
          <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem' }}>
            <SpriteAnim anim="point" height={120} />
            <div style={{ fontSize: '0.85rem', color: 'var(--text)', textAlign: 'center' }}>
              How would you like me around{userName ? `, ${userName}` : ''}?
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.45 }}>
              I can <strong>walk around</strong> the app and point things out, or stay tucked in a tidy <strong>chat bubble</strong>.
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'stretch' }}>
              <button className="btn-primary" style={{ flex: 1 }} onClick={() => chooseStyle('walk')}>
                🦍 Walk around
              </button>
              <button style={{ flex: 1, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.5rem', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem', padding: '0.45rem' }} onClick={() => chooseStyle('bubble')}>
                💬 Stay in a bubble
              </button>
            </div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>You can change this any time in Settings.</div>
          </div>
        </div>
      );
    }

    // 3) Guided tour — modal card (bubble style only; walk style narrates from
    //    Iznob's roaming speech bubble instead, so this branch isn't reached).
    if (tourStep !== null) {
      const step = TOUR_STEPS[tourStep];
      if (!step) return null; // out-of-range guard (effect will end the tour)
      return (
        <div className="glass-card" style={card}>
          {header(<span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{tourStep + 1}/{TOUR_STEPS.length}</span>)}
          <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem' }}>
            {bigIznob(step.pose)}
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.5, textAlign: 'center' }}>{step.text}</div>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', padding: '0.6rem 0.7rem', borderTop: '1px solid var(--border)' }}>
            <button onClick={() => go(tourStep - 1)} disabled={tourStep === 0} style={{ ...iconBtn, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              ← Back
            </button>
            <button onClick={endTour} style={{ ...iconBtn, fontSize: '0.78rem', color: 'var(--text-dim)', flex: 1 }}>
              Skip tour
            </button>
            <button className="btn-primary" onClick={() => go(tourStep + 1)}>
              {tourStep + 1 >= TOUR_STEPS.length ? 'Done' : 'Next →'}
            </button>
          </div>
        </div>
      );
    }

    // 2) Buddy mode — free-standing character + caption
    if (mode === 'buddy') {
      return (
        <div className="glass-card" style={card}>
          {header(
            <button onClick={() => switchMode('chat')} title="Switch to chat mode" style={{ ...iconBtn, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              💬
            </button>,
          )}
          <div style={{ padding: '0.9rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', overflowY: 'auto' }}>
            {bigIznob(busy ? 'talk' : greeting ? 'greet' : 'idle')}
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.5, textAlign: 'center', minHeight: '1.2rem' }}>
              {busy ? 'thinking…' : (lastReply ?? `Hey${userName ? ' ' + userName : ''}! Ask me anything about the app.`)}
            </div>
            {noUserYet && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignSelf: 'stretch' }}>
                {suggestions.map((s) => (
                  <button key={s} onClick={() => void ask(s)} style={{ textAlign: 'left', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.5rem', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.74rem', padding: '0.35rem 0.55rem' }}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', padding: '0.6rem 0.7rem', borderTop: '1px solid var(--border)' }}>
            <input type="text" placeholder="Ask Iznob…" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void ask(input); }} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn-primary" disabled={busy || !input.trim()} onClick={() => void ask(input)}>Send</button>
          </div>
        </div>
      );
    }

    // 4) Chat mode — compact bubble with history
    return (
      <div className="glass-card" style={card}>
        {header(
          <button onClick={() => switchMode('buddy')} title="Switch to buddy mode" style={{ ...iconBtn, fontSize: '0.9rem' }}>
            🦍
          </button>,
        )}
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {msgs.map((m, i) => (
            <div key={i} style={{ maxWidth: '85%', padding: '0.5rem 0.7rem', borderRadius: '0.7rem', fontSize: '0.8rem', lineHeight: 1.45, whiteSpace: 'pre-wrap', alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', background: m.role === 'user' ? 'var(--accent-soft)' : 'var(--surface-2)', border: '1px solid var(--border)', color: m.role === 'user' ? 'var(--accent)' : 'var(--text-muted)' }}>
              {m.text}
            </div>
          ))}
          {busy && <div style={{ alignSelf: 'flex-start', color: 'var(--text-dim)', fontSize: '0.8rem' }}>thinking…</div>}
          {noUserYet && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              {suggestions.map((s) => (
                <button key={s} onClick={() => void ask(s)} style={{ textAlign: 'left', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.5rem', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.74rem', padding: '0.35rem 0.55rem' }}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', padding: '0.6rem 0.7rem', borderTop: '1px solid var(--border)' }}>
          <input type="text" placeholder="Ask Iznob…" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void ask(input); }} style={{ flex: 1, minWidth: 0 }} />
          <button className="btn-primary" disabled={busy || !input.trim()} onClick={() => void ask(input)}>Send</button>
        </div>
      </div>
    );
  }

  const isWalk = guideStyle === 'walk';
  // In walk style Iznob himself guides (tour) and explains (spotlight); bubble
  // style uses the modal tour card in renderBody.
  const guide: Guide | null =
    isWalk && tourStep !== null && TOUR_STEPS[tourStep]
      ? {
          kind: 'tour',
          step: tourStep,
          total: TOUR_STEPS.length,
          text: TOUR_STEPS[tourStep]!.text,
          tab: TOUR_STEPS[tourStep]!.tab,
          pose: TOUR_STEPS[tourStep]!.pose,
          onBack: () => go(tourStep - 1),
          onSkip: endTour,
          onNext: () => go(tourStep + 1),
        }
      : isWalk && spotlight
        ? { kind: 'spotlight', tab: spotlight.tab, text: spotlight.text, onDismiss: () => setSpotlight(null) }
        : null;
  // The modal (name / style choice / chat, plus the tour in bubble style) shows
  // when open — except in walk style during the tour, where Iznob himself guides.
  const showPanel = open && (!isWalk || tourStep === null);
  // Walk style: Iznob is always present — parked + idling, or guiding — unless
  // the chat card is up.
  const showWalk = isWalk && (guide !== null || !open);
  // Bubble style keeps the classic always-there corner buddy button.
  const showCorner = !isWalk && !open;

  return (
    <>
      {/* Panel anchor (bottom-right) for the modal + corner buddy button. */}
      <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 200 }}>
        {showPanel && renderBody()}
        {showCorner && (
          <button
            aria-label="Open advisor"
            onClick={toggle}
            style={{ width: 56, height: 56, borderRadius: '50%', border: '1px solid var(--border-bright)', background: 'var(--surface-2)', display: 'grid', placeItems: 'center', cursor: 'pointer', boxShadow: '0 8px 24px -6px rgba(0,0,0,0.55)', overflow: 'hidden' }}
          >
            <SpriteAnim anim="idle" height={44} />
          </button>
        )}
      </div>
      {showWalk && <WalkAround onOpen={toggle} guide={guide} />}
    </>
  );
}
