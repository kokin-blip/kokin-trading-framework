import { useState, useEffect, useMemo, useCallback } from 'react';
import type { MarketCoin, TrendingCoin, CoinMeta } from '../../../ipc-types';

type Lens = 'top' | 'gainers' | 'losers';

function fmtUsd(n: number): string {
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 6 })}`;
}

function fmtBig(n: number | null): string {
  if (n === null) return '—';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function Pct({ v }: { v: number | null }) {
  if (v === null) return <span style={{ color: 'var(--text-dim)' }}>—</span>;
  const up = v >= 0;
  return (
    <span style={{ color: up ? 'var(--tier-low)' : 'var(--tier-high)', fontWeight: 600 }}>
      {up ? '▲' : '▼'} {Math.abs(v).toFixed(1)}%
    </span>
  );
}

export function MarketsPanel({ onOpenChart }: { onOpenChart: (coinId: string) => void }) {
  const [rows, setRows] = useState<MarketCoin[]>([]);
  const [trending, setTrending] = useState<TrendingCoin[]>([]);
  const [lens, setLens] = useState<Lens>('top');
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [tracked, setTracked] = useState<Set<string>>(new Set());

  const refreshTracked = useCallback(() => {
    void window.kokincrypto
      .getCoins()
      .then(({ tracked: t }) => setTracked(new Set(t.map((c) => c.id))));
  }, []);

  const loadMarkets = useCallback(async () => {
    setLoading(true);
    const [marketRows, trendingRows] = await Promise.all([
      window.kokincrypto.getMarkets(),
      window.kokincrypto.getTrending(),
    ]);
    setRows(marketRows);
    setTrending(trendingRows);
    setLoaded(true);
    setLastUpdated(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadMarkets();
    refreshTracked();
    const id = setInterval(() => void loadMarkets(), 120_000);
    return () => {
      clearInterval(id);
    };
  }, [loadMarkets, refreshTracked]);

  const visible = useMemo(() => {
    const withChange = rows.filter((r) => r.change24hPct !== null);
    if (lens === 'gainers')
      return [...withChange]
        .sort((a, b) => (b.change24hPct ?? 0) - (a.change24hPct ?? 0))
        .slice(0, 25);
    if (lens === 'losers')
      return [...withChange]
        .sort((a, b) => (a.change24hPct ?? 0) - (b.change24hPct ?? 0))
        .slice(0, 25);
    return rows.slice(0, 50);
  }, [rows, lens]);

  async function track(coin: MarketCoin) {
    const { tracked: cur } = await window.kokincrypto.getCoins();
    if (cur.some((c) => c.id === coin.id)) return;
    const meta: CoinMeta = { id: coin.id, symbol: coin.symbol, name: coin.name, kind: 'custom' };
    await window.kokincrypto.setTrackedCoins([...cur, meta]);
    refreshTracked();
  }

  return (
    <div
      style={{
        maxWidth: '1200px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      <div
        className="fade-up"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
            Markets
          </p>
          <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
            The whole market, ranked.
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {lastUpdated && (
            <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
              Updated {new Date(lastUpdated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
          <button className="btn-ghost" disabled={loading} onClick={() => void loadMarkets()}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <div
            style={{
              display: 'flex',
              gap: '0.125rem',
              padding: '0.15rem',
              borderRadius: '0.6rem',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}
          >
            {(['top', 'gainers', 'losers'] as Lens[]).map((l) => {
              const active = lens === l;
              return (
                <button
                  key={l}
                  onClick={() => {
                    setLens(l);
                  }}
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    border: active ? '1px solid var(--border-bright)' : '1px solid transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderRadius: '0.45rem',
                    padding: '0.3rem 0.8rem',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    textTransform: 'capitalize',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {l}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Trending strip */}
      {trending.length > 0 && (
        <div
          className="glass-card"
          style={{
            padding: '0.6rem 0.9rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            overflowX: 'auto',
          }}
        >
          <span className="eyebrow" style={{ flexShrink: 0 }}>
            🔥 Trending
          </span>
          {trending.slice(0, 10).map((t) => (
            <button
              key={t.id}
              onClick={() => {
                onOpenChart(t.id);
              }}
              title={`Chart ${t.name}`}
              style={{
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: '9999px',
                padding: '0.2rem 0.6rem',
                cursor: 'pointer',
                fontFamily: 'inherit',
                color: 'var(--text)',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: '0.72rem' }}>{t.symbol}</span>
              {t.rank !== null && (
                <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)' }}>#{t.rank}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="glass-card" style={{ padding: '0.5rem 0.25rem', overflowX: 'auto' }}>
        {!loaded ? (
          <p
            style={{
              margin: 0,
              padding: '1.5rem',
              color: 'var(--text-dim)',
              fontSize: '0.85rem',
              textAlign: 'center',
            }}
          >
            Loading markets…
          </p>
        ) : visible.length === 0 ? (
          <p
            style={{
              margin: 0,
              padding: '1.5rem',
              color: 'var(--text-dim)',
              fontSize: '0.85rem',
              textAlign: 'center',
            }}
          >
            Market data is rate-limited or unreachable right now. It retries every two minutes, or use Refresh.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 640 }}>
            {/* header row */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '2.2rem 1fr 6rem 4.5rem 4.5rem 6rem',
                gap: '0.5rem',
                padding: '0.4rem 0.9rem',
                fontSize: '0.62rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-dim)',
              }}
            >
              <span>#</span>
              <span>Coin</span>
              <span style={{ textAlign: 'right' }}>Price</span>
              <span style={{ textAlign: 'right' }}>24h</span>
              <span style={{ textAlign: 'right' }}>7d</span>
              <span style={{ textAlign: 'right' }}>Mkt Cap</span>
            </div>
            {visible.map((r) => (
              <div key={r.id}>
                <div
                  onClick={() => {
                    setExpanded(expanded === r.id ? null : r.id);
                  }}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2.2rem 1fr 6rem 4.5rem 4.5rem 6rem',
                    gap: '0.5rem',
                    padding: '0.55rem 0.9rem',
                    alignItems: 'center',
                    fontSize: '0.8rem',
                    borderTop: '1px solid var(--border)',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>
                    {r.rank ?? '—'}
                  </span>
                  <span
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}
                  >
                    {r.image && (
                      <img
                        src={r.image}
                        alt=""
                        width={18}
                        height={18}
                        style={{ borderRadius: '50%', flexShrink: 0 }}
                      />
                    )}
                    <span style={{ fontWeight: 700 }}>{r.symbol}</span>
                    <span
                      style={{
                        color: 'var(--text-dim)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.name}
                    </span>
                  </span>
                  <span style={{ textAlign: 'right', fontWeight: 600 }}>{fmtUsd(r.priceUsd)}</span>
                  <span style={{ textAlign: 'right' }}>
                    <Pct v={r.change24hPct} />
                  </span>
                  <span style={{ textAlign: 'right' }}>
                    <Pct v={r.change7dPct} />
                  </span>
                  <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                    {fmtBig(r.marketCap)}
                  </span>
                </div>
                {expanded === r.id && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.5rem 1.5rem',
                      alignItems: 'center',
                      padding: '0.6rem 0.9rem 0.8rem',
                      background: 'var(--surface-2)',
                      fontSize: '0.7rem',
                      color: 'var(--text-dim)',
                    }}
                  >
                    <span>
                      Vol 24h{' '}
                      <strong style={{ color: 'var(--text-muted)' }}>{fmtBig(r.volume24h)}</strong>
                    </span>
                    <span>
                      Supply{' '}
                      <strong style={{ color: 'var(--text-muted)' }}>
                        {r.circulatingSupply !== null
                          ? r.circulatingSupply.toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })
                          : '—'}
                      </strong>
                    </span>
                    <span>
                      ATH{' '}
                      <strong style={{ color: 'var(--text-muted)' }}>
                        {r.athUsd !== null ? fmtUsd(r.athUsd) : '—'}
                      </strong>{' '}
                      {r.athChangePct !== null && <Pct v={r.athChangePct} />}
                    </span>
                    <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
                      <button
                        className="btn-ghost"
                        style={{ padding: '0.25rem 0.6rem', fontSize: '0.68rem' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenChart(r.id);
                        }}
                      >
                        Chart
                      </button>
                      <button
                        className="btn-ghost"
                        style={{ padding: '0.25rem 0.6rem', fontSize: '0.68rem' }}
                        disabled={tracked.has(r.id)}
                        onClick={(e) => {
                          e.stopPropagation();
                          void track(r);
                        }}
                      >
                        {tracked.has(r.id) ? 'Tracking' : 'Track'}
                      </button>
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        Coinbase-tradeable coins at live Coinbase prices · market cap, 7d &amp; icons from CoinGecko · gainers/losers from the top 100 by market cap.
      </p>
    </div>
  );
}
