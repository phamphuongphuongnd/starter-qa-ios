/**
 * Values of the date and time fields (DateField.tsx): plain strings in the form's state, never a Date — no time zone can
 * move a day. `YYYY-MM-DD` for a day, `HH:mm` (24 h) for a time. The system pickers take and give a Date; these convert.
 * Pure: no React Native imports.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})$/;

/** `YYYY-MM-DD` → that day at noon, local (no daylight-saving edge); null when it is not a real day. */
export function dayToDate(day: string | null | undefined): Date | null {
  const m = DAY.exec(day ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

/** The local day of `d`. */
export const dateToDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** `day` kept inside [min, max] (ISO days compare as strings). */
export function clampDay(day: string, min?: string, max?: string): string {
  if (min && day < min) return min;
  if (max && day > max) return max;
  return day;
}

/** `HH:mm` → `base`'s day at that time; null when it is not a time of day. */
export function timeToDate(time: string | null | undefined, base: Date): Date | null {
  const m = TIME.exec(time ?? '');
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const d = new Date(base);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

/** The local time of `d`, `HH:mm`. */
export const dateToTime = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
