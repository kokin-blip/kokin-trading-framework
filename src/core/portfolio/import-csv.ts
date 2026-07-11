import type { AssetRef, CostBasisMethod, Disposal, TaxLot } from '../types/portfolio';
import { disposeLots } from './costbasis';

export type CsvTradeAction = 'buy' | 'sell' | 'reward';

export interface CsvTradeRow {
  rowNumber: number;
  action: CsvTradeAction;
  symbol: string;
  quantity: number;
  usd: number;
  dateMs: number;
  /**
   * Content fingerprint (`csv:<action>:<symbol>:<qty>:<usd>:<dateMs>`, with a `#n`
   * suffix for repeated identical rows in one file). Stable across re-imports of the
   * same or overlapping files — the key for duplicate-import protection.
   */
  fingerprint: string;
}

export interface CsvImportSkip {
  rowNumber: number;
  reason: string;
}

export interface CsvImportParseResult {
  trades: CsvTradeRow[];
  skipped: CsvImportSkip[];
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

function key(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function numberCell(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? Math.abs(n) : null;
}

function first(row: Record<string, string>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v.trim()) return v.trim();
  }
  return undefined;
}

const ACTION_HEADERS = ['type', 'transactiontype', 'side', 'action'];
const SYMBOL_HEADERS = ['symbol', 'asset', 'currency', 'baseasset', 'assetticker'];
const QUANTITY_HEADERS = ['quantity', 'amount', 'quantitytransacted', 'qty', 'units'];
// Fee-inclusive totals first: the right cost basis for buys and net proceeds for sells.
const USD_HEADERS = [
  'totalinclusiveoffeesandorspread',
  'totalusd',
  'total',
  'proceedsusd',
  'proceeds',
  'costusd',
  'cost',
  'subtotal',
  'valueusd',
  'usd',
];
const PRICE_HEADERS = ['spotpriceattransaction', 'priceattransaction', 'price'];
const DATE_HEADERS = ['date', 'time', 'timestamp', 'createdat', 'transactedat'];

function actionFrom(v: string | undefined): CsvTradeAction | null {
  const s = (v ?? '').toLowerCase();
  if (/reward|staking|interest|\bearn\b/.test(s)) return 'reward';
  if (/\bbuy\b|purchase|acquisition/.test(s)) return 'buy';
  if (/\bsell\b|sold|disposal/.test(s)) return 'sell';
  return null;
}

function isTransferLike(v: string | undefined): boolean {
  return /send|receive|transfer|deposit|withdraw|convert/.test((v ?? '').toLowerCase());
}

/**
 * Real exports (Coinbase's transaction report especially) put title/user preamble lines
 * before the header. The header is the first row carrying a recognizable type + asset +
 * quantity column trio.
 */
function findHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i++) {
    const keys = rows[i]!.map(key);
    const has = (candidates: string[]) => candidates.some((c) => keys.includes(c));
    if (has(ACTION_HEADERS) && has(SYMBOL_HEADERS) && has(QUANTITY_HEADERS)) return i;
  }
  return -1;
}

export function parsePortfolioCsv(text: string): CsvImportParseResult {
  const rows = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const headerIdx = findHeaderRow(rows);
  if (headerIdx === -1) {
    return {
      trades: [],
      skipped: [{ rowNumber: 1, reason: 'Could not find a header row with type/asset/quantity columns.' }],
    };
  }
  if (rows.length <= headerIdx + 1) {
    return { trades: [], skipped: [{ rowNumber: headerIdx + 1, reason: 'CSV has no data rows.' }] };
  }
  const headers = rows[headerIdx]!.map(key);
  const trades: CsvTradeRow[] = [];
  const skipped: CsvImportSkip[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const raw = rows[i]!;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = raw[idx] ?? '';
    });
    const rowNumber = i + 1;
    const typeRaw = first(row, ACTION_HEADERS);
    const action = actionFrom(typeRaw);
    const symbol = first(row, SYMBOL_HEADERS)?.toUpperCase();
    const quantity = numberCell(first(row, QUANTITY_HEADERS));
    let usd = numberCell(first(row, USD_HEADERS));
    if (usd === null && quantity !== null) {
      const price = numberCell(first(row, PRICE_HEADERS));
      if (price !== null) usd = price * quantity;
    }
    const dateRaw = first(row, DATE_HEADERS);
    const dateMs = dateRaw ? Date.parse(dateRaw) : NaN;

    if (!action) {
      skipped.push({
        rowNumber,
        reason: isTransferLike(typeRaw)
          ? `Transfers and converts aren't imported (${typeRaw}) — only buys, sells, and rewards.`
          : 'Unsupported row type (only buy, sell, and reward rows are imported).',
      });
    } else if (!symbol) {
      skipped.push({ rowNumber, reason: 'Missing asset symbol.' });
    } else if (quantity === null || quantity <= 0) {
      skipped.push({ rowNumber, reason: 'Missing or invalid quantity.' });
    } else if (usd === null || usd < 0) {
      skipped.push({ rowNumber, reason: 'Missing or invalid USD total/proceeds.' });
    } else if (!Number.isFinite(dateMs)) {
      skipped.push({ rowNumber, reason: 'Missing or invalid date.' });
    } else {
      trades.push({ rowNumber, action, symbol, quantity, usd, dateMs, fingerprint: '' });
    }
  }

  // Assign fingerprints in file order so identical legitimate rows stay distinct (#2, #3…)
  // while a re-import of the same rows reproduces the same fingerprints.
  const seenCounts = new Map<string, number>();
  for (const t of trades) {
    const base = `csv:${t.action}:${t.symbol}:${t.quantity}:${t.usd}:${t.dateMs}`;
    const n = (seenCounts.get(base) ?? 0) + 1;
    seenCounts.set(base, n);
    t.fingerprint = n === 1 ? base : `${base}#${n}`;
  }

  trades.sort((a, b) => a.dateMs - b.dateMs || a.rowNumber - b.rowNumber);
  return { trades, skipped };
}

