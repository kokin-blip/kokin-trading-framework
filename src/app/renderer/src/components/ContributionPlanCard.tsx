import { useEffect, useState } from 'react';
import { InfoHint } from './InfoHint';
import type { ContributionCadence, ContributionPlanView } from '../../../ipc-types';

const CADENCES: { key: ContributionCadence; label: string }[] = [
  { key: 'weekly', label: 'Weekly' },
  { key: 'biweekly', label: 'Every 2 weeks' },
  { key: 'monthly', label: 'Monthly' },
];

function usd(n: number): string {
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/**
 * "Grow" — the contribution planner. For small accounts this is the honest
 * profitability feature: plan regular contributions that don't drown in fees
 * (batching) and that rebalance the book for free (drift-correcting buys).
 * Planning + estimates only; nothing here places orders.
 */
export function ContributionPlanCard() {
  const [budget, setBudget] = useState(25);
  const [cadence, setCadence] = useState<ContributionCadence>('weekly');
  const [view, setView] = useState<ContributionPlanView | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      void window.kokincrypto.getContributionPlan(budget, cadence).then((v) => {
        if (alive) {
          setView(v);
          setLoading(false);
        }
      });
    }, 400); // debounce typing
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [budget, cadence]);

  const plan = view?.plan ?? null;
  const label: React.CSSProperties = { fontSize: '0.62rem', fontWeight: 650, color: 'var(--text-muted)' };
  const cellHead: React.CSSProperties = { fontSize: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)', textAlign: 'right' };
  const cell: React.CSSProperties = { fontSize: '0.76rem', textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

  return (
    <div className="glass-card" style={{ padding: '1.1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
        <span className="eyebrow">Grow · contribution planner</span>
        <InfoHint id="contributionPlan" />
      </div>

      <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.7rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={label}>I can add</span>
          <input
            type="number"
            min={1}
            step={5}
            value={budget}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) setBudget(v);
            }}
            style={{ width: 90, textAlign: 'right', background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.3rem 0.5rem', fontFamily: 'inherit', fontSize: '0.8rem' }}
          />
          <span style={label}>USD</span>
        </div>
        <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: '0.5rem', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          {CADENCES.map((c) => (
            <button
              key={c.key}
              onClick={() => setCadence(c.key)}
              style={{
                background: cadence === c.key ? 'var(--accent-soft)' : 'transparent',
                color: cadence === c.key ? 'var(--accent)' : 'var(--text-muted)',
                border: 'none',
                borderRadius: '0.4rem',
                padding: '0.2rem 0.55rem',
                fontSize: '0.68rem',
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !plan ? (
        <p style={{ margin: '0.8rem 0 0', fontSize: '0.75rem', color: 'var(--text-dim)' }}>Planning…</p>
      ) : !plan ? (
        <p style={{ margin: '0.8rem 0 0', fontSize: '0.75rem', color: 'var(--text-dim)' }}>
          {view?.basedOn === 'none'
            ? 'Add holdings or set allocation targets first — the planner needs a mix to buy toward.'
            : 'Enter a positive amount to plan contributions.'}
        </p>
      ) : (
        <>
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            {plan.batchingNote}{' '}
            Each buy goes to whatever you’re most underweight, so <strong>new money rebalances you for free — no taxable sells</strong>.
            Estimated cost ≈ {usd(plan.estAnnualCostUsd)}/yr ({plan.estAnnualCostPct.toFixed(2)}% of contributions).
          </p>

          <div style={{ marginTop: '0.7rem', display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {plan.upcomingBuys.slice(0, 6).map((b, i) => (
              <span
                key={i}
                style={{ fontSize: '0.68rem', fontVariantNumeric: 'tabular-nums', padding: '0.25rem 0.5rem', borderRadius: '0.45rem', background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
              >
                {cadence === 'weekly' ? 'wk' : cadence === 'biweekly' ? 'wk' : 'mo'}{' '}
                {cadence === 'biweekly' ? b.period * 2 : b.period}: <strong style={{ color: 'var(--text)' }}>{usd(b.amountUsd)} → {b.assetId}</strong>
              </span>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr repeat(3, minmax(70px, auto))', gap: '0.35rem 0.9rem', alignItems: 'center', marginTop: '0.85rem' }}>
            <span />
            <span style={cellHead}>1 year</span>
            <span style={cellHead}>3 years</span>
            <span style={cellHead}>5 years</span>
            {plan.projections.map((p) => (
              <div key={p.label} style={{ display: 'contents' }}>
                <span style={{ fontSize: '0.72rem', color: p.annualReturnPct === 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                  {p.label}
                  {p.annualReturnPct !== 0 && (
                    <span style={{ color: 'var(--text-dim)' }}> · {p.annualReturnPct >= 0 ? '+' : ''}{p.annualReturnPct.toFixed(0)}%/yr</span>
                  )}
                </span>
                <span style={cell}>{usd(p.value1yUsd)}</span>
                <span style={cell}>{usd(p.value3yUsd)}</span>
                <span style={cell}>{usd(p.value5yUsd)}</span>
              </div>
            ))}
          </div>

          <p style={{ margin: '0.7rem 0 0', fontSize: '0.62rem', color: 'var(--text-dim)', lineHeight: 1.5 }}>
            Historical-return rows replay the past and are <strong>illustrations, not predictions</strong> — crypto can and does lose money for years.
            The contributions-only row is the arithmetic floor of what you’d have put in. This plans buys; it never places them.
          </p>
        </>
      )}
    </div>
  );
}
