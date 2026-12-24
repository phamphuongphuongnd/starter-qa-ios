/**
 * Drizzle schema. STARTER: `notes` is the demo table — replace it with the app's own tables (keep `settings`).
 * After the first release a change = a NEW migration file (`npm run db:generate`), never a rewrite of one a device has
 * run (fact metro-cache-shared-migrations); then add the table to REQUIRED_TABLES in migrate.ts, to TABLES and ROW_RULES
 * in repos/data.ts.
 *
 * Every column a later app version adds needs a SQL default (or must be nullable): restoring a backup made by an older
 * version leaves it out (src/backup/__tests__/oldBackup.test.ts).
 * File paths are stored RELATIVE to the app's document directory (`photos/…`): an iOS reinstall or a restore on another
 * phone moves the container, absolute URIs would break (A010).
 */
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/** STARTER demo: a note with an optional photo. AUTOINCREMENT: an id is never reused. */
export const notes = sqliteTable(
  'notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    /** Money in integer cents (fact money-precision); null = none. */
    amountCents: integer('amount_cents'),
    /** YYYY-MM-DD, the phone's local day. */
    date: text('date').notNull(),
    /** Relative: `photos/n-….jpg`; null = no photo. */
    photoPath: text('photo_path'),
    /** "Remind me" (notifications block): the phone's local wall time `YYYY-MM-DDTHH:mm`; null = no reminder. */
    remindAt: text('remind_at'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [index('notes_date_idx').on(t.date, t.createdAt), index('notes_remind_idx').on(t.remindAt)],
);

/** Key → JSON value (repos/settings.ts lists the keys and defaults). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
