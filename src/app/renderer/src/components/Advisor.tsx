import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { matchHelp, type HelpEntryLite } from '../../../../core/advisor/scripted';
import { HELP } from '../help';
import { SpriteAnim, type IznobAnim } from './SpriteAnim';
import { useSpeech, isMuted, setMuted as persistMuted, speechSupported, listVoices, ensureDefaultVoice, prefetchSpeech, getGuideStyle, setGuideStyle, type GuideStyle } from '../voice';
import { TOUR_STEPS } from '../tour';
import { WalkAround, type Guide } from './WalkAround';
import type { Tab } from '../App';
import type { StrategyBacktestView, StrategyMetrics } from '../../../ipc-types';

const HELP_ENTRIES: HelpEntryLite[] = Object.entries(HELP).map(([id, e]) => ({ id, title: e.title, body: e.body }));
const NAME_KEY = 'iznob_user_name';
const MODE_KEY = 'iznob_mode';
const LANGUAGE_KEY = 'iznob_language';

type IznobLanguage = 'en' | 'es';

function getIznobLanguage(): IznobLanguage {
  return localStorage.getItem(LANGUAGE_KEY) === 'es' ? 'es' : 'en';
}

interface Msg {
  role: 'user' | 'advisor';
  text: string;
}

interface BriefingItem {
  id: string;
  title: string;
  detail: string;
  tab: Tab;
  action: string;
  tone: 'neutral' | 'good' | 'warn' | 'bad';
}

interface BriefingState {
  loading: boolean;
  items: BriefingItem[];
  summary: string;
  error: string | null;
}

const SUGGESTIONS: Record<string, string[]> = {
  dashboard: ['What is unrealized P&L?', 'What does the Fear & Greed gauge mean?', 'How do I add holdings?'],
  portfolio: ['What is a lot?', 'What is cost basis?', 'How do I import from Coinbase?'],
  allocation: ['What is drift?', 'What is the rebalance band?', 'Does it actually trade?'],
  tax: ['What is realized P&L?', 'What do FIFO and HIFO mean?', 'What is short vs long term?'],
  longterm: ['What does the regime mean?', 'What is RSI?', 'What is the 200-day trend?'],
  paper: ['What is the paper wallet?', 'How does the backtest work?', 'Does this affect my real holdings?'],
  bot: ['Why is the bot holding so much cash?', 'What strategy is the bot running and why?', 'What would make the bot trade?'],
  lab: ['What does lab readiness mean?', 'Can simulations clear real-readiness?', 'What is the lookahead check?'],
  watch: ['Whose wallets can I track?', 'Why are attributions unverified?', 'Does this count in my portfolio?'],
  settings: ['Is my data private?', 'How do I connect a wallet?', 'What is the cost-basis method?'],
};
const DEFAULT_SUGGESTIONS = ['How do I get started?', 'What is drift?', 'Does kokincrypto trade for me?'];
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
  ['bot', ['kokibot', 'the bot', 'auto-trade', 'auto trade', 'automation', 'guardrail', 'next run', 'decision loop']],
  ['lab', ['simulation lab', 'lab readiness', 'stress test', 'stress-test', 'lookahead', 'cost shock', 'simulation']],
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

