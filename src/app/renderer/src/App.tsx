import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AnalyzePanel } from './components/AnalyzePanel';
import { FeedPanel } from './components/FeedPanel';

type Tab = 'analyze' | 'feed' | 'charts';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'analyze', label: 'Analyze', icon: '⬡' },
  { id: 'feed',    label: 'Live Feed', icon: '◉' },
  { id: 'charts',  label: 'Charts', icon: '▲' },
];

const tabVariants = {
  enter: (dir: number) => ({ x: dir * 24, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] as number[] } },
  exit:  (dir: number) => ({ x: dir * -24, opacity: 0, transition: { duration: 0.16, ease: [0.32, 0.72, 0, 1] as number[] } }),
};

export function App() {
  const [tab, setTab] = useState<Tab>('analyze');
  const [prevIdx, setPrevIdx] = useState(0);
  const tabIdx = TABS.findIndex((t) => t.id === tab);
  const direction = tabIdx > prevIdx ? 1 : -1;

  function switchTab(next: Tab) {
    setPrevIdx(tabIdx);
    setTab(next);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', position: 'relative', zIndex: 1 }}>
      {/* ── Titlebar / Nav ── */}
      <header style={{
        WebkitAppRegion: 'drag' as never,
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '0 1.5rem',
        height: '52px',
        borderBottom: '1px solid var(--border)',
        background: 'rgba(6,14,7,0.85)',
        backdropFilter: 'blur(20px)',
        flexShrink: 0,
      }}>
        {/* macOS traffic lights live at x:16 y:16 so leave 80px */}
        <span style={{ width: 72 }} />

        {/* Logo */}
        <span style={{
          fontWeight: 700,
          fontSize: '0.875rem',
          letterSpacing: '-0.02em',
          color: 'var(--accent)',
          marginRight: '1.5rem',
        }}>
          PumpDeck
        </span>

        {/* Tabs */}
        <nav style={{
          display: 'flex',
          gap: '0.25rem',
          WebkitAppRegion: 'no-drag' as never,
        }}>
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                style={{
                  background: active ? 'rgba(16,185,129,0.12)' : 'transparent',
                  border: active ? '1px solid var(--border-bright)' : '1px solid transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                  borderRadius: '0.625rem',
                  padding: '0.3rem 0.875rem',
                  fontSize: '0.8125rem',
                  fontWeight: active ? 600 : 400,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  transition: 'all 180ms cubic-bezier(0.32,0.72,0,1)',
                }}
              >
                <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>{t.icon}</span>
                {t.label}
              </button>
            );
          })}
        </nav>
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
            style={{ height: '100%', overflow: 'auto', padding: '1.5rem' }}
          >
            {tab === 'analyze' && <AnalyzePanel />}
            {tab === 'feed'    && <FeedPanel />}
            {tab === 'charts'  && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                  Select a token in the Feed to view its chart.
                </p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
