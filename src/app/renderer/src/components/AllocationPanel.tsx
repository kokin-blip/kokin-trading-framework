import { useState, useEffect, useMemo } from 'react';
import type { AllocationView, AllocationSlice, AllocationMethod } from '../../../ipc-types';
import { estimatePlanCosts } from '../../../../core/execution';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number | null, dp = 0): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(2);
  return `${n < 0 ? '−' : ''}$${s}`;
}

const control: React.CSSProperties = {
  background: 'var(--surface-2)',
  border: '1px solid var(--border)',
  borderRadius: '0.5rem',
  color: 'var(--text)',
  padding: '0.35rem 0.5rem',
  fontSize: '0.8rem',
  fontFamily: 'inherit',
  width: 78,
  textAlign: 'right',
};

function TargetsEditor({
  slices,
  band,
  onSaved,
}: {
  slices: AllocationSlice[];
  band: number;
  onSaved: (v: AllocationView) => void;
}) {
  // Local editable target percentages, keyed by asset id (seeded from the view).
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      slices.map((s) => [
        s.asset.id,
        s.targetWeight !== null ? (s.targetWeight * 100).toFixed(1) : '',
      ]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const sum = useMemo(
    () => Object.values(draft).reduce((a, v) => a + (Number(v) || 0), 0),
    [draft],
  );
  const canSave = Math.abs(sum - 100) <= 1 || sum === 0;

  function distributeEvenly() {
    const each = (100 / slices.length).toFixed(1);
    setDraft(Object.fromEntries(slices.map((s) => [s.asset.id, each])));
    setNote('Equal weight applied — tweak as you like, then save.');
  }

  async function suggest(method?: AllocationMethod) {
    const s = await window.kokincrypto.getSuggestedTargets(method);
    const byId = new Map(s.targets.map((t) => [t.assetId, t.weight]));
    setDraft(
      Object.fromEntries(
        slices.map((sl) => [sl.asset.id, ((byId.get(sl.asset.id) ?? 0) * 100).toFixed(1)]),
      ),
    );
    const label: Record<AllocationMethod, string> = {
      market_cap: 'market-cap weighted (mirror the market)',
      equal_weight: 'equal weight',
      inverse_vol: 'inverse-volatility risk parity (calmer assets carry more)',
      hrp: 'Hierarchical Risk Parity (risk split across correlation clusters)',
    };
    const base = `Suggested: ${label[s.method]}. Review and save.`;
    setNote(
      s.fellBack
        ? `Not enough shared price history for that risk method yet — fell back to ${label[s.method]}. Review and save.`
        : base,
    );
  }

  async function save() {
    setSaving(true);
    const targets = Object.entries(draft)
      .map(([assetId, v]) => ({ assetId, weight: (Number(v) || 0) / 100 }))
      .filter((t) => t.weight > 0);
    const v = await window.kokincrypto.saveAllocationTargets(targets);
    setSaving(false);
    onSaved(v);
  }

  return (
    <div className="glass-card" style={{ padding: '0.5rem 0.25rem', overflowX: 'auto' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.4fr 6rem 5rem 6rem 5rem',
          gap: '0.5rem',
          padding: '0.4rem 0.9rem',
          fontSize: '0.62rem',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: 'var(--text-dim)',
          minWidth: 620,
        }}
      >
        <span>Asset</span>
        <span style={{ textAlign: 'right' }}>Value</span>
        <span style={{ textAlign: 'right' }}>Actual</span>
        <span style={{ textAlign: 'right' }}>
          Target
          <InfoHint id="target" />
        </span>
        <span style={{ textAlign: 'right' }}>
          Drift
          <InfoHint id="drift" />
        </span>
      </div>
      {slices.map((s) => {
        const flagged = s.driftPct !== null && Math.abs(s.driftPct) >= band;
        return (
          <div
            key={s.asset.id}
            style={{
              display: 'grid',
              gridTemplateColumns: '1.4fr 6rem 5rem 6rem 5rem',
              gap: '0.5rem',
              alignItems: 'center',
              padding: '0.5rem 0.9rem',
              borderTop: '1px solid var(--border)',
              fontSize: '0.8rem',
              minWidth: 620,
            }}
          >
            <strong>{s.asset.symbol}</strong>
            <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
              {fmtUsd(s.valueUsd)}
            </span>
            <span style={{ textAlign: 'right' }}>{(s.actualWeight * 100).toFixed(1)}%</span>
            <span style={{ textAlign: 'right' }}>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={draft[s.asset.id] ?? ''}
                placeholder="0"
                onChange={(e) => {
                  setDraft((d) => ({ ...d, [s.asset.id]: e.target.value }));
                }}
                style={control}
              />
            </span>
            <span
              style={{
                textAlign: 'right',
                fontWeight: 600,
                color: flagged ? 'var(--tier-medium)' : 'var(--text-dim)',
              }}
            >
              {s.driftPct === null
                ? '—'
                : `${s.driftPct >= 0 ? '+' : ''}${s.driftPct.toFixed(1)}pp`}
            </span>
          </div>
        );
      })}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          padding: '0.7rem 0.9rem 0.4rem',
          borderTop: '1px solid var(--border)',
          minWidth: 620,
        }}
      >
        <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', flex: '1 1 260px' }}>
          Targets sum to{' '}
          <strong style={{ color: canSave ? 'var(--tier-low)' : 'var(--tier-high)' }}>
            {sum.toFixed(1)}%
          </strong>{' '}
          {sum === 0 ? '(saving clears targets)' : '(must total 100%)'}
          {note && (
            <span style={{ display: 'block', marginTop: '0.2rem', color: 'var(--accent)' }}>
              {note}
            </span>
          )}
        </span>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <InfoHint id="suggestMix" align="right" />
          {(
            [
              ['market_cap', '✦ Market cap', 'Cap-weighted — mirror the market.'],
              ['inverse_vol', '⚖ Risk parity', 'Inverse-volatility: calmer assets carry more of the book.'],
              ['hrp', '◇ HRP', 'Hierarchical Risk Parity: split risk across correlation clusters (best for correlated majors).'],
            ] as [AllocationMethod, string, string][]
          ).map(([m, label, title]) => (
            <button
              key={m}
              title={title}
              onClick={() => void suggest(m)}
              style={{
                background: 'var(--accent-soft)',
                border: '1px solid var(--border-bright)',
                borderRadius: '0.5rem',
                color: 'var(--accent)',
                cursor: 'pointer',
                fontSize: '0.72rem',
                fontWeight: 600,
                padding: '0.3rem 0.6rem',
              }}
            >
              {label}
            </button>
          ))}
          <button
            onClick={distributeEvenly}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: '0.5rem',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: '0.72rem',
              padding: '0.3rem 0.6rem',
            }}
          >
            Distribute evenly
          </button>
          <button
            className="btn-primary"
            disabled={!canSave || saving}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save targets'}
          </button>
        </div>
      </div>
    </div>
  );
}

