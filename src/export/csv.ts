/**
 * CSV text (RFC 4180, A010 src/csv/csv.ts): comma separated, CRLF line ends, a field is quoted when it holds a comma, quote
 * or line break (quotes doubled); UTF-8 BOM first so Excel reads "ồ", "–" and emoji right.
 * CSV injection: a text cell starting with = + - @ (also after spaces), a tab or a carriage return gets a leading ' so
 * a spreadsheet never runs it as a formula. A plain number ("-12.50") stays a number.
 */
export type Cell = string | number | null | undefined;

export const BOM = '\uFEFF';
const FORMULA = /^[\s\u00A0]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : v;
  if (typeof v === 'string' && FORMULA.test(s) && !NUMBER.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvLine = (cells: readonly Cell[]) => cells.map(csvCell).join(',');

/** Whole file: BOM + header + rows, every line ending in CRLF. */
export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return BOM + [header, ...rows].map(csvLine).join('\r\n') + '\r\n';
}
