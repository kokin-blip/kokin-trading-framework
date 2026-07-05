import { useEffect, useMemo, useState } from 'react';
import { isStablecoin } from '../../../../core/portfolio/stablecoin';
import type { AllocationTargetInput } from '../../../ipc-types';

type Choice = 'risk' | 'mirror' | 'cap';

interface OptionPreview {
  targets: AllocationTargetInput[];
  note: string;
}

const PALETTE = ['#60a5fa', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#f87171', '#22d3ee', '#c084fc'];

function WeightBar({ targets }: { targets: AllocationTargetInput[] }) {
  if (targets.length === 0) return null;
  return (
    <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', border: '1px solid var(--border)', margin: '0.4rem 0 0.25rem' }}>
      {targets.map((t, i) => (
        <span key={t.assetId} title={`${t.assetId} ${(t.weight * 100).toFixed(0)}%`} style={{ width: `${t.weight * 100}%`, background: PALETTE[i % PALETTE.length] }} />
      ))}
    </div>
  );
}

function Legend({ targets }: { targets: AllocationTargetInput[] }) {
  return (
    <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
      {targets.map((t, i) => (
        <span key={t.assetId} style={{ marginRight: '0.6rem' }}>
          <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: PALETTE[i % PALETTE.length], marginRight: 3 }} />
          {t.assetId} {(t.weight * 100).toFixed(0)}%
        </span>
      ))}
    </div>
  );
}

/**
 * First-run target setup ("let the bot choose"): offers a risk-balanced mix
 * (recommended — every asset contributes similar RISK, the research-backed
 * construction), a mirror of the current wallet, or a market-cap mirror; when
 * the wallet is empty, a pretend budget seeds the paper wallet first. Saving
 * writes normal allocation targets — the same ones the Allocation tab edits.
 */
