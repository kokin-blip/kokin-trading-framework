import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DashboardPanel } from './components/DashboardPanel';
import { AnalyzePanel } from './components/AnalyzePanel';
import { FeedPanel } from './components/FeedPanel';
import { LongTermPanel } from './components/LongTermPanel';
import { SimulationPanel } from './components/SimulationPanel';
import { MarketsPanel } from './components/MarketsPanel';
import { ChartsPanel } from './components/ChartsPanel';
import { PortfolioPanel } from './components/PortfolioPanel';
import { SettingsPanel } from './components/SettingsPanel';
import type { ExecutionMode } from '../../ipc-types';

type Tab =
  | 'home'
  | 'analyze'
  | 'feed'
  | 'longterm'
  | 'simulation'
  | 'markets'
  | 'charts'
  | 'portfolio'
  | 'settings';

const ORDER: Tab[] = [
  'home',
  'analyze',
  'feed',
  'longterm',
  'simulation',
  'markets',
  'charts',
  'portfolio',
  'settings',
];

/** Ultra-light 1.6px line icons (no thick Lucide / emoji). */
function Icon({ id }: { id: Tab }) {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  if (id === 'home')
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7.5" height="9" rx="1.4" />
        <rect x="13.5" y="3" width="7.5" height="5.5" rx="1.4" />
        <rect x="13.5" y="12" width="7.5" height="9" rx="1.4" />
        <rect x="3" y="15.5" width="7.5" height="5.5" rx="1.4" />
      </svg>
    );
  if (id === 'analyze')
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m20 20-3.2-3.2" />
      </svg>
    );
  if (id === 'feed')
    return (
      <svg {...common}>
        <path d="M3 12h3.5l2-6 3.5 12 2.5-9 1.8 3H21" />
      </svg>
    );
  if (id === 'longterm')
    return (
      <svg {...common}>
        <path d="M4 19V5" opacity="0.45" />
        <path d="M4 15l5-4 4 3 7-9" />
        <path d="M16 5h4v4" />
      </svg>
    );
  if (id === 'simulation')
    return (
      <svg {...common}>
        <path d="M12 3a9 9 0 1 0 9 9" />
        <path d="M21 3v5h-5" />
        <path d="M12 8v4l3 2" />
      </svg>
    );
  if (id === 'markets')
    return (
      <svg {...common}>
        <path d="M3 5h18M3 12h18M3 19h18" />
        <circle cx="7" cy="5" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="15" cy="12" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="10" cy="19" r="1.6" fill="currentColor" stroke="none" />
      </svg>
    );
  if (id === 'portfolio')
    return (
      <svg {...common}>
        <path d="M12 3v18" />
        <path d="M12 7c-3 0-4 1.2-4 2.5S9 12 12 12s4 1.2 4 2.5S15 17 12 17" />
      </svg>
    );
  if (id === 'charts')
    return (
      <svg {...common}>
        <path d="M4 19V5M4 19h16" opacity="0.45" />
        <path d="m7 14 3.5-4 3 2.5L20 6" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M4 19V5M4 19h16" opacity="0.45" />
      <path d="m7 14 3.5-4 3 2.5L20 6" />
    </svg>
  );
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Dashboard' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'feed', label: 'Live Feed' },
  { id: 'longterm', label: 'Long-term' },
  { id: 'simulation', label: 'Simulation' },
  { id: 'markets', label: 'Markets' },
  { id: 'charts', label: 'Charts' },
  { id: 'portfolio', label: 'Portfolio' },
];

const SPRING = [0.32, 0.72, 0, 1] as const;

const tabVariants = {
  enter: (dir: number) => ({ x: dir * 28, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.28, ease: SPRING } },
  exit: (dir: number) => ({
    x: dir * -28,
    opacity: 0,
    transition: { duration: 0.18, ease: SPRING },
  }),
};

