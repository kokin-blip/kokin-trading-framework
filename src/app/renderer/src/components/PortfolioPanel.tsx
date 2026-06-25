import { useState, useEffect, useRef } from 'react';
import type {
  PortfolioSummary,
  PortfolioRow,
  CoinSearchResult,
  CoinYield,
} from '../../../ipc-types';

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

/** Add-holding form: search a coin, then enter amount + average cost. */
function AddHolding({ onAdded }: { onAdded: (s: PortfolioSummary) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CoinSearchResult[]>([]);
  const [picked, setPicked] = useState<CoinSearchResult | null>(null);
  const [amount, setAmount] = useState('');
  const [cost, setCost] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || picked) {
      setResults([]);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(() => {
      void window.pumpdeck.searchCoins(q).then((r) => {
        if (id === seq.current) setResults(r);
      });
    }, 300);
    return () => {
      clearTimeout(t);
    };
  }, [query, picked]);

  async function submit() {
    if (!picked || !(Number(amount) > 0)) return;
    const s = await window.pumpdeck.addHolding({
      coinId: picked.id,
      symbol: picked.symbol,
      name: picked.name,
      amount: Number(amount),
      avgCostUsd: Number(cost) || 0,
    });
    onAdded(s);
    setQuery('');
    setPicked(null);
    setAmount('');
    setCost('');
    setResults([]);
  }

  return (
    <div
      className="glass-card"
      style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
    >
      <span className="eyebrow">Add a holding</span>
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
            placeholder="Amount"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
            }}
            style={{ width: 120 }}
          />
          <input
            type="number"
            placeholder="Avg cost (USD)"
            value={cost}
            onChange={(e) => {
              setCost(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ width: 140 }}
          />
          <button
            className="btn-primary"
            disabled={!(Number(amount) > 0)}
            onClick={() => void submit()}
          >
            Add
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
              {results.slice(0, 6).map((r) => (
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
                  {r.marketCapRank !== null && (
                    <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
                      #{r.marketCapRank}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({
  r,
  yld,
  onRemove,
}: {
  r: PortfolioRow;
  yld?: CoinYield;
  onRemove: (id: string) => void;
}) {
  const up = (r.pnlUsd ?? 0) >= 0;
  const pnlColor =
    r.pnlUsd === null ? 'var(--text-muted)' : up ? 'var(--tier-low)' : 'var(--tier-high)';
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1.4fr 5rem 6rem 7rem 5rem 1.6rem',
        gap: '0.5rem',
        alignItems: 'center',
        padding: '0.6rem 0.9rem',
        borderTop: '1px solid var(--border)',
        fontSize: '0.8rem',
      }}
    >
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <strong>{r.symbol}</strong>
        <span
          style={{
            fontSize: '0.66rem',
            color: 'var(--text-dim)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {r.amount.toLocaleString('en-US', { maximumFractionDigits: 6 })} · @{' '}
          {fmtUsd(r.avgCostUsd)}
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
      <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{fmtUsd(r.priceUsd)}</span>
      <span style={{ textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.valueUsd, 0)}</span>
      <span style={{ textAlign: 'right', color: pnlColor, fontWeight: 600 }}>
        {signed(r.pnlUsd)}
        {r.pnlPct !== null && (
          <span style={{ fontSize: '0.66rem' }}>
            {' '}
            ({r.pnlPct >= 0 ? '+' : ''}
            {r.pnlPct.toFixed(0)}%)
          </span>
        )}
      </span>
      <span style={{ textAlign: 'right', color: 'var(--text-dim)', fontSize: '0.72rem' }}>
        {r.allocationPct.toFixed(0)}%
      </span>
      <button
        aria-label="Remove"
        onClick={() => {
          onRemove(r.coinId);
        }}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--text-dim)',
          cursor: 'pointer',
          fontSize: '0.95rem',
        }}
      >
        ×
      </button>
    </div>
  );
}

export function PortfolioPanel() {
  const [p, setP] = useState<PortfolioSummary | null>(null);
  const [yields, setYields] = useState<Record<string, CoinYield>>({});

  useEffect(() => {
    let alive = true;
    const load = () => {
      void window.pumpdeck.getPortfolio().then((s) => {
        if (alive) setP(s);
      });
    };
    load();
    void window.pumpdeck.getYields().then((y) => {
      if (alive) setYields(y);
    });
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const totalUp = (p?.totalPnlUsd ?? 0) >= 0;
  const rows = p?.rows ?? [];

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
      <div className="fade-up">
        <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          Portfolio
        </p>
        <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
          What you hold, valued live.
        </h1>
      </div>

      {/* Totals */}
      {p && rows.length > 0 && (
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
            <span className="eyebrow">Total P&amp;L</span>
            <div
              style={{
                fontSize: '1.4rem',
                fontWeight: 700,
                color: totalUp ? 'var(--tier-low)' : 'var(--tier-high)',
              }}
            >
              {signed(p.totalPnlUsd)}{' '}
              {p.totalPnlPct !== null && (
                <span style={{ fontSize: '0.85rem' }}>
                  ({p.totalPnlPct >= 0 ? '+' : ''}
                  {p.totalPnlPct.toFixed(1)}%)
                </span>
              )}
            </div>
          </div>
          <div>
            <span className="eyebrow">Cost basis</span>
            <div style={{ fontSize: '1.4rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              {fmtUsd(p.totalCostUsd, 0)}
            </div>
          </div>
        </div>
      )}

      <AddHolding onAdded={setP} />

      {/* Holdings table */}
      {rows.length === 0 ? (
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
            : 'No holdings yet — search a coin above and enter how much you hold.'}
        </div>
      ) : (
        <div className="glass-card" style={{ padding: '0.5rem 0.25rem' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.4fr 5rem 6rem 7rem 5rem 1.6rem',
              gap: '0.5rem',
              padding: '0.4rem 0.9rem',
              fontSize: '0.62rem',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--text-dim)',
            }}
          >
            <span>Coin</span>
            <span style={{ textAlign: 'right' }}>Price</span>
            <span style={{ textAlign: 'right' }}>Value</span>
            <span style={{ textAlign: 'right' }}>P&amp;L</span>
            <span style={{ textAlign: 'right' }}>Alloc</span>
            <span />
          </div>
          {rows.map((r) => (
            <Row
              key={r.coinId}
              r={r}
              yld={yields[r.symbol]}
              onRemove={(id) => {
                void window.pumpdeck.removeHolding(id).then(setP);
              }}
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
      <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        Manual tracker — hand-entered holdings priced live off free market data. Wallet sync arrives
        with the Coinbase integration.
      </p>
    </div>
  );
}
