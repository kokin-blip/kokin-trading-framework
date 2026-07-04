import { useEffect, useState } from 'react';
import { InfoHint } from './InfoHint';
import type { MetaLabelStudyView } from '../../../ipc-types';

const VERDICT: Record<MetaLabelStudyView['verdict'], { label: string; color: string; bg: string }> = {
  edge: { label: 'EDGE (OOS)', color: 'var(--tier-low)', bg: 'rgba(52,211,153,0.10)' },
  no_edge: { label: 'NO EDGE YET', color: '#fbbf24', bg: 'rgba(251,191,36,0.10)' },
  insufficient_data: { label: 'TOO SHORT', color: 'var(--text-muted)', bg: 'var(--surface-2)' },
};

const FEATURE_LABEL: Record<string, string> = {
  ret_1: '1d return',
  ret_5: '5d return',
  ret_20: '20d return',
  realized_vol_20: '20d volatility',
  rsi_14: 'RSI(14)',
  ma_gap_20: 'gap vs 20d avg',
  ma_gap_50: 'gap vs 50d avg',
};

function pct(n: number | null, dp = 0): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n.toFixed(dp)}%`;
}
function num(n: number | null, dp = 2): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return n.toFixed(dp);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div title={hint} style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
      <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)' }}>{label}</span>
      <span style={{ fontSize: '0.92rem', fontWeight: 650, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
}

/** Horizontal weight bars — which features the model leans on (interpretability). */
function Weights({ weights }: { weights: MetaLabelStudyView['weights'] }) {
  const maxAbs = Math.max(1e-9, ...weights.map((w) => Math.abs(w.weight)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', marginTop: '0.6rem' }}>
      <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)' }}>
        What the model leans on
        <InfoHint id="metaLabelWeights" align="left" />
      </span>
      {weights.map((w) => {
        const frac = Math.abs(w.weight) / maxAbs;
        const positive = w.weight >= 0;
        return (
          <div key={w.name} style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '0.5rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{FEATURE_LABEL[w.name] ?? w.name}</span>
            <div style={{ position: 'relative', height: 8, background: 'var(--surface-2)', borderRadius: 999, border: '1px solid var(--border)' }}>
              <div
                title={`weight ${w.weight.toFixed(3)}`}
                style={{
                  position: 'absolute',
                  left: '50%',
                  width: `${frac * 50}%`,
                  height: '100%',
                  transform: positive ? 'none' : 'translateX(-100%)',
                  background: positive ? 'var(--tier-low)' : 'var(--tier-high)',
                  opacity: 0.8,
                  borderRadius: 999,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MetaLabelCard() {
  const [view, setView] = useState<MetaLabelStudyView | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void window.kokincrypto.getMetaLabelStudy().then((v) => {
      if (alive) {
        setView(v);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const v = view ? VERDICT[view.verdict] : null;

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <span className="eyebrow">
        Supervised meta-label · purged cross-validation
        <InfoHint id="metaLabel" />
      </span>

      {loading ? (
        <p style={{ margin: '0.9rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Training the model over daily history with purged/embargoed folds…
        </p>
      ) : !view || !v ? (
        <p style={{ margin: '0.9rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>Study unavailable.</p>
      ) : (
        <>
          <div style={{ marginTop: '0.7rem', padding: '0.7rem 0.85rem', borderRadius: '0.6rem', background: v.bg, border: `1px solid ${v.color}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.58rem', fontWeight: 750, letterSpacing: '0.05em', color: v.color, border: `1px solid ${v.color}`, borderRadius: '0.4rem', padding: '0.1rem 0.4rem' }}>
                {v.label}
              </span>
              <span style={{ marginLeft: 'auto', fontSize: '0.64rem', color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums' }}>
                AUC {num(view.aucOos)} · {view.samples} samples · {view.folds} folds
              </span>
            </div>
            <p style={{ margin: '0.45rem 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{view.note}</p>
          </div>

          {view.verdict !== 'insufficient_data' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))', gap: '0.75rem', marginTop: '0.8rem' }}>
                <Stat label="AUC (OOS)" value={num(view.aucOos)} hint="0.50 = coin-flip; higher = the model ranks winners above losers out-of-sample." />
                <Stat label="Precision" value={view.precisionOos === null ? '—' : pct(view.precisionOos * 100)} hint="Of the entries the model flagged to take, how many paid off." />
                <Stat label="Base rate" value={pct(view.baseRatePct)} hint="How often an entry paid off regardless — the bar to beat." />
                <Stat label="Uplift" value={view.upliftPp === null ? '—' : `${view.upliftPp >= 0 ? '+' : ''}${view.upliftPp.toFixed(1)}pp`} hint="Precision minus base rate — the model's edge over 'always take'." />
              </div>
              <Weights weights={view.weights} />
            </>
          )}

          <p style={{ margin: '0.7rem 0 0', fontSize: '0.64rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Triple-barrier labels + a small logistic model, scored only on purged/embargoed held-out folds (no leakage). Meta-labeling
            predicts whether a long entry pays off — never a standalone trigger. Free daily data; not financial advice; past ≠ future.
          </p>
        </>
      )}
    </div>
  );
}
