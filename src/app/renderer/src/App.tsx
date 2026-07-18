import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AppInfoView } from '../../ipc-types';
import { DashboardPanel } from './components/DashboardPanel';
import { LongTermPanel } from './components/LongTermPanel';
import { MarketsPanel } from './components/MarketsPanel';
import { ChartsPanel } from './components/ChartsPanel';
import { PortfolioPanel } from './components/PortfolioPanel';
import { AllocationPanel } from './components/AllocationPanel';
import { TaxPanel } from './components/TaxPanel';
import { PerformancePanel } from './components/PerformancePanel';
import { BotPanel } from './components/BotPanel';
import { SimulationLabPanel } from './components/SimulationLabPanel';
import { PaperWalletPanel } from './components/PaperWalletPanel';
import { WatchlistPanel } from './components/WatchlistPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { AutoTradeControl } from './components/AutoTradeControl';
import { AlertsBell } from './components/AlertsBell';
import { AlertsPanel } from './components/AlertsPanel';
import { RecommendationsPanel } from './components/RecommendationsPanel';
import { SocialPanel } from './components/SocialPanel';
import { Advisor } from './components/Advisor';
import { WalletSwitcher } from './components/WalletSwitcher';
import { WalletPageSelector } from './components/WalletPageSelector';
import { ComparePanel } from './components/ComparePanel';

export type Tab =
  | 'dashboard'
  | 'portfolio'
  | 'allocation'
  | 'tax'
  | 'performance'
  | 'markets'
  | 'charts'
  | 'longterm'
  | 'paper'
  | 'bot'
  | 'lab'
  | 'recommend'
  | 'social'
  | 'watch'
  | 'alerts'
  | 'compare'
  | 'settings';