/** Stacked-deck logo mark. */
function Logo() {
  return (
    <span
      style={{
        position: 'relative',
        width: 26,
        height: 26,
        borderRadius: 8,
        display: 'grid',
        placeItems: 'center',
        background: 'linear-gradient(155deg, var(--accent) 0%, var(--accent-dim) 100%)',
        boxShadow: '0 0 0 1px rgba(255,255,255,0.12) inset, 0 6px 16px -6px var(--accent-glow)',
        flexShrink: 0,
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#04130d"
        strokeWidth="1.9"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M12 3 21 8l-9 5-9-5 9-5Z" />
        <path d="M3 13.5 12 18.5 21 13.5" opacity="0.55" />
      </svg>
    </span>
  );
}

/**
 * Persistent auto-trade toggle. Always visible in the titlebar so it's never
 * ambiguous whether the bot is acting. OFF = "Watching" (the paper strategies
 * still run, so the dashboard shows what you WOULD have made — it just isn't
 * acting). ON = armed: "Auto · Paper" (simulated) or "Auto · Live" (real funds).
 */
function AutoTradeToggle({
  armed,
  mode,
  onToggle,
}: {
  armed: boolean;
  mode: ExecutionMode;
  onToggle: () => void;
}) {
  const live = mode === 'live';
  // Disarmed → neutral; armed paper → amber; armed live → rose.
  const color = !armed ? 'var(--text-muted)' : live ? 'var(--tier-high)' : '#fbbf24';
  const bg = !armed
    ? 'var(--surface-2)'
    : live
      ? 'rgba(251,113,133,0.10)'
      : 'rgba(251,191,36,0.10)';
  const border = !armed
    ? 'var(--border)'
    : live
      ? 'rgba(251,113,133,0.30)'
      : 'rgba(251,191,36,0.30)';
  const label = !armed ? 'Watching' : live ? 'Auto · Live' : 'Auto · Paper';
  const title = !armed
    ? 'Auto-trade OFF — not acting, but still showing the paper P&L you would have made. Click to arm.'
    : live
      ? 'Auto-trade ON — LIVE, real funds at risk. Click to disarm.'
      : 'Auto-trade ON — paper (simulated), no real funds. Click to disarm.';
  return (
    <button
      onClick={onToggle}
      title={title}
      aria-pressed={armed}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.4rem',
        fontSize: '0.6875rem',
        fontWeight: 700,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color,
        background: bg,
        border: `1px solid ${border}`,
        borderRadius: '9999px',
        padding: '0.25rem 0.6rem 0.25rem 0.5rem',
        cursor: 'pointer',
        fontFamily: 'inherit',
        transition: 'all 200ms var(--ease-spring)',
        WebkitAppRegion: 'no-drag' as never,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: color,
          boxShadow: armed ? `0 0 6px ${color}` : 'none',
        }}
      />
      {label}
    </button>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [prevIdx, setPrevIdx] = useState(0);
  const [analyzeMint, setAnalyzeMint] = useState<string | undefined>(undefined);
  const [chartCoin, setChartCoin] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<ExecutionMode>('paper');
  const [autoTrade, setAutoTrade] = useState(false);
  const tabIdx = ORDER.indexOf(tab);
  const direction = tabIdx > prevIdx ? 1 : -1;

  useEffect(() => {
    void window.pumpdeck.getExecutionMode().then(setMode);
    void window.pumpdeck.getAutoTrade().then(setAutoTrade);
  }, []);

  function toggleAutoTrade() {
    void window.pumpdeck.setAutoTrade(!autoTrade).then(setAutoTrade);
  }

  function switchTab(next: Tab) {
    setPrevIdx(tabIdx);
    setTab(next);
  }

  // Deep-link from the dashboard: seed the Analyze tab with a mint and jump to it.
  // AnimatePresence remounts AnalyzePanel on the tab switch, so its initialMint
  // effect fires and auto-runs the report.
  function analyzeFromDashboard(mint: string) {
    setAnalyzeMint(mint);
    switchTab('analyze');
  }

  // Deep-link from Markets: open a coin in the Charts tab.
  function openChart(coinId: string) {
    setChartCoin(coinId);
    switchTab('charts');
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100dvh',
        position: 'relative',
        zIndex: 1,
      }}
    >
      {/* ── Titlebar / Nav ── */}
      <header
        style={{
          WebkitAppRegion: 'drag' as never,
          display: 'flex',
          alignItems: 'center',
          gap: '0.875rem',
          padding: '0 1.25rem',
          height: '56px',
          borderBottom: '1px solid var(--border)',
          background: 'linear-gradient(180deg, rgba(10,19,16,0.92), rgba(10,19,16,0.7))',
          backdropFilter: 'blur(24px) saturate(140%)',
          flexShrink: 0,
        }}
      >
        {/* macOS traffic lights live at x:16 — leave room */}
        <span style={{ width: 60 }} />

        <div
          style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginRight: '0.5rem' }}
        >
          <Logo />
          <span
            style={{
              fontWeight: 700,
              fontSize: '0.9375rem',
              letterSpacing: '-0.03em',
              color: 'var(--text)',
            }}
          >
            Pump<span style={{ color: 'var(--accent)' }}>Deck</span>
          </span>
        </div>

        {/* Segmented tab control with a shared sliding indicator */}
        <nav
          style={{
            display: 'flex',
            gap: '0.125rem',
            padding: '0.25rem',
            borderRadius: '0.875rem',
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            WebkitAppRegion: 'no-drag' as never,
          }}
        >
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  switchTab(t.id);
                }}
                style={{
                  position: 'relative',
                  background: 'transparent',
                  border: 'none',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  borderRadius: '0.625rem',
                  padding: '0.4rem 0.875rem',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  transition: 'color 200ms var(--ease-spring)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="tab-pill"
                    transition={{ duration: 0.32, ease: SPRING }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: '0.625rem',
                      background: 'var(--accent-soft)',
                      border: '1px solid var(--border-bright)',
                      boxShadow: '0 4px 14px -6px var(--accent-glow)',
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}>
                  <Icon id={t.id} />
                </span>
                <span style={{ position: 'relative', zIndex: 1 }}>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* right side — mode + network pill + colorway settings */}
        <div
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '0.625rem',
            WebkitAppRegion: 'no-drag' as never,
          }}
        >
          <AutoTradeToggle armed={autoTrade} mode={mode} onToggle={toggleAutoTrade} />
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.6875rem',
              fontWeight: 500,
              color: 'var(--text-muted)',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: '9999px',
              padding: '0.25rem 0.6rem 0.25rem 0.5rem',
              letterSpacing: '0.02em',
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'var(--accent)',
                boxShadow: '0 0 6px var(--accent)',
              }}
            />
            Mainnet
          </span>
          <button
            onClick={() => {
              switchTab('settings');
            }}
            aria-label="Settings"
            style={{
              width: 32,
              height: 32,
              display: 'grid',
              placeItems: 'center',
              borderRadius: '0.625rem',
              background: tab === 'settings' ? 'var(--accent-soft)' : 'var(--surface-2)',
              border: `1px solid ${tab === 'settings' ? 'var(--border-bright)' : 'var(--border)'}`,
              color: tab === 'settings' ? 'var(--accent)' : 'var(--text-muted)',
              cursor: 'pointer',
              transition: 'all 200ms var(--ease-spring)',
            }}
          >
            <motion.span
              animate={{ rotate: tab === 'settings' ? 90 : 0 }}
              transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
              style={{ display: 'inline-flex' }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2.5v2.2M12 19.3v2.2M21.5 12h-2.2M4.7 12H2.5M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6M18.7 18.7l-1.6-1.6M6.9 6.9 5.3 5.3" />
              </svg>
            </motion.span>
          </button>
        </div>
      </header>

      {/* ── Main content ── */}
      <main style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={tab}
            custom={direction}
            variants={tabVariants}
            initial="enter"
            animate="center"
            exit="exit"
            style={{ height: '100%', overflow: 'auto', padding: '2rem 1.5rem' }}
          >
            {tab === 'home' && (
              <DashboardPanel onAnalyze={analyzeFromDashboard} autoTrade={autoTrade} />
            )}
            {tab === 'analyze' && <AnalyzePanel initialMint={analyzeMint} />}
            {tab === 'feed' && <FeedPanel />}
            {tab === 'longterm' && <LongTermPanel />}
            {tab === 'simulation' && <SimulationPanel />}
            {tab === 'markets' && <MarketsPanel onOpenChart={openChart} />}
            {tab === 'charts' && <ChartsPanel initialCoinId={chartCoin} />}
            {tab === 'portfolio' && <PortfolioPanel />}
            {tab === 'settings' && <SettingsPanel />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
