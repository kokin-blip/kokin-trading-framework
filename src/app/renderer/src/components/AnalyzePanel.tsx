import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RiskBadge } from './RiskBadge';
import { RiskChecks } from './RiskChecks';
import { SignalList } from './SignalList';
import type { AnalyzeResult } from '../../../ipc-types';

function Field({ label, value }: { label: string; value: string | null }) {
  const isMono = Boolean(value && (value.startsWith('0x') || /^[A-Za-z0-9]{32,}$/.test(value)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
      <span className="eyebrow">{label}</span>
      <span
        className={isMono ? 'mono' : undefined}
        style={{
          fontSize: '0.8125rem',
          color: value ? 'var(--text)' : 'var(--text-dim)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value ?? '—'}
      </span>
    </div>
  );
}

function SkeletonCard({ lines = 4 }: { lines?: number }) {
  return (
    <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height: '1rem', width: i === 0 ? '40%' : `${70 + (i % 3) * 10}%` }} />
      ))}
    </div>
  );
}

function truncate(s: string, n = 12): string {
  return s.length > n * 2 + 3 ? `${s.slice(0, n)}…${s.slice(-6)}` : s;
}

export function AnalyzePanel({ initialMint }: { initialMint?: string }) {
  const [mint, setMint] = useState(initialMint ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);

  async function runAnalyze(target: string) {
    const m = target.trim();
    if (!m) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await window.pumpdeck.analyze(m);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function handleAnalyze() {
    void runAnalyze(mint);
  }

  // Auto-run when deep-linked from the dashboard with a mint to vet.
  useEffect(() => {
    if (initialMint && initialMint.trim()) {
      setMint(initialMint);
      void runAnalyze(initialMint);
    }
  }, [initialMint]);

  const { snapshot: s, report: r } = result ?? {};

  return (
    <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* ── Header ── */}
      <div className="fade-up" style={{ marginBottom: '0.25rem' }}>
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>Contract Analyzer</p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Vet any token before you touch it.
        </h1>
        <p style={{ margin: '0.5rem 0 0', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
          Paste a mint address for an on-chain risk report — authorities, liquidity, holders, deployer history.
        </p>
      </div>

      {/* ── Input row ── */}
      <div className="glass-card" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.625rem', alignItems: 'center' }}>
          <input
            type="text"
            placeholder="Paste mint address…"
            value={mint}
            onChange={(e) => { setMint(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void handleAnalyze(); }}
            style={{ flex: 1 }}
          />
          <button
            className="btn-primary"
            onClick={() => void handleAnalyze()}
            disabled={loading || !mint.trim()}
          >
            {loading ? 'Analyzing…' : 'Analyze'}
          </button>
        </div>
        {error && (
          <p style={{ marginTop: '0.75rem', color: 'var(--tier-high)', fontSize: '0.8125rem', marginBottom: 0 }}>
            {error}
          </p>
        )}
        {result?.warnings.map((w, i) => (
          <p key={i} style={{ marginTop: '0.5rem', color: 'var(--tier-medium)', fontSize: '0.75rem', marginBottom: 0 }}>
            ⚠ {w}
          </p>
        ))}
      </div>

      {/* ── Loading skeleton ── */}
      <AnimatePresence>
        {loading && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}
          >
            <SkeletonCard lines={6} />
            <SkeletonCard lines={6} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Result cards ── */}
      <AnimatePresence>
        {result && s && r && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: [0.32, 0.72, 0, 1] } }}
            style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}
          >
            {/* Token header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ minWidth: 0 }}>
                <h2 className="display" style={{ margin: 0, fontSize: '1.5rem' }}>
                  {s.symbol || '???'}{' '}
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400, WebkitTextFillColor: 'var(--text-muted)' }}>— {s.name || 'Unknown'}</span>
                </h2>
                <p className="mono" style={{ margin: '0.25rem 0 0', fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  {s.mint}
                </p>
              </div>
              <div style={{ marginLeft: 'auto' }}><RiskBadge tier={r.tier} score={r.score} size="lg" countUp /></div>
            </div>

            {/* Two-column: token info + risk checks */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
              {/* Token card */}
              <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>
                <h3 className="section-title">Token</h3>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.875rem' }}>
                  <Field label="Price (SOL)" value={s.priceSol !== null ? String(s.priceSol) : null} />
                  <Field label="Market Cap" value={s.marketCapSol !== null ? `${s.marketCapSol} SOL` : null} />
                  <Field label="Liquidity" value={s.liquiditySol !== null ? `${s.liquiditySol} SOL` : null} />
                  <Field label="Supply" value={s.totalSupply} />
                  <Field label="Mint Authority" value={s.mintAuthority ?? 'revoked ✓'} />
                  <Field label="Freeze Authority" value={s.freezeAuthority ?? 'revoked ✓'} />
                  <Field label="Program" value={s.tokenProgram} />
                  <Field label="Extensions" value={s.riskyExtensions.length > 0 ? s.riskyExtensions.join(', ') : 'none'} />
                </div>
                {s.deployerWallet && (
                  <Field label="Deployer" value={truncate(s.deployerWallet, 10)} />
                )}
              </div>

              {/* Risk card */}
              <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h3 className="section-title">Risk Report</h3>
                  <RiskBadge tier={r.tier} score={r.score} size="sm" />
                </div>
                <RiskChecks checks={r.checks} />
                <p className="eyebrow" style={{ margin: 0, letterSpacing: '0.06em' }}>
                  Sources · {r.sources.join(', ')}
                </p>
              </div>
            </div>

            {/* Signals */}
            <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <h3 className="section-title">Decision Signals</h3>
              <SignalList signals={result.signals} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
