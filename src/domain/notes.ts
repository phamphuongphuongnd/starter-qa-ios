/**
 * STARTER demo domain: what a note form may save. Pure: no React Native, no database. The form shows these errors with
 * the required-field pattern (src/ui/Field.tsx FieldShell: error only after Save was pressed, Save never disabled,
 * focus + announce the first error — pattern-registry "Form có ô bắt buộc").
 */
import { parseMoney } from '@/ui/numberInput';

import { isIsoDate, type IsoDate } from './dates';

export const TITLE_MAX = 80;
export const BODY_MAX = 2000;

export interface NoteDraft {
  title: string;
  body: string;
  /** What is typed in the amount field ("12.50"); '' = none. */
  amount: string;
  date: IsoDate;
}

export type NoteField = 'title' | 'body' | 'amount' | 'date';
export type NoteFieldError = { field: NoteField; code: 'required' | 'tooLong' | 'invalid' | 'tooLarge' | 'future' };

/** Form order: the first error gets the focus. */
export const NOTE_FIELDS: readonly NoteField[] = ['title', 'amount', 'date', 'body'];

export const newNoteDraft = (today: IsoDate): NoteDraft => ({ title: '', body: '', amount: '', date: today });

/** Every error of the draft, in form order. `today` = the phone's local day (a date after it is refused). */
export function validateNote(d: NoteDraft, today: IsoDate): NoteFieldError[] {
  const errors: NoteFieldError[] = [];
  const title = d.title.trim();
  if (!title) errors.push({ field: 'title', code: 'required' });
  else if (Array.from(title).length > TITLE_MAX) errors.push({ field: 'title', code: 'tooLong' }); // an emoji is one (BB-08)
  const money = parseMoney(d.amount);
  if (money.error) errors.push({ field: 'amount', code: money.error });
  if (!isIsoDate(d.date)) errors.push({ field: 'date', code: 'invalid' });
  else if (d.date > today) errors.push({ field: 'date', code: 'future' });
  if (Array.from(d.body.trim()).length > BODY_MAX) errors.push({ field: 'body', code: 'tooLong' });
  return errors.sort((a, b) => NOTE_FIELDS.indexOf(a.field) - NOTE_FIELDS.indexOf(b.field));
}

/**
 * The latest day a note may carry: today — or, when editing, the day it was already saved with if that is later (the clock
 * was set back, a flight west): the user must still be able to change the title without touching the date (B-NE-2).
 */
export const latestAllowedDay = (today: IsoDate, draftDate: string, savedDate?: IsoDate | null): IsoDate =>
  savedDate && draftDate === savedDate && savedDate > today ? savedDate : today;

/** The first field to focus after a failed Save; null = none. */
export const firstErrorField = (errors: readonly NoteFieldError[]): NoteField | null => errors[0]?.field ?? null;

/** What is stored (trimmed; amount in cents). Call after validateNote returned []. */
export function cleanNote(d: NoteDraft): { title: string; body: string; amountCents: number | null; date: IsoDate } {
  return { title: d.title.trim(), body: d.body.trim(), amountCents: parseMoney(d.amount).cents, date: d.date };
}
