/**
 * Times and names in exported files. Pure. Always the phone's local time: a stored UTC time (`…Z`) is converted, never
 * printed as UTC (A008 B-52); a stored local wall time (`YYYY-MM-DDTHH:mm`, reminders) is printed as written.
 * File names hold no user text (A008 B-49): app + what + when.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** Local `2026-12-23 09:30` (CSV: sorts as text, every spreadsheet reads it as a date and time). */
export function csvDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A stored time → local `YYYY-MM-DD HH:mm`; '' when missing or unreadable. `…Z` / offsets go through the clock. */
export function csvStamp(stored: string | null | undefined): string {
  if (!stored) return '';
  const wall = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(stored);
  if (wall) return `${wall[1]} ${wall[2]}`;
  const d = new Date(stored);
  return Number.isNaN(d.getTime()) ? '' : csvDateTime(d);
}

/** 24 h `HH:mm` → "9:30 AM" (the app's American style). */
export function clockLabel(hhmm: string): string {
  const m = /^(\d{2}):(\d{2})/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** `Starter-notes-2026-12-23-0930.pdf` — local time, to the minute. */
export function exportFileName(base: string, ext: string, at: Date): string {
  return `${base}-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${ext}`;
}

/** 2400 → "2,400". */
export const count = (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
