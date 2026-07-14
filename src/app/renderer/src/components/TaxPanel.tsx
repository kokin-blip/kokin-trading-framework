import { useState, useEffect } from 'react';
import type { SaleTaxPreviewView } from '../../../ipc-types';
import type { TaxView, Holding, UserSettings, HarvestView } from '../../../ipc-types';
import { InfoHint } from './InfoHint';

function fmtUsd(n: number | null, dp = 2): string {
  if (n === null) return '—';
  const abs = Math.abs(n);
  const s = abs >= 1 ? abs.toLocaleString('en-US', { maximumFractionDigits: dp }) : abs.toFixed(2);
  return `${n < 0 ? '−' : ''}$${s}`;
}

function signed(n: number): string {
  return `${n >= 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function fmtQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function pnlColor(n: number): string {
  return n >= 0 ? 'var(--tier-low)' : 'var(--tier-high)';
}

const control: React.CSSProperties = {
  background: 'var(--surface-2)',
  border: '1px solid var(--border)',
  borderRadius: '0.5rem',
  color: 'var(--text)',
  padding: '0.4rem 0.6rem',
  fontSize: '0.8rem',
  fontFamily: 'inherit',
};

const COST_BASIS_LABEL: Record<UserSettings['costBasisMethod'], string> = {
  fifo: 'FIFO',
  lifo: 'LIFO',
  hifo: 'HIFO',
  average: 'Average cost',
};

function RecordSale({
  holdings,
  method,
  onRecorded,
}: {
  holdings: Holding[];
  method: UserSettings['costBasisMethod'] | null;
  onRecorded: (tax: TaxView, holdings: Holding[]) => void;
}) {
  const [assetId, setAssetId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [proceeds, setProceeds] = useState('');
  const [date, setDate] = useState('');
  const [warn, setWarn] = useState<string | null>(null);
  const [preview, setPreview] = useState<SaleTaxPreviewView | null>(null);

  // Live tax preview while the form is filled (debounced; preview-only).
  useEffect(() => {
    const qty = Number(quantity);
    const usd = Number(proceeds);
    if (!assetId || !(qty > 0) || !(usd >= 0) || proceeds === '') {
      setPreview(null);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void window.kokincrypto.getSaleTaxPreview(assetId, qty, usd).then((v) => {
        if (alive) setPreview(v);
      });
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [assetId, quantity, proceeds]);

  async function submit() {
    if (!assetId || !(Number(quantity) > 0)) return;
    const disposedAt = date ? new Date(date).getTime() : undefined;
    const res = await window.kokincrypto.recordSale({
      assetId,
      quantity: Number(quantity),
      proceedsUsd: Number(proceeds) || 0,
      ...(disposedAt !== undefined && Number.isFinite(disposedAt) ? { disposedAt } : {}),
    });
    onRecorded(res.taxView, res.portfolio.holdings);
    setWarn(
      res.shortfall > 0
        ? `Sold ${fmtQty(res.shortfall)} more than you held — only the held units were disposed.`
        : null,
    );
    setQuantity('');
    setProceeds('');
    setDate('');
  }

  return (
    <div
      className="glass-card"
      style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="eyebrow">
          Record a sale
          <InfoHint id="recordSale" />
        </span>
        <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>
          {method ? `Cost basis: ${COST_BASIS_LABEL[method]} (set in Settings)` : ''}
          <InfoHint id="costBasisMethod" align="right" />
        </span>
      </div>
      {holdings.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-dim)' }}>
          No holdings to sell — add lots in Portfolio first.
        </p>
      ) : (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={assetId}
            onChange={(e) => {
              setAssetId(e.target.value);
            }}
            style={{ ...control, minWidth: 160 }}
          >
            <option value="">Select asset…</option>
            {holdings.map((h) => (
              <option key={h.asset.id} value={h.asset.id}>
                {h.asset.symbol} — {fmtQty(h.quantity)} held
              </option>
            ))}
          </select>
          <input
            type="number"
            placeholder="Quantity sold"
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
            }}
            style={{ ...control, width: 130 }}
          />
          <input
            type="number"
            placeholder="Proceeds (USD)"
            value={proceeds}
            onChange={(e) => {
              setProceeds(e.target.value);
            }}
            style={{ ...control, width: 140 }}
          />
          <input
            type="date"
            title="Sale date (defaults to today)"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            style={{ ...control, width: 150 }}
          />
          <button
            className="btn-primary"
            disabled={!assetId || !(Number(quantity) > 0)}
            onClick={() => void submit()}
          >
            Record sale
          </button>
        </div>
      )}
      {preview?.comparison && (
        <div
          style={{
            padding: '0.6rem 0.75rem',
            borderRadius: '0.55rem',
            background: 'var(--surface-2)',
            border: `1px solid ${preview.comparison.harvestsLoss ? 'var(--tier-low)' : 'var(--border)'}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Tax preview
            </span>
            <InfoHint id="saleTaxPreview" />
            <span style={{ marginLeft: 'auto', fontSize: '0.6rem', color: 'var(--text-dim)' }}>
              assumes {preview.rates.shortTermPct}% short / {preview.rates.longTermPct}% long (Settings)
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto repeat(4, minmax(70px, auto))', gap: '0.25rem 0.9rem', marginTop: '0.45rem', alignItems: 'center' }}>
            <span />
            <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', color: 'var(--text-dim)', textAlign: 'right' }}>Short gain</span>
            <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', color: 'var(--text-dim)', textAlign: 'right' }}>Long gain</span>
            <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', color: 'var(--text-dim)', textAlign: 'right' }}>Est. tax</span>
            <span style={{ fontSize: '0.58rem', textTransform: 'uppercase', color: 'var(--text-dim)', textAlign: 'right' }}>You keep</span>
            {preview.comparison.previews.map((p) => {
              const isCurrent = p.method === preview.comparison!.currentMethod;
              const isCheapest = p.method === preview.comparison!.cheapest;
              const num: React.CSSProperties = { fontSize: '0.72rem', textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
              return (
                <div key={p.method} style={{ display: 'contents' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: isCurrent ? 700 : 500 }}>
                    {p.method.toUpperCase()}
                    {isCurrent && <span style={{ fontSize: '0.54rem', color: 'var(--text-dim)' }}> · current</span>}
                    {isCheapest && <span style={{ fontSize: '0.54rem', fontWeight: 700, color: 'var(--tier-low)' }}> · CHEAPEST</span>}
                  </span>
                  <span style={num}>{fmtUsd(p.shortTermGainUsd)}</span>
                  <span style={num}>{fmtUsd(p.longTermGainUsd)}</span>
                  <span style={{ ...num, color: p.estTaxUsd < 0 ? 'var(--tier-low)' : 'var(--text)' }}>{fmtUsd(p.estTaxUsd)}</span>
                  <span style={{ ...num, fontWeight: isCheapest ? 700 : 500 }}>{fmtUsd(p.netProceedsUsd)}</span>
                </div>
              );
            })}
          </div>
          <p style={{ margin: '0.45rem 0 0', fontSize: '0.66rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {preview.comparison.note} Estimates at your assumed rates — not tax advice.
          </p>
        </div>
      )}
      {warn && (
        <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--tier-medium)' }}>{warn}</p>
      )}
    </div>
  );
}

