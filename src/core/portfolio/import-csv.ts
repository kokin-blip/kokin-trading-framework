export type CsvTradeAction = 'buy' | 'sell';

export interface CsvTradeRow {
  rowNumber: number;
  action: CsvTradeAction;
  symbol: string;
  quantity: number;
  usd: number;
  dateMs: number;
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

function actionFrom(v: string | undefined): CsvTradeAction | null {
  const s = (v ?? '').toLowerCase();
  if (/\bbuy\b|purchase|acquisition/.test(s)) return 'buy';
  if (/\bsell\b|sold|disposal/.test(s)) return 'sell';
  return null;
}

export function parsePortfolioCsv(text: string): CsvImportParseResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { trades: [], skipped: [{ rowNumber: 1, reason: 'CSV has no data rows.' }] };
  const headers = rows[0]!.map(key);
  const trades: CsvTradeRow[] = [];
  const skipped: CsvImportSkip[] = [];

  for (let i = 1; i < rows.length; i++) {
    const raw = rows[i]!;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = raw[idx] ?? '';
    });
    const rowNumber = i + 1;
    const action = actionFrom(first(row, ['type', 'transactiontype', 'side', 'action']));
    const symbol = first(row, ['symbol', 'asset', 'currency', 'baseasset', 'assetticker'])?.toUpperCase();
    const quantity = numberCell(first(row, ['quantity', 'amount', 'quantitytransacted', 'qty', 'units']));
    const usd = numberCell(
      first(row, ['totalusd', 'total', 'proceedsusd', 'proceeds', 'costusd', 'cost', 'subtotal', 'valueusd', 'usd']),
    );
    const dateRaw = first(row, ['date', 'time', 'timestamp', 'createdat', 'transactedat']);
    const dateMs = dateRaw ? Date.parse(dateRaw) : NaN;

    if (!action) {
      skipped.push({ rowNumber, reason: 'Unsupported row type (only buy/sell rows are imported).' });
    } else if (!symbol) {
      skipped.push({ rowNumber, reason: 'Missing asset symbol.' });
    } else if (quantity === null || quantity <= 0) {
      skipped.push({ rowNumber, reason: 'Missing or invalid quantity.' });
    } else if (usd === null || usd < 0) {
      skipped.push({ rowNumber, reason: 'Missing or invalid USD total/proceeds.' });
    } else if (!Number.isFinite(dateMs)) {
      skipped.push({ rowNumber, reason: 'Missing or invalid date.' });
    } else {
      trades.push({ rowNumber, action, symbol, quantity, usd, dateMs });
    }
  }

  trades.sort((a, b) => a.dateMs - b.dateMs || a.rowNumber - b.rowNumber);
  return { trades, skipped };
}
