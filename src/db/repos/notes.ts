/** STARTER demo repo: notes. Raw SQL (fast on the phone, same code in Jest). Replace with the app's own repos. */
import { mapperOf, rawAll, rawGet, rawInsert, rawRows, rawRun, rawUpdate, rawValue } from '../raw';
import { notes } from '../schema';
import type { AppDb, NoteRow, Patch } from '../types';

const mapNote = mapperOf(notes);
const NEWEST = 'order by "date" desc, "created_at" desc, "id" desc';

/** Every note, newest first. */
export function listNotes(db: AppDb): NoteRow[] {
  return rawAll(db, `select * from "notes" ${NEWEST}`, [], mapNote);
}

export function getNote(db: AppDb, id: number): NoteRow | null {
  return rawGet(db, 'select * from "notes" where "id" = ?', [id], mapNote);
}

/** `remindAt` may be left out (no reminder). */
export function insertNote(db: AppDb, row: Omit<NoteRow, 'id' | 'remindAt'> & { remindAt?: string | null }): number {
  return rawInsert(db, notes, row);
}

export function updateNoteRow(db: AppDb, id: number, patch: Patch<NoteRow>): void {
  rawUpdate(db, notes, id, patch);
}

export function deleteNoteRow(db: AppDb, id: number): void {
  rawRun(db, 'delete from "notes" where "id" = ?', [id]);
}

export const countNotes = (db: AppDb) => Number(rawValue(db, 'select count(*) from "notes"') ?? 0);

/** Every file path the notes use (orphan clean-up, storage). */
export function noteFilePaths(db: AppDb): string[] {
  return rawRows<{ p: string }>(db, 'select "photo_path" as "p" from "notes" where "photo_path" is not null').map((r) => r.p);
}

/**
 * Notes with a reminder at or after `from` (local `YYYY-MM-DDTHH:mm`), soonest first, at most `limit` — the notifications
 * block's plan (src/notifications/reminders.ts). Uses notes_remind_idx.
 */
export function listUpcomingReminders(db: AppDb, from: string, limit: number): { id: number; title: string; body: string; remindAt: string }[] {
  return rawRows<{ id: number; title: string; body: string; remindAt: string }>(
    db,
    'select "id", "title", "body", "remind_at" as "remindAt" from "notes" where "remind_at" >= ? order by "remind_at", "id" limit ?',
    [from, limit],
  );
}
