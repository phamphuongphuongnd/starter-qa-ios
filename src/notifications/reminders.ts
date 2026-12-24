/**
 * STARTER demo: WHAT the app reminds of — the one file of the block an app rewrites (the rest is generic). Here: each note's
 * "Remind me" (notes.remind_at) → one notification "<title>" / "<first line of the note>", tap → that note.
 * An app with other reminders (a due day, a weekly check) builds them here from its own tables, with `notificationId(kind, key)`.
 */
import { listUpcomingReminders } from '@/db/repos/notes';
import type { AppDb } from '@/db/types';
import { localDateTime, reminderDate } from '@/domain/reminders';
import { t } from '@/i18n';
import { routes } from '@/routes';

import { MAX_SCHEDULED, notificationId } from './plan';
import type { LocalNotification } from './types';

/**
 * Tables whose change re-plans. `settings` too: "Delete all data" empties `notes` with one `delete from` — SQLite's truncate
 * optimisation sends no change event for it — and writes a setting in the same transaction (src/db/repos/data.ts deleteAllRows).
 * A restore announces every table itself (backup service `tablesChanged`).
 */
export const WATCHED_TABLES = ['notes', 'settings'] as const;

export interface ReminderRow {
  id: number;
  title: string;
  body: string;
  remindAt: string;
}

const firstLine = (s: string) => s.trim().split('\n')[0]!.trim().slice(0, 120);

export function planNoteReminders(rows: readonly ReminderRow[]): LocalNotification[] {
  return rows.flatMap((r) => {
    const at = reminderDate(r.remindAt);
    if (!at) return [];
    return [{ id: notificationId('note', r.id), title: r.title, body: firstLine(r.body) || t('notifications:note.body'), at, url: routes.note(r.id) as string }];
  });
}

/** The plan as it is in the database now (reminders from this minute on; sync drops what is not after `now`). */
export function readReminderPlan(db: AppDb, now: Date): LocalNotification[] {
  return planNoteReminders(listUpcomingReminders(db, localDateTime(now), MAX_SCHEDULED));
}
