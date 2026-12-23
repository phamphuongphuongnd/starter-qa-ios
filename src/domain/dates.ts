/**
 * Calendar days as `YYYY-MM-DD` strings (the phone's local day). Pure: no React Native, no database.
 * Day arithmetic goes through UTC midnights, so a daylight-saving change never makes a day 23 or 25 hours long.
 */

export type IsoDate = string;

const pad = (n: number) => String(n).padStart(2, '0');

/** The phone's local calendar day of `d`. */
export function localDate(d: Date): IsoDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `YYYY-MM-DD` that names a real day (no 2027-02-30). */
export function isIsoDate(s: unknown): s is IsoDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function utcDay(s: IsoDate): number {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round(utcDay(to) - utcDay(from));
}

export function addDays(day: IsoDate, n: number): IsoDate {
  const t = new Date((utcDay(day) + n) * 86_400_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** `YYYY-MM` of a day (My art groups by month). */
export const monthOf = (day: IsoDate) => day.slice(0, 7);

/** Local ISO time with offset ("2026-12-08T09:30:00.000+07:00") — the day shown is the phone's, not UTC's (A008 B-52). */
export function localIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}${sign}${pad(
    Math.floor(abs / 60),
  )}:${pad(abs % 60)}`;
}