function SummaryCards({ view }: { view: TaxView }) {
  const s = view.summary;
  const card = (label: string, value: number, sub?: string) => (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', flex: '1 1 200px' }}>
      <span className="eyebrow">
        {label}
        <InfoHint id="realizedPnl" />
      </span>
      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: pnlColor(value) }}>
        {signed(value)}
      </div>
      {sub && <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)' }}>{sub}</div>}
    </div>
  );
  return (
    <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
      {card(
        'Realized P&L · YTD',
        s.ytdRealizedUsd,
        `short ${signed(s.ytdShortTermUsd)} · long ${signed(s.ytdLongTermUsd)}`,
      )}
      {card(
        'Realized P&L · all-time',
        s.allTimeRealizedUsd,
        `short ${signed(s.shortTermRealizedUsd)} · long ${signed(s.longTermRealizedUsd)}`,
      )}
    </div>
  );
}

// ── Tax-loss harvesting ────────────────────────────────────────────────────────

function HarvestCard({ harvest }: { harvest: HarvestView | null }) {
  if (harvest === null || harvest.opportunities.length === 0) return null;
  return (
    <div className="glass-card" style={{ padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span className="eyebrow">
          Tax-loss harvesting
          <InfoHint id="harvest" />
        </span>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
          Up to <strong style={{ color: 'var(--tier-high)' }}>{signed(harvest.totalHarvestableLossUsd)}</strong> in losses you could realize
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        {harvest.opportunities.map((o) => (
          <div
            key={o.asset.id}
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto auto',
              gap: '0.6rem',
              alignItems: 'center',
              fontSize: '0.78rem',
              padding: '0.35rem 0',
              borderTop: '1px solid var(--border)',
            }}
          >
            <span>
              <strong>{o.asset.symbol}</strong>{' '}
              <span style={{ color: 'var(--text-dim)', fontSize: '0.68rem' }}>
                {fmtQty(o.quantity)} · cost {fmtUsd(o.costBasisUsd)} → now {fmtUsd(o.marketValueUsd)}
              </span>
            </span>
            <span style={{ fontSize: '0.62rem', color: 'var(--text-dim)' }}>
              {o.longTermLossUsd < 0 && `long ${signed(o.longTermLossUsd)}`}
              {o.longTermLossUsd < 0 && o.shortTermLossUsd < 0 && ' · '}
              {o.shortTermLossUsd < 0 && `short ${signed(o.shortTermLossUsd)}`}
            </span>
            <span style={{ textAlign: 'right', fontWeight: 700, color: 'var(--tier-high)', minWidth: 80 }}>
              {signed(o.unrealizedLossUsd)}
            </span>
          </div>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: '0.64rem', color: 'var(--text-dim)' }}>
        Selling a losing lot realizes the loss to offset gains. Doesn’t account for the 30-day wash-sale rule. Not tax advice.
      </p>
    </div>
  );
}

// ── Export ──────────────────────────────────────────────────────────────────────

function ExportRow({ disposals }: { disposals: TaxView['disposals'] }) {
  const years = [...new Set(disposals.map((d) => new Date(d.disposedAt).getFullYear()))].sort((a, b) => b - a);
  const [year, setYear] = useState<string>('all');
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    setMsg(null);
    const res = await window.kokincrypto.exportTaxCsv(year === 'all' ? undefined : Number(year));
    setMsg(res.ok ? `Exported ${res.count} disposal${res.count === 1 ? '' : 's'}.` : res.error ?? 'Export failed');
  }

  if (disposals.length === 0) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
      <span className="eyebrow" style={{ marginRight: '0.2rem' }}>
        Export
        <InfoHint id="taxExport" />
      </span>
      <select value={year} onChange={(e) => setYear(e.target.value)} style={{ ...control }}>
        <option value="all">All years</option>
        {years.map((y) => (
          <option key={y} value={String(y)}>
            {y}
          </option>
        ))}
      </select>
      <button
        onClick={() => void run()}
        style={{
          ...control,
          cursor: 'pointer',
          background: 'var(--surface-2)',
          color: 'var(--text)',
          fontWeight: 600,
        }}
      >
        Export CSV ⤓
      </button>
      {msg && <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{msg}</span>}
    </div>
  );
}