export function TargetSetupModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [choice, setChoice] = useState<Choice>('risk');
  const [options, setOptions] = useState<Record<Choice, OptionPreview | null>>({ risk: null, mirror: null, cap: null });
  const [empty, setEmpty] = useState(false);
  const [budget, setBudget] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(null);
    void (async () => {
      const pv = await window.kokincrypto.getPortfolioView();
      // Stablecoins are cash, not positions — never part of a target mix.
      const priced = pv.holdings.filter((h) => (h.valueUsd ?? 0) > 0 && !isStablecoin(h.asset));
      if (!alive) return;
      if (priced.length === 0) {
        setEmpty(true);
        return;
      }
      setEmpty(false);
      const total = priced.reduce((s, h) => s + (h.valueUsd ?? 0), 0);
      const mirror: OptionPreview = {
        targets: priced
          .map((h) => ({ assetId: h.asset.id, weight: (h.valueUsd ?? 0) / total }))
          .sort((a, b) => b.weight - a.weight),
        note: 'Keeps exactly what you hold today as the target shape.',
      };
      const [risk, cap] = await Promise.all([
        window.kokincrypto.getSuggestedTargets('hrp'),
        window.kokincrypto.getSuggestedTargets('market_cap'),
      ]);
      if (!alive) return;
      setOptions({
        mirror,
        risk: {
          targets: risk.targets,
          note:
            risk.method === 'hrp' || risk.method === 'inverse_vol'
              ? 'Each coin contributes a similar share of RISK, not dollars — spreads concentration (recommended).'
              : 'Risk data still warming — fell back to a cap-weighted mix for now.',
        },
        cap: { targets: cap.targets, note: 'Weights follow market size — simple, but concentrates in the biggest coin.' },
      });
    })();
    return () => {
      alive = false;
    };
  }, [open]);

  const canSave = useMemo(() => !busy && (empty ? budget > 0 : (options[choice]?.targets.length ?? 0) > 0), [busy, empty, budget, options, choice]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (empty) {
        const seeded = await window.kokincrypto.seedPaperWalletEvenBudget({ budgetUsd: budget, source: 'tracked' });
        const syms = seeded.wallet.positions.map((p) => p.asset.id);
        if (syms.length === 0) throw new Error('No coins available to seed — track some on the Markets tab first.');
        await window.kokincrypto.saveAllocationTargets(syms.map((id) => ({ assetId: id, weight: 1 / syms.length })));
      } else {
        const t = options[choice]!.targets;
        await window.kokincrypto.saveAllocationTargets(t);
      }
      onSaved();
      onClose();
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  const OPTION_META: { key: Choice; label: string; badge?: string }[] = [
    { key: 'risk', label: 'Balance my risk', badge: 'RECOMMENDED' },
    { key: 'mirror', label: 'Mirror my wallet' },
    { key: 'cap', label: 'Market-cap mirror' },
  ];

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
      onClick={onClose}
    >
      <div
        className="glass-card"
        style={{ maxWidth: 520, width: '100%', padding: '1.2rem 1.35rem', maxHeight: '85vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Give the bot a target mix</h2>
        <p style={{ margin: '0.45rem 0 0.9rem', fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
          The bot needs allocation targets — the base shape it manages toward. The Trend+Vol overlay then decides
          <em> how much</em> of it to hold as markets move. You can edit these anytime on the Allocation tab.
        </p>

        {empty ? (
          <>
            <p style={{ margin: '0 0 0.6rem', fontSize: '0.76rem' }}>
              No priced holdings yet — start with a <strong>pretend budget</strong>: it stocks the paper wallet with your
              tracked coins (equal dollars) and sets matching targets. Paper money only.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Budget $</span>
              <input
                type="number"
                min={10}
                step={100}
                value={budget}
                onChange={(e) => setBudget(Math.max(0, Number(e.target.value) || 0))}
                style={{ width: 110, textAlign: 'right', background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '0.45rem', padding: '0.3rem 0.5rem', fontFamily: 'inherit' }}
              />
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {OPTION_META.map((o) => {
              const opt = options[o.key];
              const selected = choice === o.key;
              return (
                <button
                  key={o.key}
                  onClick={() => setChoice(o.key)}
                  style={{
                    textAlign: 'left',
                    background: selected ? 'var(--surface-2)' : 'transparent',
                    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                    borderRadius: '0.6rem',
                    padding: '0.65rem 0.8rem',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    color: 'var(--text)',
                  }}
                >
                  <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    {o.label}
                    {o.badge && (
                      <span style={{ marginLeft: '0.5rem', fontSize: '0.54rem', fontWeight: 750, color: 'var(--accent)', border: '1px solid var(--accent)', borderRadius: '0.35rem', padding: '0.06rem 0.3rem', verticalAlign: 'middle' }}>
                        {o.badge}
                      </span>
                    )}
                  </span>
                  {opt ? (
                    <>
                      <WeightBar targets={opt.targets} />
                      <Legend targets={opt.targets} />
                      <div style={{ fontSize: '0.64rem', color: 'var(--text-dim)', marginTop: '0.3rem' }}>{opt.note}</div>
                    </>
                  ) : (
                    <div style={{ fontSize: '0.64rem', color: 'var(--text-dim)', marginTop: '0.3rem' }}>Computing…</div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {error && <p style={{ margin: '0.6rem 0 0', fontSize: '0.7rem', color: 'var(--tier-high)' }}>{error}</p>}

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', justifyContent: 'flex-end' }}>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.35rem 0.8rem', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.74rem' }}
          >
            Not now
          </button>
          <button className="btn-primary" disabled={!canSave} onClick={() => void save()}>
            {busy ? 'Saving…' : empty ? 'Seed paper wallet + set targets' : 'Save targets'}
          </button>
        </div>
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.6rem', color: 'var(--text-dim)' }}>
          Targets only shape the mix — no real orders, and the bot stays paper-only regardless.
        </p>
      </div>
    </div>
  );
}