function RebalancePlanCard({ view }: { view: AllocationView }) {
  const { plan, policy } = view;
  const hasTargets = policy.targets.length > 0;
  const costEstimate = estimatePlanCosts(plan.trades);
  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span className="eyebrow">
          Rebalance plan
          <InfoHint id="estimateOnly" align="right" />
        </span>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          band ±{policy.rebalanceBandPct}pp · estimate only — nothing is executed
          <InfoHint id="rebalanceBand" align="right" />
        </span>
      </div>
      {!hasTargets ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          Set target weights above to see a rebalance plan.
        </p>
      ) : plan.trades.length === 0 ? (
        <p style={{ margin: '0.75rem 0 0', fontSize: '0.8rem', color: 'var(--tier-low)' }}>
          On target — every holding is within the ±{policy.rebalanceBandPct}pp band.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.9rem' }}>
          {plan.trades.map((t) => (
            <div
              key={t.asset.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '3.2rem 1fr auto',
                gap: '0.6rem',
                alignItems: 'center',
                fontSize: '0.8rem',
              }}
            >
              <span
                style={{
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  textAlign: 'center',
                  borderRadius: '0.4rem',
                  padding: '0.15rem 0',
                  color: t.side === 'buy' ? 'var(--tier-low)' : 'var(--tier-high)',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                }}
              >
                {t.side}
              </span>
              <span style={{ minWidth: 0 }}>
                <strong>{t.asset.symbol}</strong>{' '}
                <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>{t.reason}</span>
              </span>
              <span style={{ textAlign: 'right', fontWeight: 600 }}>
                {fmtUsd(t.amountUsd)}
                <span style={{ color: 'var(--text-dim)', fontSize: '0.66rem' }}>
                  {' '}
                  · {t.estimatedQty.toLocaleString('en-US', { maximumFractionDigits: 6 })}
                </span>
              </span>
            </div>
          ))}
          <div
            style={{
              display: 'flex',
              gap: '1.5rem',
              flexWrap: 'wrap',
              paddingTop: '0.6rem',
              borderTop: '1px solid var(--border)',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
            }}
          >
            <span>
              Turnover <strong style={{ color: 'var(--text)' }}>{fmtUsd(plan.turnoverUsd)}</strong>
            </span>
            <span>
              Max drift{' '}
              <strong style={{ color: 'var(--text)' }}>{plan.maxDriftPct.toFixed(1)}pp</strong>
            </span>
            <span>
              Est. cost{' '}
              <strong style={{ color: 'var(--text)' }}>
                {fmtUsd(costEstimate.totalCostUsd, 2)}
              </strong>{' '}
              <span style={{ color: 'var(--text-dim)' }}>
                ({costEstimate.costPctOfTurnover.toFixed(2)}%)
              </span>
            </span>
          </div>
          {costEstimate.warnings.length > 0 && (
            <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--tier-medium)' }}>
              {costEstimate.warnings[0]}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function AllocationPanel({ onGoToPortfolio }: { onGoToPortfolio: () => void }) {
  const [view, setView] = useState<AllocationView | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.kokincrypto.getAllocationView().then((v) => {
        if (alive) setView(v);
      });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const slices = view?.allocation.slices ?? [];
  const targetEditorKey = useMemo(() => {
    if (!view) return 'loading';
    const targets = view.policy.targets
      .map((t) => `${t.assetId}:${t.weight}`)
      .sort()
      .join('|');
    const assets = slices.map((s) => s.asset.id).sort().join('|');
    return `${view.policy.rebalanceBandPct}:${targets}:${assets}`;
  }, [slices, view]);

  return (
    <div
      style={{
        maxWidth: '1000px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.1rem',
      }}
    >
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Allocation
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          Set your target mix.
        </h1>
      </div>

      {view !== null && slices.length === 0 ? (
        <div
          className="glass-card"
          style={{
            padding: '2.5rem 2rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
            alignItems: 'center',
          }}
        >
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            No holdings to allocate yet — add some to set targets and see drift.
          </p>
          <button className="btn-primary" onClick={onGoToPortfolio}>
            Go to Portfolio
          </button>
        </div>
      ) : view === null ? (
        <div
          className="glass-card"
          style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.85rem' }}
        >
          Loading…
        </div>
      ) : (
        <>
          {/* re-mount the editor when the saved policy changes so drafts re-seed */}
          <TargetsEditor
            key={targetEditorKey}
            slices={slices}
            band={view.policy.rebalanceBandPct}
            onSaved={setView}
          />
          <RebalancePlanCard view={view} />
          <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
            Estimate-only: kokincrypto never executes trades in v1. The rebalance band is set in
            Settings.
          </p>
        </>
      )}
    </div>
  );
}
