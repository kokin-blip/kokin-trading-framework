import { useState, useEffect, useRef } from 'react';
import type { PortfolioView, AssetRef, TaxLot, Holding, CoinYield } from '../../../ipc-types';
import { InfoHint } from './InfoHint';
import { ContributionPlanCard } from './ContributionPlanCard';

function fmtUsd(n: number | null, dp = 2): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(6);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function signed(n: number | null): string {
  if (n === null) return '—';
  return `${n >= 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function fmtQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Add-lot form: search the Coinbase universe, then enter quantity + cost (+ date). */
function AddLot({ onAdded }: { onAdded: (v: PortfolioView) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AssetRef[]>([]);
  const [picked, setPicked] = useState<AssetRef | null>(null);
  const [quantity, setQuantity] = useState('');
  const [cost, setCost] = useState('');
  const [date, setDate] = useState('');
  const seq = useRef(0);

  function reset() {
    setQuery('');
    setPicked(null);
    setQuantity('');
    setCost('');
    setDate('');
    setResults([]);
  }

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1 || picked) {
      setResults([]);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(() => {
      void window.kokincrypto.searchCatalog(q).then((r) => {
        if (id === seq.current) setResults(r);
      });
    }, 300);
    return () => {
      clearTimeout(t);
    };
  }, [query, picked]);

  async function submit() {
    if (!picked || !(Number(quantity) > 0)) return;
    const acquiredAt = date ? new Date(date).getTime() : undefined;
    const v = await window.kokincrypto.addLot({
      asset: picked,
      quantity: Number(quantity),
      costUsd: Number(cost) || 0,
      ...(acquiredAt !== undefined && Number.isFinite(acquiredAt) ? { acquiredAt } : {}),
    });
    onAdded(v);
    reset();
  }

  return (
    <div
      className="glass-card"
      style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
    >
      <span className="eyebrow">
        Add a lot
        <InfoHint id="lot" />
      </span>
      {picked ? (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              borderRadius: '0.6rem',
              padding: '0.3rem 0.6rem',
            }}
          >
            <strong>{picked.symbol}</strong>
            <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>{picked.name}</span>
            <button
              aria-label="Clear selected coin"
              title="Clear selection"
              onClick={() => {
                setPicked(null);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
                fontSize: '0.9rem',
              }}
            >
              ×
            </button>
          </span>
          <input
            type="number"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
            }}
            style={{ width: 120 }}
          />
          <input
            type="number"
            placeholder="Total cost (USD)"
            value={cost}
            onChange={(e) => {
              setCost(e.target.value);
            }}
            style={{ width: 140 }}
          />
          <input
            type="date"
            title="Acquisition date (defaults to today)"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ width: 150 }}
          />
          <button
            className="btn-primary"
            disabled={!(Number(quantity) > 0)}
            onClick={() => void submit()}
          >
            Add lot
          </button>
          <button className="btn-ghost" onClick={reset}>
            Reset
          </button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            placeholder="Search a coin (e.g. Bitcoin, SOL, Aave)…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            style={{ width: '100%' }}
          />
          {results.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem',
                marginTop: '0.4rem',
              }}
            >
              {results.slice(0, 8).map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    setPicked(r);
                    setResults([]);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.4rem 0.6rem',
                    borderRadius: '0.6rem',
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    color: 'var(--text)',
                  }}
                >
                  <strong style={{ fontSize: '0.78rem' }}>{r.symbol}</strong>
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: '0.74rem',
                      color: 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {r.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Drill-down: the open lots backing one position, each removable. */
function LotList({
  assetId,
  onChanged,
}: {
  assetId: string;
  onChanged: (v: PortfolioView) => void;
}) {
  const [lots, setLots] = useState<TaxLot[] | null>(null);

  useEffect(() => {
    let alive = true;
    void window.kokincrypto.listAssetLots(assetId).then((l) => {
      if (alive) setLots(l);
    });
    return () => {
      alive = false;
    };
  }, [assetId]);

  if (lots === null) return null;

  return (
    <div
      style={{
        background: 'var(--surface-2)',
        borderTop: '1px solid var(--border)',
        padding: '0.4rem 0.9rem 0.7rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.3rem',
      }}
    >
      {lots.map((lot) => (
        <div
          key={lot.id}
          style={{
            display: 'grid',
            gridTemplateColumns: '6.5rem 1fr 1fr 1.6rem',
            gap: '0.5rem',
            alignItems: 'center',
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
          }}
        >
          <span style={{ color: 'var(--text-dim)' }}>{fmtDate(lot.acquiredAt)}</span>
          <span>{fmtQty(lot.remaining)} units</span>
          <span>
            {fmtUsd(lot.costUsd)} cost · @ {fmtUsd(lot.quantity > 0 ? lot.costUsd / lot.quantity : 0)}
          </span>
          <button
            aria-label="Remove lot"
            onClick={() => {
              void window.kokincrypto.removeLot(lot.id).then(onChanged);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-dim)',
              cursor: 'pointer',
              fontSize: '0.85rem',
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        onClick={() => {
          void window.kokincrypto.removeAsset(assetId).then(onChanged);
        }}
        style={{
          alignSelf: 'flex-start',
          marginTop: '0.2rem',
          background: 'transparent',
          border: '1px solid var(--border)',
          borderRadius: '0.5rem',
          color: 'var(--tier-high)',
          cursor: 'pointer',
          fontSize: '0.66rem',
          padding: '0.2rem 0.5rem',
        }}
      >
        Remove entire position
      </button>
    </div>
  );
}

function Row({
  h,
  weightPct,
  yld,
  expanded,
  onToggle,
  onChanged,
}: {
  h: Holding;
  weightPct: number | null;
  yld?: CoinYield | undefined;
  expanded: boolean;
  onToggle: () => void;
  onChanged: (v: PortfolioView) => void;
}) {
  const up = (h.unrealizedPnlUsd ?? 0) >= 0;
  const pnlColor =
    h.unrealizedPnlUsd === null ? 'var(--text-muted)' : up ? 'var(--tier-low)' : 'var(--tier-high)';
  return (
    <div style={{ borderTop: '1px solid var(--border)' }}>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onToggle();
        }}
        style={{
          display: 'grid',
          gridTemplateColumns: '1.4fr 5rem 6rem 7rem 5rem',
          gap: '0.5rem',
          alignItems: 'center',
          padding: '0.6rem 0.9rem',
          fontSize: '0.8rem',
          cursor: 'pointer',
          minWidth: 620,
        }}
      >
        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <strong>
            <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem', marginRight: '0.3rem' }}>
              {expanded ? '▾' : '▸'}
            </span>
            {h.asset.symbol}
          </strong>
          <span
            style={{
              fontSize: '0.66rem',
              color: 'var(--text-dim)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {fmtQty(h.quantity)} · @ {fmtUsd(h.avgCostUsd)}
          </span>
          {yld && (
            <span
              title={`Best earn: ${yld.project} on ${yld.chain} (TVL $${(yld.tvlUsd / 1e6).toFixed(0)}M)`}
              style={{ fontSize: '0.6rem', fontWeight: 700, color: 'var(--tier-low)' }}
            >
              Earn {yld.apyPct.toFixed(1)}% APY
            </span>
          )}
        </span>
        <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{fmtUsd(h.priceUsd)}</span>
        <span style={{ textAlign: 'right', fontWeight: 600 }}>{fmtUsd(h.valueUsd, 0)}</span>
        <span style={{ textAlign: 'right', color: pnlColor, fontWeight: 600 }}>
          {signed(h.unrealizedPnlUsd)}
          {h.unrealizedPnlPct !== null && (
            <span style={{ fontSize: '0.66rem' }}>
              {' '}
              ({h.unrealizedPnlPct >= 0 ? '+' : ''}
              {h.unrealizedPnlPct.toFixed(0)}%)
            </span>
          )}
        </span>
        <span style={{ textAlign: 'right', color: 'var(--text-dim)', fontSize: '0.72rem' }}>
          {weightPct === null ? '—' : `${weightPct.toFixed(0)}%`}
        </span>
      </div>
      {expanded && <LotList assetId={h.asset.id} onChanged={onChanged} />}
    </div>
  );
}

export function PortfolioPanel() {
  const [p, setP] = useState<PortfolioView | null>(null);
  const [yields, setYields] = useState<Record<string, CoinYield>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function refreshPortfolio() {
    setBusy(true);
    const [v, y] = await Promise.all([
      window.kokincrypto.getPortfolioView(),
      window.kokincrypto.getYields(),
    ]);
    setP(v);
    setYields(y);
    setBusy(false);
  }

  useEffect(() => {
    void refreshPortfolio();
    const t = setInterval(() => void refreshPortfolio(), 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);

  async function importCsv() {
    setBusy(true);
    setMsg(null);
    const r = await window.kokincrypto.importPortfolioCsv();
    if (r.ok) {
      setMsg(
        `Imported ${r.importedLots} lot${r.importedLots === 1 ? '' : 's'} and ${r.importedDisposals} disposal${r.importedDisposals === 1 ? '' : 's'}.`,
      );
      setP(await window.kokincrypto.getPortfolioView());
    } else {
      setMsg(r.error ?? 'Import cancelled.');
    }
    setBusy(false);
  }

  const totalUp = (p?.totalUnrealizedPnlUsd ?? 0) >= 0;
  const holdings = p?.holdings ?? [];

  return (
    <div
      style={{
        maxWidth: '1000px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      <div className="fade-up" style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
            Portfolio
          </p>
          <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
            What you hold, valued live.
          </h1>
          {msg && <p style={{ margin: '0.35rem 0 0', color: 'var(--accent)', fontSize: '0.76rem' }}>{msg}</p>}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" disabled={busy} onClick={() => void refreshPortfolio()}>
            {busy ? 'Working…' : 'Refresh'}
          </button>
          <button className="btn-ghost" disabled={busy} onClick={() => void importCsv()}>
            Import CSV
          </button>
        </div>
      </div>

      {/* Totals */}
      {p && holdings.length > 0 && (
        <div
          className="glass-card"
          style={{
            padding: '1.25rem 1.5rem',
            display: 'flex',
            gap: '2.5rem',
            flexWrap: 'wrap',
            alignItems: 'baseline',
          }}
        >
          <div>
            <span className="eyebrow">Total value</span>
            <div
              style={{
                fontSize: '1.9rem',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: 'var(--text)',
              }}
            >
              {fmtUsd(p.totalValueUsd, 0)}
            </div>
          </div>
          <div>
            <span className="eyebrow">
              Unrealized P&amp;L
              <InfoHint id="unrealizedPnl" />
            </span>
            <div
              style={{
                fontSize: '1.4rem',
                fontWeight: 700,
                color: totalUp ? 'var(--tier-low)' : 'var(--tier-high)',
              }}
            >
              {signed(p.totalUnrealizedPnlUsd)}{' '}
              {p.totalUnrealizedPnlPct !== null && (
                <span style={{ fontSize: '0.85rem' }}>
                  ({p.totalUnrealizedPnlPct >= 0 ? '+' : ''}
                  {p.totalUnrealizedPnlPct.toFixed(1)}%)
                </span>
              )}
            </div>
          </div>
          <div>
            <span className="eyebrow">
              Cost basis
              <InfoHint id="costBasis" />
            </span>
            <div style={{ fontSize: '1.4rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              {fmtUsd(p.totalCostUsd, 0)}
            </div>
          </div>
        </div>
      )}

      <AddLot onAdded={setP} />

      {/* Holdings table */}
      {holdings.length === 0 ? (
        <div
          className="glass-card"
          style={{
            padding: '2rem',
            textAlign: 'center',
            color: 'var(--text-dim)',
            fontSize: '0.85rem',
          }}
        >
          {p === null
            ? 'Loading…'
            : 'No lots yet — search a coin above and add what you bought (quantity + cost).'}
        </div>
      ) : (
        <div className="glass-card" style={{ padding: '0.5rem 0.25rem', overflowX: 'auto' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.4fr 5rem 6rem 7rem 5rem',
              gap: '0.5rem',
              padding: '0.4rem 0.9rem',
              fontSize: '0.62rem',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--text-dim)',
              minWidth: 620,
            }}
          >
            <span>Coin</span>
            <span style={{ textAlign: 'right' }}>Price</span>
            <span style={{ textAlign: 'right' }}>Value</span>
            <span style={{ textAlign: 'right' }}>P&amp;L</span>
            <span style={{ textAlign: 'right' }}>Alloc</span>
          </div>
          {holdings.map((h) => (
            <Row
              key={h.asset.id}
              h={h}
              weightPct={
                p && p.totalValueUsd > 0 && h.valueUsd !== null
                  ? (h.valueUsd / p.totalValueUsd) * 100
                  : null
              }
              yld={yields[h.asset.symbol]}
              expanded={expanded === h.asset.id}
              onToggle={() => {
                setExpanded((cur) => (cur === h.asset.id ? null : h.asset.id));
              }}
              onChanged={setP}
            />
          ))}
          {p && p.unpriced > 0 && (
            <p
              style={{
                margin: 0,
                padding: '0.5rem 0.9rem',
                fontSize: '0.66rem',
                color: 'var(--text-dim)',
              }}
            >
              {p.unpriced} holding{p.unpriced === 1 ? '' : 's'} couldn&apos;t be priced right now
              (rate-limited) — value excludes them.
            </p>
          )}
        </div>
      )}
      <ContributionPlanCard />
      <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        Lot-accurate tracker — each acquisition is a tax lot (cost basis preserved), priced live off
        free market data. Click a position to see its lots. Wallet sync arrives with the Coinbase
        integration.
      </p>
    </div>
  );
}
