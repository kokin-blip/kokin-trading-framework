import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RiskBadge } from './RiskBadge';
import { RiskChecks } from './RiskChecks';
import { PriceChart } from './PriceChart';
import { SignalList } from './SignalList';
import type { AppPipelineEvent, FeedStatus } from '../../../ipc-types';

function truncate(s: string): string {
  return s.length > 20 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

function timeLabel(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function FeedItem({ event, selected, onClick }: {
  event: AppPipelineEvent;
  selected: boolean;
  onClick: () => void;
}) {
  const { snapshot: s, report: r, deployer, processingMs } = event;
  const badChecks = r.checks.filter((c) => c.status === 'fail' || c.status === 'warn');

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
      onClick={onClick}
      style={{
        padding: '1rem 1.25rem',
        borderRadius: '1rem',
        background: selected ? 'var(--surface-2)' : 'var(--surface)',
        border: `1px solid ${selected ? 'var(--border-bright)' : 'var(--border)'}`,
        cursor: 'pointer',
        transition: 'all 180ms cubic-bezier(0.32,0.72,0,1)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.625rem',
      }}
    >
      {/* Row 1: badge + name + time */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <RiskBadge tier={r.tier} score={r.score} size="sm" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--text)' }}>
            {s.symbol || '???'}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem', marginLeft: '0.5rem' }}>
            {s.name || 'Unknown token'}
          </span>
        </div>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', flexShrink: 0 }}>
          {timeLabel(s.observedAt)} · {processingMs}ms
        </span>
      </div>

      {/* Row 2: mint + market data */}
      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
          {truncate(s.mint)}
        </span>
        {s.marketCapSol !== null && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            MC {s.marketCapSol.toFixed(1)} SOL
          </span>
        )}
        {s.liquiditySol !== null && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Liq {s.liquiditySol.toFixed(1)} SOL
          </span>
        )}
      </div>

      {/* Row 3: failed checks (compact) */}
      {badChecks.length > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {badChecks.map((c) => (
            <span key={c.id} style={{
              fontSize: '0.7rem',
              color: c.status === 'fail' ? 'var(--tier-high)' : 'var(--tier-medium)',
              background: c.status === 'fail' ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)',
              border: `1px solid ${c.status === 'fail' ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.2)'}`,
              borderRadius: '0.375rem',
              padding: '0.1rem 0.4rem',
            }}>
              {c.status === 'fail' ? '✗' : '!'} {c.label}
            </span>
          ))}
        </div>
      )}

      {/* Row 4: deployer repeat warning */}
      {deployer.wallet && deployer.tokensLaunched > 1 && (
        <div style={{
          fontSize: '0.7rem',
          color: deployer.knownRugs > 0 ? 'var(--tier-high)' : 'var(--text-muted)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.375rem',
        }}>
          <span>{deployer.knownRugs > 0 ? '⚠' : '↺'}</span>
          Deployer: {deployer.tokensLaunched} launches
          {deployer.knownRugs > 0 && `, ${deployer.knownRugs} rugs`}
        </div>
      )}
    </motion.div>
  );
}

function StatusPill({ status }: { status: FeedStatus }) {
  const isOn = status === 'connected';
  const isConnecting = status === 'connecting';
  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.4rem',
      background: isOn ? 'rgba(16,185,129,0.10)' : 'rgba(100,116,139,0.10)',
      color: isOn ? 'var(--accent)' : 'var(--text-muted)',
      border: `1px solid ${isOn ? 'var(--border-bright)' : 'var(--border)'}`,
      borderRadius: '9999px',
      fontSize: '0.75rem',
      fontWeight: 500,
      padding: '0.25rem 0.75rem',
    }}>
      <span style={{
        width: '6px', height: '6px', borderRadius: '50%',
        background: isOn ? 'var(--accent)' : isConnecting ? 'var(--tier-medium)' : '#64748b',
        boxShadow: isOn ? '0 0 6px var(--accent)' : undefined,
        animation: isConnecting ? 'pulse-red 1s ease-in-out infinite' : undefined,
      }} />
      {isOn ? 'Live' : isConnecting ? 'Connecting…' : 'Offline'}
    </span>
  );
}