function fmtUsd(n: number, dp = 0): string {
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(4);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function pct(n: number | null, dp = 1): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dp)}%`;
}

function settled<T>(r: PromiseSettledResult<T>): T | null {
  return r.status === 'fulfilled' ? r.value : null;
}

function scoreStrategy(m: StrategyMetrics): number {
  return m.totalReturnPct + m.maxDrawdownPct + (m.sortino ?? 0) + (m.calmar ?? 0);
}

function bestStrategy(view: StrategyBacktestView): { label: string; metrics: StrategyMetrics } | null {
  if (view.days < 2 || view.assets.length === 0) return null;
  const tracks = [
    { label: 'Hold', metrics: view.hold.metrics },
    { label: 'Passive', metrics: view.passive.metrics },
    { label: 'Signal', metrics: view.signal.metrics },
    { label: 'Momentum', metrics: view.momentum.metrics },
  ];
  return tracks.reduce((best, t) => (scoreStrategy(t.metrics) > scoreStrategy(best.metrics) ? t : best));
}

export function Advisor({ tab, onNavigate }: { tab: string; onNavigate: (tab: Tab) => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'buddy' | 'chat'>(() => (localStorage.getItem(MODE_KEY) === 'chat' ? 'chat' : 'buddy'));
  const [userName, setUserName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [language, setLanguage] = useState<IznobLanguage>(getIznobLanguage);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [askingName, setAskingName] = useState(false);
  const [askingLanguage, setAskingLanguage] = useState(false);
  const [languageOnly, setLanguageOnly] = useState(false);
  const [askingStyle, setAskingStyle] = useState(false);
  const [guideStyle, setStyleState] = useState<GuideStyle>(getGuideStyle);
  const [nameInput, setNameInput] = useState('');
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [spotlight, setSpotlight] = useState<{ tab: Tab; text: string } | null>(null);
  const [briefing, setBriefing] = useState<BriefingState>({
    loading: false,
    items: [],
    summary: 'Open Iznob for a local read on what needs attention.',
    error: null,
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const goRef = useRef<(i: number) => void>(() => {});
  const { speak, cancel, speaking, flap } = useSpeech();

  // First launch → ask name, then run the tour. Also listen for "replay tour".
  useEffect(() => {
    void listVoices().then(ensureDefaultVoice);
    // Warm the TTS cache for the tour lines so Iznob narrates without the
    // first-call network delay.
    void prefetchSpeech(TOUR_STEPS.map((s) => s.text));
    void window.kokincrypto.getAdvisorStatus().then((s) => {
      if (!s.seenWelcome) {
        setLanguageOnly(false);
        setAskingName(true);
        setOpen(true);
      } else if (!localStorage.getItem(LANGUAGE_KEY)) {
        setLanguageOnly(true);
        setAskingLanguage(true);
        setOpen(true);
      }
    });
    const replay = () => {
      setAskingName(false);
      setAskingLanguage(false);
      setLanguageOnly(false);
      setOpen(true);
      goRef.current(0);
    };
    const syncPrefs = () => {
      setMode(localStorage.getItem(MODE_KEY) === 'chat' ? 'chat' : 'buddy');
      setUserName(localStorage.getItem(NAME_KEY) ?? '');
      setLanguage(getIznobLanguage());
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

  useEffect(() => {
    if (!open || askingName || askingLanguage || askingStyle || tourStep !== null) return;
    void loadBriefing();
  }, [askingLanguage, askingName, askingStyle, open, tab, tourStep]);

  function finishOnboarding() {
    void window.kokincrypto.markAdvisorWelcomeSeen();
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
    setLanguageOnly(false);
    setAskingLanguage(true); // ask language, then style, then tour
  }
  function chooseLanguage(next: IznobLanguage) {
    localStorage.setItem(LANGUAGE_KEY, next);
    setLanguage(next);
    setAskingLanguage(false);
    window.dispatchEvent(new Event('iznob:prefs'));
    if (languageOnly) {
      setLanguageOnly(false);
      setOpen(false);
      return;
    }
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

  async function loadBriefing() {
    setBriefing((b) => ({ ...b, loading: true, error: null }));
    try {
      const [portfolioR, allocationR, harvestR, backtestR, moversR, autoR] = await Promise.allSettled([
        window.kokincrypto.getPortfolioView(),
        window.kokincrypto.getAllocationView(),
        window.kokincrypto.getHarvestView(),
        window.kokincrypto.getStrategyBacktest(14),
        window.kokincrypto.getDashboardMovers(),
        window.kokincrypto.getAutoTrade(),
      ]);
      const portfolio = settled(portfolioR);
      const allocation = settled(allocationR);
      const harvest = settled(harvestR);
      const backtest = settled(backtestR);
      const movers = settled(moversR);
      const auto = settled(autoR);
      const items: BriefingItem[] = [];

      if (!portfolio || portfolio.holdings.length === 0) {
        items.push({
          id: 'add-holdings',
          title: 'Add holdings first',
          detail: 'Iznob cannot judge drift, tax lots, or strategy fit until the portfolio has positions.',
          tab: 'portfolio',
          action: 'Open Portfolio',
          tone: 'warn',
        });
      } else {
        items.push({
          id: 'portfolio-read',
          title: `${fmtUsd(portfolio.totalValueUsd)} tracked`,
          detail: `Unrealized P&L is ${fmtUsd(portfolio.totalUnrealizedPnlUsd)} (${pct(portfolio.totalUnrealizedPnlPct)}).`,
          tab: 'portfolio',
          action: 'Review holdings',
          tone: portfolio.totalUnrealizedPnlUsd >= 0 ? 'good' : 'bad',
        });
      }

      const targetCount = allocation?.policy.targets.length ?? 0;
      if (portfolio && portfolio.holdings.length > 0 && targetCount === 0) {
        items.push({
          id: 'set-targets',
          title: 'Set target weights',
          detail: 'Saved targets unlock useful drift checks and cleaner strategy comparisons.',
          tab: 'allocation',
          action: 'Set allocation',
          tone: 'warn',
        });
      } else {
        const band = allocation?.policy.rebalanceBandPct ?? 5;
        const drift = (allocation?.allocation.slices ?? [])
          .filter((s) => s.driftPct !== null)
          .sort((a, b) => Math.abs(b.driftPct ?? 0) - Math.abs(a.driftPct ?? 0))[0];
        if (drift && Math.abs(drift.driftPct ?? 0) >= band) {
          items.push({
            id: 'drift',
            title: `${drift.asset.symbol} is drifting`,
            detail: `${drift.driftPct! >= 0 ? 'Overweight' : 'Underweight'} by ${Math.abs(drift.driftPct!).toFixed(1)}pp; your band is ${band}pp.`,
            tab: 'allocation',
            action: 'Check drift',
            tone: 'warn',
          });
        }
      }

      if (harvest && harvest.opportunities.length > 0) {
        items.push({
          id: 'harvest',
          title: 'Tax-loss harvest exists',
          detail: `${fmtUsd(harvest.totalHarvestableLossUsd)} in unrealized losses across ${harvest.opportunities.length} position${harvest.opportunities.length === 1 ? '' : 's'}.`,
          tab: 'tax',
          action: 'Open Tax',
          tone: 'warn',
        });
      }

      if (backtest) {
        const best = bestStrategy(backtest);
        if (best) {
          items.push({
            id: 'strategy',
            title: `${best.label} leads the scoreboard`,
            detail: `${pct(best.metrics.totalReturnPct)} return, ${pct(best.metrics.maxDrawdownPct)} max drawdown over ${backtest.days} days.`,
            tab: 'performance',
            action: 'Open Performance',
            tone: best.metrics.totalReturnPct >= 0 ? 'good' : 'neutral',
          });
        }
      }

      const mover = (movers ?? [])
        .filter((m) => m.change24hPct !== null)
        .sort((a, b) => Math.abs(b.change24hPct!) - Math.abs(a.change24hPct!))[0];
      if (mover && Math.abs(mover.change24hPct!) >= 5) {
        items.push({
          id: 'mover',
          title: `${mover.symbol} moved ${pct(mover.change24hPct)}`,
          detail: 'Largest held 24h move. Worth checking before reacting.',
          tab: 'dashboard',
          action: 'Open Home',
          tone: mover.change24hPct! >= 0 ? 'good' : 'bad',
        });
      }

      if (auto?.killed) {
        items.unshift({
          id: 'halted',
          title: 'Automation is halted',
          detail: 'The kill switch is on. Paper automation will not run until you turn it off.',
          tab: 'dashboard',
          action: 'Check status',
          tone: 'bad',
        });
      }

      const summary =
        items.length === 0
          ? 'Nothing urgent. Portfolio, drift, harvest, and strategy checks are quiet.'
          : `${items.length} thing${items.length === 1 ? '' : 's'} worth checking.`;
      setBriefing({ loading: false, items: items.slice(0, 5), summary, error: null });
    } catch {
      setBriefing({
        loading: false,
        items: [],
        summary: 'Iznob could not build the local briefing right now.',
        error: 'Briefing unavailable.',
      });
    }
  }

  function takeBriefingAction(item: BriefingItem) {
    onNavigate(item.tab);
    if (getGuideStyle() === 'walk') {
      setOpen(false);
      setSpotlight({ tab: item.tab, text: `${item.title}. ${item.detail}` });
    }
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
      answer = await window.kokincrypto.askAdvisor({
        question: q,
        history,
        userName: localStorage.getItem(NAME_KEY) ?? '',
        language: getIznobLanguage(),
      });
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

  function toneColor(tone: BriefingItem['tone']): string {
    if (tone === 'good') return 'var(--tier-low)';
    if (tone === 'warn') return 'var(--tier-medium)';
    if (tone === 'bad') return 'var(--tier-high)';
    return 'var(--text-muted)';
  }

  function renderBriefing() {
    return (
      <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <strong style={{ fontSize: '0.76rem', color: 'var(--text)' }}>Today</strong>
          <span style={{ flex: 1, fontSize: '0.7rem', color: 'var(--text-dim)' }}>
            {briefing.loading ? 'checking…' : briefing.summary}
          </span>
          <button
            onClick={() => void loadBriefing()}
            disabled={briefing.loading}
            title="Refresh briefing"
            style={{ ...iconBtn, fontSize: '0.78rem', color: 'var(--text-muted)' }}
          >
            ↻
          </button>
        </div>
        {briefing.error && (
          <div style={{ fontSize: '0.72rem', color: 'var(--tier-medium)' }}>{briefing.error}</div>
        )}
        {briefing.items.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {briefing.items.map((item) => (
              <button
                key={item.id}
                onClick={() => takeBriefingAction(item)}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '0.45rem 1fr auto',
                  gap: '0.5rem',
                  alignItems: 'center',
                  textAlign: 'left',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: '0.5rem',
                  color: 'var(--text)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  padding: '0.45rem 0.55rem',
                }}
              >
                <span style={{ width: 7, height: 7, borderRadius: 3, background: toneColor(item.tone) }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700 }}>{item.title}</span>
                  <span style={{ display: 'block', marginTop: '0.08rem', fontSize: '0.68rem', lineHeight: 1.35, color: 'var(--text-dim)' }}>
                    {item.detail}
                  </span>
                </span>
                <span style={{ fontSize: '0.66rem', color: 'var(--accent)', whiteSpace: 'nowrap' }}>
                  {item.action}
                </span>
              </button>
            ))}
          </div>
        )}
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

    // 2) Language choice — saved locally and sent with AI questions.
    if (askingLanguage) {
      return (
        <div className="glass-card" style={card}>
          {header()}
          <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem' }}>
            <SpriteAnim anim="talk" height={120} />
            <div style={{ fontSize: '0.85rem', color: 'var(--text)', textAlign: 'center' }}>
              Should I answer in English or Spanish{userName ? `, ${userName}` : ''}?
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'stretch' }}>
              <button className="btn-primary" style={{ flex: 1 }} onClick={() => chooseLanguage('en')}>
                English
              </button>
              <button style={{ flex: 1, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: '0.5rem', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem', padding: '0.45rem' }} onClick={() => chooseLanguage('es')}>
                Spanish
              </button>
            </div>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textAlign: 'center' }}>
              You can change this later in Settings.
            </div>
          </div>
        </div>
      );
    }

    // 3) Style choice — how should Iznob present himself?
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

    // 4) Guided tour — modal card (bubble style only; walk style narrates from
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

    // 5) Buddy mode — free-standing character + caption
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
              {busy ? 'thinking…' : (lastReply ?? (language === 'es' ? `Hola${userName ? ' ' + userName : ''}. Pregúntame sobre la app.` : `Hey${userName ? ' ' + userName : ''}! Ask me anything about the app.`))}
            </div>
            {renderBriefing()}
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

    // 6) Chat mode — compact bubble with history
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