export function TaxPanel() {
  const [view, setView] = useState<TaxView | null>(null);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [method, setMethod] = useState<UserSettings['costBasisMethod'] | null>(null);
  const [harvest, setHarvest] = useState<HarvestView | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function refreshTax() {
    setBusy(true);
    const [tax, portfolio, settings, harvestView] = await Promise.all([
      window.kokincrypto.getTaxView(),
      window.kokincrypto.getPortfolioView(),
      window.kokincrypto.getSettings(),
      window.kokincrypto.getHarvestView(),
    ]);
    setView(tax);
    setHoldings(portfolio.holdings);
    setMethod(settings.costBasisMethod);
    setHarvest(harvestView);
    setBusy(false);
  }

  useEffect(() => {
    void refreshTax();
  }, []);

  const disposals = view?.disposals ?? [];

  async function handleDelete(id: string) {
    const res = await window.kokincrypto.deleteDisposal(id);
    setView(res.taxView);
    setHoldings(res.portfolio.holdings);
    setMsg('Manual sale removed and the sold amount was restored to holdings.');
  }

  async function exportTaxPacket() {
    setBusy(true);
    setMsg(null);
    const r = await window.kokincrypto.exportTaxPacket();
    setMsg(r.ok ? `Tax packet exported: ${r.path}` : r.error ?? 'Export cancelled.');
    setBusy(false);
  }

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
      <div className="fade-up" style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <p className="eyebrow" style={{ marginBottom: '0.4rem' }}>
            Tax
          </p>
          <h1 className="display" style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.05 }}>
            Realized gains, lot by lot.
          </h1>
          {msg && <p style={{ margin: '0.35rem 0 0', color: 'var(--accent)', fontSize: '0.76rem' }}>{msg}</p>}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" disabled={busy} onClick={() => void refreshTax()}>
            {busy ? 'Working…' : 'Refresh'}
          </button>
          <button className="btn-ghost" disabled={busy} onClick={() => void exportTaxPacket()}>
            Tax packet
          </button>
        </div>
      </div>

      {view && disposals.length > 0 && <SummaryCards view={view} />}

      <RecordSale
        holdings={holdings}
        method={method}
        onRecorded={(tax, h) => {
          setView(tax);
          setHoldings(h);
        }}
      />

      <HarvestCard harvest={harvest} />

      {disposals.length > 0 && <ExportRow disposals={disposals} />}

      {/* Disposals ledger */}
      {disposals.length === 0 ? (
        <div
          className="glass-card"
          style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.85rem' }}
        >
          {view === null
            ? 'Loading…'
            : 'No sales recorded yet — record one above to build your realized-P&L ledger.'}
        </div>
      ) : (
        <div className="glass-card" style={{ padding: '0.5rem 0.25rem', overflowX: 'auto' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '6.5rem 1fr 5rem 6rem 6rem 6rem 4rem 2rem',
              gap: '0.5rem',
              padding: '0.4rem 0.9rem',
              fontSize: '0.6rem',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--text-dim)',
              minWidth: 792,
            }}
          >
            <span>Date</span>
            <span>Asset</span>
            <span style={{ textAlign: 'right' }}>Qty</span>
            <span style={{ textAlign: 'right' }}>Proceeds</span>
            <span style={{ textAlign: 'right' }}>Cost</span>
            <span style={{ textAlign: 'right' }}>P&amp;L</span>
            <span style={{ textAlign: 'right' }}>
              Term
              <InfoHint id="term" align="right" />
            </span>
            <span />
          </div>
          {disposals.map((d) => (
            <div
              key={d.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '6.5rem 1fr 5rem 6rem 6rem 6rem 4rem 2rem',
                gap: '0.5rem',
                alignItems: 'center',
                padding: '0.5rem 0.9rem',
                borderTop: '1px solid var(--border)',
                fontSize: '0.78rem',
                minWidth: 792,
              }}
            >
              <span style={{ color: 'var(--text-dim)' }}>{fmtDate(d.disposedAt)}</span>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <strong>{d.asset.symbol}</strong>
                {d.source !== 'manual' && (
                  <span style={{ fontSize: '0.58rem', color: 'var(--text-dim)', textTransform: 'capitalize' }}>
                    via {d.source}
                  </span>
                )}
              </span>
              <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                {fmtQty(d.quantity)}
              </span>
              <span style={{ textAlign: 'right' }}>{fmtUsd(d.proceedsUsd)}</span>
              <span style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                {fmtUsd(d.costBasisUsd)}
              </span>
              <span style={{ textAlign: 'right', fontWeight: 600, color: pnlColor(d.realizedPnlUsd) }}>
                {signed(d.realizedPnlUsd)}
              </span>
              <span
                style={{
                  textAlign: 'right',
                  fontSize: '0.6rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: d.longTerm ? 'var(--tier-low)' : 'var(--text-muted)',
                }}
              >
                {d.longTerm ? 'Long' : 'Short'}
              </span>
              {d.source === 'manual' ? (
                <button
                  type="button"
                  aria-label={`Delete ${d.asset.symbol} sale from ${fmtDate(d.disposedAt)}`}
                  title="Remove this entry (restores the sold amount to your holdings)"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove this ${d.asset.symbol} sale? It restores ${fmtQty(d.quantity)} ${d.asset.symbol} to your holdings and removes the realized ${signed(d.realizedPnlUsd)}.`,
                      )
                    )
                      void handleDelete(d.id);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                    fontSize: '1rem',
                    lineHeight: 1,
                    justifySelf: 'end',
                  }}
                >
                  ×
                </button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      )}
      <p style={{ margin: 0, fontSize: '0.66rem', color: 'var(--text-dim)' }}>
        Recording a sale consumes open lots by your cost-basis method and splits the gain into
        short- vs long-term (the 1-year line). Coinbase sells import automatically (tagged “via
        coinbase”) — if you also record one by hand, both will show, so avoid double-entry. Made a
        mistake? Hit × on any hand-entered row to remove it and restore the sold amount to your
        holdings (Coinbase-synced rows are managed by sync). Decision support — not tax advice.
      </p>
    </div>
  );
}