export function FeedPanel() {
  const [events, setEvents] = useState<AppPipelineEvent[]>([]);
  const [status, setStatus] = useState<FeedStatus>('disconnected');
  const [selected, setSelected] = useState<AppPipelineEvent | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Subscribe to feed. This panel unmounts on tab switch, so on every mount we
  // re-seed both the buffered events and the *current* status — otherwise the
  // pill would reset to "Offline" while the feed keeps streaming in the background.
  useEffect(() => {
    void window.pumpdeck.getRecentEvents(100).then(setEvents);
    void window.pumpdeck.getFeedStatus().then(setStatus);

    const unsub1 = window.pumpdeck.onFeedEvent((event) => {
      setEvents((prev) => {
        const next = [event, ...prev].slice(0, 200);
        return next;
      });
    });
    const unsub2 = window.pumpdeck.onFeedStatus(setStatus);
    return () => { unsub1(); unsub2(); };
  }, []);

  const handleSelect = useCallback((event: AppPipelineEvent) => {
    setSelected((prev) => prev?.snapshot.mint === event.snapshot.mint ? null : event);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', height: '100%', maxWidth: '1200px', margin: '0 auto' }}>
      {/* ── Header ── */}
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Live Feed</p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Every launch, scored in real time.
        </h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: selected ? '1fr 420px' : '1fr', gap: '1.25rem', flex: 1, minHeight: 0 }}>
      {/* ── Feed column ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', minWidth: 0 }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <StatusPill status={status} />
          {status === 'disconnected' || status === 'stopping' ? (
            <button className="btn-ghost" onClick={() => void window.pumpdeck.startFeed()}>
              Start feed
            </button>
          ) : (
            <button className="btn-ghost" onClick={() => void window.pumpdeck.stopFeed()}>
              Stop
            </button>
          )}
          {events.length > 0 && (
            <span style={{ marginLeft: 'auto', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
              {events.length} token{events.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* List */}
        <div
          ref={listRef}
          style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
        >
          <AnimatePresence initial={false}>
            {events.length === 0 ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center',
                  justifyContent: 'center', gap: '0.875rem', padding: '4rem',
                  color: 'var(--text-dim)', fontSize: '0.875rem', textAlign: 'center',
                }}
              >
                <div style={{ width: 56, height: 56, borderRadius: '1rem', display: 'grid', placeItems: 'center', background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-card)' }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12h3.5l2-6 3.5 12 2.5-9 1.8 3H21" />
                  </svg>
                </div>
                {status === 'disconnected' ? 'Start the feed to watch live launches.' : 'Waiting for new tokens…'}
              </motion.div>
            ) : (
              events.map((evt) => (
                <FeedItem
                  key={`${evt.snapshot.mint}-${evt.snapshot.observedAt}`}
                  event={evt}
                  selected={selected?.snapshot.mint === evt.snapshot.mint}
                  onClick={() => handleSelect(evt)}
                />
              ))
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* ── Detail panel ── */}
      <AnimatePresence>
        {selected && (
          <motion.div
            key={selected.snapshot.mint}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0, transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] } }}
            exit={{ opacity: 0, x: 20, transition: { duration: 0.16 } }}
            className="glass-card"
            style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem', overflowY: 'auto' }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, letterSpacing: '-0.02em' }}>
                  {selected.snapshot.symbol || '???'}
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: '0.375rem' }}>
                    {selected.snapshot.name}
                  </span>
                </h3>
                <p style={{ margin: '0.125rem 0 0', fontSize: '0.7rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                  {selected.snapshot.mint}
                </p>
              </div>
              <RiskBadge tier={selected.report.tier} score={selected.report.score} />
            </div>

            {/* Price chart */}
            <PriceChart mint={selected.snapshot.mint} />

            {/* Signals */}
            {selected.signals.length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  Signals
                </h4>
                <SignalList signals={selected.signals} />
              </div>
            )}

            {/* Risk checks */}
            <div>
              <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                Risk Checks
              </h4>
              <RiskChecks checks={selected.report.checks} />
            </div>

            {/* Sources */}
            <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-dim)' }}>
              Sources: {selected.report.sources.join(', ')} · {selected.processingMs}ms
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}
