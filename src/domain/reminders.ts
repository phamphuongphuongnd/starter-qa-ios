/**
 * STARTER demo domain: a note's "Remind me" (notifications block, src/notifications). Pure: no React Native, no database.
 * Stored as the phone's local wall time `YYYY-MM-DDTHH:mm` (a reminder set for 9:00 rings at 9:00 where the phone is, also
 * after a flight or a daylight-saving change: the plan is rebuilt from it on every sync). Picked with the kit's DateField +
 * TimeField (plain `YYYY-MM-DD` / `HH:mm` strings), errors under the field (FieldShell pattern).
 */
import { isIsoDate, localDate, type IsoDate } from './dates';

/** `YYYY-MM-DDTHH:mm`, local. */
export type LocalDateTime = string;

export interface ReminderDraft {
  on: boolean;
  /** `YYYY-MM-DD`; '' = not picked. */
  date: string;
  /** `HH:mm` (24 h); '' = not picked. */
  time: string;
}

export type ReminderField = 'remindDate' | 'remindTime';
export type ReminderFieldError = { field: ReminderField; code: 'required' | 'invalid' | 'past' };

const pad = (n: number) => String(n).padStart(2, '0');
const LOCAL_DT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

/** The phone's local wall time of `d`, to the minute. */
export const localDateTime = (d: Date): LocalDateTime => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** A stored value that names a real local minute (`2026-12-24T09:30`). */
export function isLocalDateTime(s: unknown): s is LocalDateTime {
  const m = typeof s === 'string' ? LOCAL_DT.exec(s) : null;
  return !!m && isIsoDate(m[1]) && Number(m[2]) < 24 && Number(m[3]) < 60;
}

/** `9:05` / `09:05` → `09:05`; anything else (`9`, `24:00`, `9:5`, `9.05`) → null. */
export function parseTime(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${pad(Number(m[1]))}:${m[2]}`;
}

/** Local `Date` of a stored value; null when it is not one. */
export function reminderDate(at: string | null | undefined): Date | null {
  if (!isLocalDateTime(at)) return null;
  const [day, time] = at.split('T') as [IsoDate, string];
  const [y, mo, d] = day.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

/**
 * The form's starting values. A reminder still ahead shows on; none, or one already past (it rang), shows off with the next
 * full hour pre-filled (tomorrow after 23:00) — switching it on then needs no typing.
 */
export function reminderDraftOf(stored: string | null | undefined, now: Date): ReminderDraft {
  const at = reminderDate(stored);
  if (at && at.getTime() > now.getTime()) return { on: true, date: stored!.slice(0, 10), time: stored!.slice(11) };
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 0, 0);
  return { on: false, date: localDate(next), time: `${pad(next.getHours())}:00` };
}

/** Every error of the reminder, date before time. Off = none. `now`: a time not after it is refused ("past"). */
export function validateReminder(r: ReminderDraft, now: Date): ReminderFieldError[] {
  if (!r.on) return [];
  const errors: ReminderFieldError[] = [];
  const date = r.date.trim();
  const time = r.time.trim();
  if (!date) errors.push({ field: 'remindDate', code: 'required' });
  else if (!isIsoDate(date)) errors.push({ field: 'remindDate', code: 'invalid' });
  else if (date < localDate(now)) errors.push({ field: 'remindDate', code: 'past' });
  if (!time) errors.push({ field: 'remindTime', code: 'required' });
  else if (!parseTime(time)) errors.push({ field: 'remindTime', code: 'invalid' });
  if (errors.length) return errors;
  const at = reminderDate(`${date}T${parseTime(time)}`)!;
  return at.getTime() > now.getTime() ? [] : [{ field: 'remindTime', code: 'past' }];
}

/** What is stored: `YYYY-MM-DDTHH:mm`, or null when off. Call after validateReminder returned []. */
export function cleanReminder(r: ReminderDraft): LocalDateTime | null {
  return r.on ? `${r.date.trim()}T${parseTime(r.time)}` : null;
}