const ORDER: Tab[] = [
  'dashboard',
  'portfolio',
  'allocation',
  'tax',
  'performance',
  'markets',
  'charts',
  'longterm',
  'paper',
  'bot',
  'lab',
  'recommend',
  'social',
  'watch',
  'alerts',
  'compare',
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
  if (id === 'dashboard')
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="9" rx="1.4" />
        <rect x="14" y="3" width="7" height="5" rx="1.4" />
        <rect x="14" y="12" width="7" height="9" rx="1.4" />
        <rect x="3" y="16" width="7" height="5" rx="1.4" />
      </svg>
    );
  if (id === 'portfolio')
    return (
      <svg {...common}>
        <path d="M12 3v18" />
        <path d="M12 7c-3 0-4 1.2-4 2.5S9 12 12 12s4 1.2 4 2.5S15 17 12 17" />
      </svg>
    );
  if (id === 'allocation')
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 12V4" />
        <path d="M12 12l6.5 4" />
      </svg>
    );
  if (id === 'tax')
    return (
      <svg {...common}>
        <path d="M6 3h9l3 3v15l-2-1-2 1-2-1-2 1-2-1-2 1V3Z" />
        <path d="M9 8h6M9 12h6M9 16h4" />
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
  if (id === 'longterm')
    return (
      <svg {...common}>
        <path d="M4 19V5" opacity="0.45" />
        <path d="M4 15l5-4 4 3 7-9" />
        <path d="M16 5h4v4" />
      </svg>
    );
  if (id === 'performance')
    return (
      <svg {...common}>
        <path d="M4 19V5" opacity="0.45" />
        <path d="M4 19h16" opacity="0.45" />
        <path d="M7 16l3.5-5 3 2.5L20 7" />
        <circle cx="20" cy="7" r="1.3" fill="currentColor" stroke="none" />
      </svg>
    );
  if (id === 'paper')
    return (
      <svg {...common}>
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="M3 10h18" />
        <path d="M7 15h4" />
      </svg>
    );
  if (id === 'bot')
    return (
      <svg {...common}>
        <rect x="5" y="8" width="14" height="10" rx="2" />
        <path d="M12 8V4" />
        <circle cx="12" cy="3.2" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="9.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="14.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
        <path d="M9.5 15.5h5" />
      </svg>
    );
  if (id === 'lab')
    return (
      <svg {...common}>
        <path d="M9 3h6" />
        <path d="M10 3v6l-4.8 8.4A2.4 2.4 0 0 0 7.3 21h9.4a2.4 2.4 0 0 0 2.1-3.6L14 9V3" />
        <path d="M7.4 16h9.2" />
        <path d="M9.4 13h5.2" opacity="0.55" />
      </svg>
    );
  if (id === 'watch')
    return (
      <svg {...common}>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  if (id === 'alerts')
    return (
      <svg {...common}>
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    );
  if (id === 'recommend')
    return (
      <svg {...common}>
        <path
          d="M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 21l-4.9 2.6.9-5.5-4-3.9 5.5-.8Z"
          transform="scale(0.85) translate(2 1)"
        />
      </svg>
    );
  if (id === 'social')
    return (
      <svg {...common}>
        <circle cx="7" cy="8" r="2.4" />
        <circle cx="17" cy="8" r="2.4" />
        <circle cx="12" cy="17" r="2.4" />
        <path d="M9 9.8l2 4.8M15 9.8l-2 4.8M9.4 8h5.2" />
      </svg>
    );
  if (id === 'compare')
    return (
      <svg {...common}>
        <rect x="3" y="4" width="8" height="16" rx="1.6" opacity="0.55" />
        <rect x="13" y="4" width="8" height="16" rx="1.6" />
        <path d="M7 9v6M17 9v6" />
      </svg>
    );
  // charts (and fallback)
  return (
    <svg {...common}>
      <path d="M4 19V5M4 19h16" opacity="0.45" />
      <path d="m7 14 3.5-4 3 2.5L20 6" />
    </svg>
  );
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Home' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'allocation', label: 'Allocation' },
  { id: 'tax', label: 'Tax' },
  { id: 'performance', label: 'Performance' },
  { id: 'markets', label: 'Markets' },
  { id: 'charts', label: 'Charts' },
  { id: 'longterm', label: 'Long-term' },
  { id: 'paper', label: 'Paper' },
  { id: 'bot', label: 'Bot' },
  { id: 'lab', label: 'Lab' },
  { id: 'recommend', label: 'Buys' },
  { id: 'social', label: 'Social' },
  { id: 'watch', label: 'Watch' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'compare', label: 'Compare' },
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
        borderRadius: 7,
        display: 'grid',
        placeItems: 'center',
        background:
          'linear-gradient(155deg, rgba(255,255,255,0.16), rgba(255,255,255,0.04)), linear-gradient(155deg, var(--accent) 0%, var(--accent-dim) 100%)',
        border: '1px solid rgba(255,255,255,0.18)',
        boxShadow: '0 1px 0 rgba(255,255,255,0.25) inset, 0 10px 22px -14px var(--accent-glow)',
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

export function App() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [prevIdx, setPrevIdx] = useState(0);
  const [chartCoin, setChartCoin] = useState<string | undefined>(undefined);
  const [appInfo, setAppInfo] = useState<AppInfoView | null>(null);
  const [activeWalletId, setActiveWalletId] = useState<string | null>(null);
  const [migrationBannerDismissed, setMigrationBannerDismissed] = useState(false);
  const labEnabled = appInfo?.experimental === true;
  const walletsEnabled = appInfo?.walletsEnabled === true;
  const visibleTabs = TABS.filter((t) =>
    t.id === 'lab' ? labEnabled : t.id === 'compare' ? walletsEnabled : true,
  );
  const tabIdx = ORDER.indexOf(tab);
  const direction = tabIdx > prevIdx ? 1 : -1;
  const walletSpecificTabs = new Set<Tab>([
    'portfolio',
    'allocation',
    'tax',
    'performance',
    'paper',
    'bot',
    'recommend',
    'watch',
    'alerts',
    'settings',
  ]);

  const onActiveWalletChange = (id: string) => {
    setActiveWalletId(id);
    setMigrationBannerDismissed(true);
    window.dispatchEvent(new Event('kokincrypto:wallet-profiles-changed'));
  };

  useEffect(() => {
    void window.kokincrypto
      .getAppInfo()
      .then(setAppInfo)
      .catch(() => undefined);
    void window.kokincrypto
      .getActiveWalletProfile()
      .then((w) => setActiveWalletId(w?.id ?? null))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (appInfo && !appInfo.experimental && tab === 'lab') {
      setPrevIdx(ORDER.indexOf('lab'));
      setTab('dashboard');
    }
    if (appInfo && !appInfo.walletsEnabled && tab === 'compare') {
      setPrevIdx(ORDER.indexOf('compare'));
      setTab('dashboard');
    }
  }, [appInfo, tab]);

  function switchTab(next: Tab) {
    setPrevIdx(tabIdx);
    setTab(next);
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
        className="app-header"
        style={{
          WebkitAppRegion: 'drag' as never,
          display: 'flex',
          alignItems: 'center',
          gap: '0.875rem',
          padding: '0 1.25rem',
          height: '56px',
          borderBottom: '1px solid var(--border)',
          background: 'linear-gradient(180deg, rgb(12 17 24 / 0.9), rgb(10 14 20 / 0.72))',
          backdropFilter: 'blur(28px) saturate(150%)',
          boxShadow: '0 1px 0 rgb(255 255 255 / 0.055) inset, 0 14px 36px -30px rgb(0 0 0 / 0.9)',
          flexShrink: 0,
        }}
      >
        {/* macOS traffic lights live at x:16 — leave room */}
        <span style={{ width: 60 }} />

        <div
          className="app-brand"
          style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', marginRight: '0.5rem' }}
        >
          <Logo />
          <span
            className="app-wordmark"
            style={{
              fontWeight: 700,
              fontSize: '0.9375rem',
              letterSpacing: '-0.03em',
              color: 'var(--text)',
            }}
          >
            kokin<span style={{ color: 'var(--accent)' }}>crypto</span>
          </span>
        </div>

        {/* Segmented tab control with a shared sliding indicator */}
        <nav
          className="nav-bar"
          style={{
            display: 'flex',
            gap: '0.125rem',
            padding: '0.25rem',
            borderRadius: '0.75rem',
            background: 'rgb(255 255 255 / 0.045)',
            border: '1px solid var(--border)',
            boxShadow: '0 1px 0 rgb(255 255 255 / 0.05) inset',
            backdropFilter: 'blur(18px) saturate(135%)',
            flex: '1 1 auto',
            minWidth: 0,
            WebkitAppRegion: 'no-drag' as never,
          }}
        >
          {visibleTabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                className="nav-tab"
                data-tour-tab={t.id}
                title={t.label}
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
                      background:
                        'linear-gradient(180deg, rgb(255 255 255 / 0.1), rgb(var(--accent-rgb) / 0.12))',
                      border: '1px solid var(--border-bright)',
                      boxShadow:
                        '0 1px 0 rgb(255 255 255 / 0.12) inset, 0 10px 24px -18px var(--accent-glow)',
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}>
                  <Icon id={t.id} />
                </span>
                <span className="nav-tab-label" style={{ position: 'relative', zIndex: 1 }}>
                  {t.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* right side — settings */}
        <div
          className="header-actions"
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '0.625rem',
            WebkitAppRegion: 'no-drag' as never,
          }}
        >
          {walletsEnabled && (
            <WalletSwitcher onActiveWalletChange={onActiveWalletChange} />
          )}
          <AutoTradeControl key={`auto:${activeWalletId ?? ''}`} />
          <AlertsBell key={`alerts:${activeWalletId ?? ''}`} />
          <button
            data-tour-tab="settings"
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
              background: tab === 'settings' ? 'var(--accent-soft)' : 'rgb(255 255 255 / 0.045)',
              border: `1px solid ${tab === 'settings' ? 'var(--border-bright)' : 'var(--border)'}`,
              color: tab === 'settings' ? 'var(--accent)' : 'var(--text-muted)',
              cursor: 'pointer',
              boxShadow: '0 1px 0 rgb(255 255 255 / 0.05) inset',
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

      {appInfo?.experimental && (
        <div
          style={{
            flexShrink: 0,
            padding: '0.48rem 1.25rem',
            borderBottom: '1px solid rgba(250, 204, 21, 0.32)',
            background: 'linear-gradient(90deg, rgba(250,204,21,0.16), rgba(34,197,94,0.08))',
            color: '#fef3c7',
            fontSize: '0.72rem',
            fontWeight: 800,
            letterSpacing: '0',
            textAlign: 'center',
          }}
        >
          kokincrypto Lab {appInfo.version} · {appInfo.revision} · built {appInfo.builtAt} -
          EXPERIMENTAL PAPER ONLY - separate research database - live trading disabled
        </div>
      )}

      {appInfo?.justMigratedToMainWallet && !migrationBannerDismissed && (
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.7rem',
            padding: '0.48rem 1.25rem',
            borderBottom: '1px solid var(--border-bright)',
            background: 'var(--accent-soft)',
            color: 'var(--text)',
            fontSize: '0.74rem',
            textAlign: 'center',
          }}
        >
          <span>
            Your existing data is now organized as <strong>Main Wallet</strong> — nothing moved, and
            you can add more named wallets from the switcher above.
          </span>
          <button
            onClick={() => setMigrationBannerDismissed(true)}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              borderRadius: '0.4rem',
              padding: '0.15rem 0.55rem',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: '0.68rem',
              flexShrink: 0,
            }}
          >
            Got it
          </button>
        </div>
      )}

      {/* ── Main content ── */}
      <main style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            className="app-content"
            key={`${activeWalletId ?? ''}:${tab}`}
            custom={direction}
            variants={tabVariants}
            initial="enter"
            animate="center"
            exit="exit"
            style={{ height: '100%', overflow: 'auto', padding: 'var(--app-content-padding)' }}
          >
            {walletsEnabled && walletSpecificTabs.has(tab) && (
              <WalletPageSelector
                activeWalletId={activeWalletId}
                onWalletSwitch={onActiveWalletChange}
              />
            )}
            {tab === 'dashboard' && (
              <DashboardPanel
                onGoToPortfolio={() => {
                  switchTab('portfolio');
                }}
                onGoToBot={() => {
                  switchTab('bot');
                }}
                onWalletSwitch={(id) => {
                  if (id === activeWalletId) return;
                  void window.kokincrypto.switchWalletProfile(id).then((record) => {
                    if (record) onActiveWalletChange(id);
                  });
                }}
              />
            )}
            {tab === 'portfolio' && <PortfolioPanel />}
            {tab === 'allocation' && (
              <AllocationPanel
                onGoToPortfolio={() => {
                  switchTab('portfolio');
                }}
              />
            )}
            {tab === 'tax' && <TaxPanel />}
            {tab === 'performance' && <PerformancePanel />}
            {tab === 'markets' && <MarketsPanel onOpenChart={openChart} />}
            {tab === 'charts' && <ChartsPanel initialCoinId={chartCoin} />}
            {tab === 'longterm' && <LongTermPanel />}
            {tab === 'paper' && <PaperWalletPanel />}
            {tab === 'bot' && <BotPanel />}
            {tab === 'lab' && labEnabled && <SimulationLabPanel />}
            {tab === 'recommend' && <RecommendationsPanel />}
            {tab === 'social' && <SocialPanel />}
            {tab === 'watch' && <WatchlistPanel />}
            {tab === 'alerts' && <AlertsPanel />}
            {tab === 'compare' && walletsEnabled && <ComparePanel />}
            {tab === 'settings' && (
              <SettingsPanel
                onActiveWalletChange={onActiveWalletChange}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>
      <Advisor key={`advisor:${activeWalletId ?? ''}`} tab={tab} onNavigate={switchTab} />
    </div>
  );
}
