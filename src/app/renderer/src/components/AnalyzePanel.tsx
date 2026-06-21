import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RiskBadge } from './RiskBadge';
import { RiskChecks } from './RiskChecks';
import { SignalList } from './SignalList';
import type { AnalyzeResult } from '../../../ipc-types';

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.125rem' }}>
      <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {label}
      </span>
      <span style={{
        fontSize: '0.8125rem',
        color: value ? 'var(--text)' : 'var(--text-muted)',
        fontFamily: value?.startsWith('0x') || value?.match(/^[A-Za-z0-9]{32,}$/) ? 'monospace' : undefined,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}>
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

export function AnalyzePanel() {
  const [mint, setMint] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);

  async function handleAnalyze() {
    const m = mint.trim();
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

  const { snapshot: s, report: r } = result ?? {};

  return (
    <div style={{ maxWidth: '860px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* ── Input row ── */}
      <div className="glass-card" style={{ padding: '1.25rem 1.5rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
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
              <div>
                <h2 style={{ margin: 0, fontSize: '1.375rem', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--text)' }}>
                  {s.symbol || '???'}{' '}
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>— {s.name || 'Unknown'}</span>
                </h2>
                <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                  {s.mint}
                </p>
              </div>
              <RiskBadge tier={r.tier} score={r.score} size="lg" />
            </div>

            {/* Two-column: token info + risk checks */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem' }}>
              {/* Token card */}
              <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h3 style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  Token
                </h3>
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
              <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                    Risk Report
                  </h3>
                  <RiskBadge tier={r.tier} score={r.score} size="sm" />
                </div>
                <RiskChecks checks={r.checks} />
                <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  Sources: {r.sources.join(', ')}
                </p>
              </div>
            </div>

            {/* Signals */}
            <div className="glass-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                Decision Signals
              </h3>
              <SignalList signals={result.signals} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
