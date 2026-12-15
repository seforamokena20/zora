export const CSV_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const CSV_IMPORT_MAX_ROWS = 50_000;
export const CSV_IMPORT_MAX_COLUMNS = 200;

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

export type CsvNumberIssue = 'FORMULA_TEXT' | 'INVALID_NUMBER' | 'NEGATIVE_NUMBER';
export type ParsedCsvNumber = { value: number; issue: null } | { value: null; issue: CsvNumberIssue | null };

/** Strict RFC 4180-style parser. Formula-like cells remain plain strings. */
export function parseCsvText(
  input: string | Uint8Array,
  options: { maxBytes?: number; maxRows?: number; maxColumns?: number } = {},
): ParsedCsv {
  const maxBytes = options.maxBytes ?? CSV_IMPORT_MAX_BYTES;
  const maxRows = options.maxRows ?? CSV_IMPORT_MAX_ROWS;
  const maxColumns = options.maxColumns ?? CSV_IMPORT_MAX_COLUMNS;
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new RangeError(`CSV exceeds the ${maxBytes}-byte limit.`);
  }
  if (text.includes('\0')) throw new TypeError('CSV contains a NUL character.');

  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let quoteClosed = false;

  const finishCell = () => {
    row.push(cell);
    cell = '';
    quoteClosed = false;
    if (row.length > maxColumns) throw new RangeError(`CSV exceeds the ${maxColumns}-column limit.`);
  };
  const finishRow = () => {
    finishCell();
    if (row.some((value) => value.length > 0)) {
      records.push(row);
      if (records.length - 1 > maxRows) throw new RangeError(`CSV exceeds the ${maxRows}-row limit.`);
    }
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
          quoteClosed = true;
        }
      } else {
        cell += character;
      }
      continue;
    }

    if (quoteClosed && character !== ',' && character !== '\r' && character !== '\n' && character !== ' ' && character !== '\t') {
      throw new SyntaxError(`Unexpected character after closing quote at byte offset ${index}.`);
    }
    if (character === '"') {
      if (cell.length > 0 && !/^\s*$/.test(cell)) throw new SyntaxError(`Unexpected quote in unquoted field at offset ${index}.`);
      cell = '';
      inQuotes = true;
      continue;
    }
    if (character === ',') {
      finishCell();
      continue;
    }
    if (character === '\r' || character === '\n') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      finishRow();
      continue;
    }
    if (!quoteClosed) cell += character;
  }

  if (inQuotes) throw new SyntaxError('CSV contains an unterminated quoted field.');
  if (cell.length > 0 || row.length > 0 || quoteClosed) finishRow();
  if (records.length === 0) throw new SyntaxError('CSV must include a header row.');

  const headers = records[0].map((header) => header.trim());
  if (headers.length === 0 || headers.some((header) => header.length === 0)) {
    throw new SyntaxError('CSV headers must be non-empty.');
  }
  const normalized = headers.map((header) => header.toLocaleLowerCase('en-US'));
  if (new Set(normalized).size !== normalized.length) throw new SyntaxError('CSV headers must be unique.');

  const rows = records.slice(1).map((record, index) => {
    if (record.length > headers.length && record.slice(headers.length).some((value) => value !== '')) {
      throw new SyntaxError(`CSV row ${index + 2} has more cells than its header.`);
    }
    return Array.from({ length: headers.length }, (_, column) => record[column] ?? '');
  });
  return { headers, rows };
}

/** Parse a metric cell without evaluating spreadsheet formula text or conflating missing with zero. */
export function parseCsvMetricNumber(raw: string | null | undefined): ParsedCsvNumber {
  if (raw == null || raw.trim() === '') return { value: null, issue: null };
  const value = raw.trim();
  if (/^[=+\-@]/.test(value)) return { value: null, issue: 'FORMULA_TEXT' };
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return { value: null, issue: 'INVALID_NUMBER' };
  if (parsed < 0) return { value: null, issue: 'NEGATIVE_NUMBER' };
  return { value: parsed, issue: null };
}

export function resolveCsvColumnMapping(
  headers: string[],
  mapping: Record<string, string | undefined>,
): Record<string, number> {
  const folded = headers.map((header) => header.trim().toLocaleLowerCase('en-US'));
  const result: Record<string, number> = {};
  const used = new Set<number>();
  for (const [field, header] of Object.entries(mapping)) {
    if (!header) continue;
    const index = folded.indexOf(header.trim().toLocaleLowerCase('en-US'));
    if (index < 0) throw new RangeError(`Mapped CSV header for ${field} was not found.`);
    if (used.has(index)) throw new RangeError('A CSV column cannot map to more than one canonical field.');
    used.add(index);
    result[field] = index;
  }
  return result;
}
