import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import type { CoinMeta, CoinSearchResult } from '../../../ipc-types';

// ---------------------------------------------------------------------------
// Coin picker — choose which coins kokincrypto tracks. Shared by the Dashboard and
// the Long-term tab. One persisted set drives the ticker, the Long-term signals,
// and the Simulation, so the user only manages their coins in one place.
// ---------------------------------------------------------------------------

/** A selectable coin chip — filled when tracked, outline when not. */
function CoinChip({
  coin,
  selected,
  onToggle,
  note,
}: {
  coin: CoinMeta;
  selected: boolean;
  onToggle: () => void;
  note?: string;
}) {
  return (
    <button
      onClick={onToggle}
      title={
        note ??
        (selected ? `Tracking ${coin.name} — click to remove` : `Click to track ${coin.name}`)
      }
      aria-pressed={selected}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.4rem',
        padding: '0.35rem 0.6rem',
        borderRadius: '0.6rem',
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: '0.75rem',
        fontWeight: 600,
        color: selected ? 'var(--accent)' : 'var(--text-muted)',
        background: selected ? 'var(--accent-soft)' : 'var(--surface-2)',
        border: `1px solid ${selected ? 'var(--border-bright)' : 'var(--border)'}`,
        transition: 'all 160ms var(--ease-spring)',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 14,
          height: 14,
          borderRadius: '0.3rem',
          display: 'grid',
          placeItems: 'center',
          background: selected ? 'var(--accent)' : 'transparent',
          border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-bright)'}`,
          color: '#04130d',
          flexShrink: 0,
        }}
      >
        {selected && (
          <svg
            width="9"
            height="9"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12l5 5 9-11" />
          </svg>
        )}
      </span>
      <span style={{ color: selected ? 'var(--accent)' : 'var(--text)', fontWeight: 700 }}>
        {coin.symbol}
      </span>
      <span
        style={{
          color: 'var(--text-dim)',
          fontWeight: 500,
          maxWidth: 120,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {coin.name}
      </span>
    </button>
  );
}

function SectionLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
      <span className="eyebrow">{children}</span>
      {hint && <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{hint}</span>}
    </div>
  );
}

export function CoinPicker({ onChange }: { onChange?: (tracked: CoinMeta[]) => void }) {
  const [catalog, setCatalog] = useState<CoinMeta[]>([]);
  const [tracked, setTracked] = useState<CoinMeta[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Search box state for adding a lesser-known coin.
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CoinSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  useEffect(() => {
    void window.kokincrypto.getCoins().then(({ catalog: cat, tracked: tr }) => {
      setCatalog(cat);
      setTracked(tr);
      setLoaded(true);
    });
  }, []);

  const trackedIds = useMemo(() => new Set(tracked.map((c) => c.id)), [tracked]);
  const catalogIds = useMemo(() => new Set(catalog.map((c) => c.id)), [catalog]);

  // Persist + notify the parent (which re-pulls ticker / signals).
  const commit = useCallback(
    (next: CoinMeta[]) => {
      setTracked(next);
      void window.kokincrypto.setTrackedCoins(next).then((saved) => {
        setTracked(saved);
        onChange?.(saved);
      });
    },
    [onChange],
  );

  function toggle(coin: CoinMeta) {
    if (trackedIds.has(coin.id)) commit(tracked.filter((c) => c.id !== coin.id));
    else commit([...tracked, coin]);
  }

  // Debounced CoinGecko search. Sequence guard so a slow earlier query can't
  // overwrite a newer one's results.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    const t = setTimeout(() => {
      void window.kokincrypto.searchCoins(q).then((r) => {
        if (seq !== searchSeq.current) return;
        setResults(r);
        setSearching(false);
      });
    }, 350);
    return () => {
      clearTimeout(t);
    };
  }, [query]);

  const majors = useMemo(() => catalog.filter((c) => c.kind === 'major'), [catalog]);
  const memes = useMemo(() => catalog.filter((c) => c.kind === 'meme'), [catalog]);
  // Custom coins the user added (tracked but not part of the curated catalog).
  const added = useMemo(() => tracked.filter((c) => !catalogIds.has(c.id)), [tracked, catalogIds]);
  // Search hits not already tracked or in the catalog (those are toggled above).
  const newHits = useMemo(
    () => results.filter((r) => !trackedIds.has(r.id) && !catalogIds.has(r.id)),
    [results, trackedIds, catalogIds],
  );

  const longTermCount = useMemo(() => tracked.filter((c) => c.kind !== 'meme').length, [tracked]);

  if (!loaded) {
    return (
      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-dim)' }}>Loading coins…</p>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        Pick which coins kokincrypto follows. Your choice drives the dashboard <strong>ticker</strong>,
        the <strong>Long-term</strong> signals, and the <strong>Simulation</strong> — all from one
        list.
      </p>

      {/* Established majors */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <SectionLabel hint="Blue-chips with long histories — used everywhere, including Long-term.">
          Established coins
        </SectionLabel>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {majors.map((c) => (
            <CoinChip
              key={c.id}
              coin={c}
              selected={trackedIds.has(c.id)}
              onToggle={() => {
                toggle(c);
              }}
            />
          ))}
        </div>
      </div>

      {/* Memecoins */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <SectionLabel hint="Ticker only — kept out of Long-term, since memecoins tend to fade fast.">
          Memecoins
        </SectionLabel>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {memes.map((c) => (
            <CoinChip
              key={c.id}
              coin={c}
              selected={trackedIds.has(c.id)}
              onToggle={() => {
                toggle(c);
              }}
              note={`${c.name} — shown on the ticker, excluded from Long-term`}
            />
          ))}
        </div>
      </div>

      {/* User-added (custom) coins */}
      {added.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <SectionLabel hint="Lesser-known coins you added. In Long-term only if they have enough price history.">
            Added coins
          </SectionLabel>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {added.map((c) => (
              <CoinChip
                key={c.id}
                coin={c}
                selected
                onToggle={() => {
                  toggle(c);
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Add another coin (search) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <SectionLabel hint="Anything beyond the lists above — search by name or symbol.">
          Add another coin
        </SectionLabel>
        <input
          type="text"
          placeholder="Search, e.g. Sui, Aave, Hyperliquid…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          style={{ width: '100%' }}
        />
        {query.trim().length >= 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            {searching && newHits.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-dim)' }}>Searching…</p>
            ) : newHits.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                No new matches.
              </p>
            ) : (
              newHits.slice(0, 8).map((r) => (
                <motion.button
                  key={r.id}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  onClick={() => {
                    toggle(r);
                    setQuery('');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.45rem 0.6rem',
                    borderRadius: '0.6rem',
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textAlign: 'left',
                    color: 'var(--text)',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.78rem' }}>{r.symbol}</span>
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
                    <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                      #{r.marketCapRank}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--accent)',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    + Add
                  </span>
                </motion.button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Summary footer */}
      <p
        style={{
          margin: 0,
          fontSize: '0.68rem',
          color: 'var(--text-dim)',
          lineHeight: 1.5,
          borderTop: '1px solid var(--border)',
          paddingTop: '0.6rem',
        }}
      >
        Tracking <strong style={{ color: 'var(--text-muted)' }}>{tracked.length}</strong> coin
        {tracked.length === 1 ? '' : 's'} ·{' '}
        <strong style={{ color: 'var(--text-muted)' }}>{longTermCount}</strong> feed Long-term.
        {tracked.length === 0 && ' Pick at least one — the defaults are restored when empty.'}
      </p>
    </div>
  );
}