export interface CsvImportPlan {
  /** The final open-lot book to persist (existing lots adjusted by sells + new lots). */
  updatedOpenLots: TaxLot[];
  /** How many new lots (buys + rewards) the plan adds. */
  newLotCount: number;
  newDisposals: Disposal[];
  /** Lots fully consumed by imported sells — remove from storage. */
  deletedLotIds: string[];
  /** Fingerprints imported this run — append to the caller's seen-fingerprint ledger. */
  importedFingerprints: string[];
  skipped: CsvImportSkip[];
}

/**
 * Turn parsed CSV trades into a lot/disposal mutation plan. Pure aside from the injected
 * asset resolver — the Electron main process only persists the result.
 *
 * Rows whose fingerprint is already in `seenFingerprints` are skipped, so re-importing
 * the same (or an overlapping) file never duplicates lots or disposals. Rewards become
 * lots at their listed USD value (fair market value at receipt), like buys.
 */
export async function buildCsvImportPlan(
  trades: CsvTradeRow[],
  openLots: TaxLot[],
  seenFingerprints: ReadonlySet<string>,
  costBasisMethod: CostBasisMethod,
  resolveAsset: (symbol: string) => Promise<AssetRef | null>,
): Promise<CsvImportPlan> {
  const skipped: CsvImportSkip[] = [];
  const newDisposals: Disposal[] = [];
  const deletedLotIds = new Set<string>();
  const importedFingerprints: string[] = [];
  let lots = [...openLots];
  let newLotCount = 0;

  for (const row of trades) {
    if (seenFingerprints.has(row.fingerprint)) {
      skipped.push({ rowNumber: row.rowNumber, reason: 'Already imported in a previous run (duplicate skipped).' });
      continue;
    }
    const asset = await resolveAsset(row.symbol);
    if (!asset) {
      skipped.push({ rowNumber: row.rowNumber, reason: `Unknown or unsupported asset symbol: ${row.symbol}.` });
      continue;
    }
    if (row.action === 'buy' || row.action === 'reward') {
      lots.push({
        // Web-standard UUID (Node 20+ and the renderer both have it) — core must stay
        // importable from browser contexts, so no node:crypto here.
        id: globalThis.crypto.randomUUID(),
        asset,
        quantity: row.quantity,
        remaining: row.quantity,
        costUsd: row.usd,
        acquiredAt: row.dateMs,
        source: 'manual',
        externalId: row.fingerprint,
      });
      newLotCount++;
      importedFingerprints.push(row.fingerprint);
      continue;
    }

    const result = disposeLots(lots, asset.id, row.quantity, row.usd, costBasisMethod, row.dateMs);
    if (result.shortfall > 0) {
      skipped.push({
        rowNumber: row.rowNumber,
        reason: `Sell exceeded open ${asset.symbol} lots by ${result.shortfall}. Imported the covered portion only.`,
      });
    }
    const beforeIds = new Set(lots.filter((l) => l.asset.id === asset.id).map((l) => l.id));
    const afterIds = new Set(result.updatedLots.filter((l) => l.asset.id === asset.id).map((l) => l.id));
    for (const id of beforeIds) {
      if (!afterIds.has(id)) deletedLotIds.add(id);
    }
    lots = result.updatedLots;
    newDisposals.push(...result.disposals.map((d, idx) => ({ ...d, id: `${row.fingerprint}:${idx}` })));
    if (result.disposals.length > 0) importedFingerprints.push(row.fingerprint);
  }

  return {
    updatedOpenLots: lots,
    newLotCount,
    newDisposals,
    deletedLotIds: [...deletedLotIds],
    importedFingerprints,
    skipped,
  };
}
