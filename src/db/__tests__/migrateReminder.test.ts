/**
 * Migration 0001 (notes.remind_at, notifications block) on a database that already has data: a phone on the first schema
 * with 500 notes gets the column (null = no reminder), keeps every row, and the backup's schema number moves with it.
 */
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import bundled from '../../../drizzle/meta/_journal.json';
import { listUpcomingReminders } from '../repos/notes';
import * as schema from '../schema';
import type { AppDb } from '../types';

const DRIZZLE = join(__dirname, '../../../drizzle');

it('0000 → 0001 on 500 notes: every row kept, remind_at null, the index there; reminders can be set after', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starter-mig-'));
  try {
    // The app as it shipped before the block: only 0000 in its bundle.
    cpSync(DRIZZLE, dir, { recursive: true });
    const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8'));
    journal.entries = journal.entries.filter((e: { tag: string }) => e.tag === '0000_init');
    writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify(journal));

    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: dir });
    const insert = sqlite.prepare('insert into notes (title, body, date) values (?, ?, ?)');
    sqlite.transaction(() => {
      for (let i = 0; i < 500; i++) insert.run(`Note ${i}`, 'b', '2026-12-01');
    })();
    expect(sqlite.prepare('pragma table_info(notes)').all().map((c) => (c as { name: string }).name)).not.toContain('remind_at');

    // The new version's bundle: 0001 runs once.
    migrate(db, { migrationsFolder: DRIZZLE });
    expect((sqlite.prepare('select count(*) n, count(remind_at) r from notes').get() as { n: number; r: number })).toEqual({ n: 500, r: 0 });
    expect(sqlite.prepare("select name from sqlite_master where type = 'index' and name = 'notes_remind_idx'").get()).toBeTruthy();
    sqlite.prepare("update notes set remind_at = '2026-12-24T09:30' where id = 7").run();
    expect(listUpcomingReminders(db as unknown as AppDb, '2026-12-24T00:00', 60).map((r) => r.id)).toEqual([7]);
    migrate(db, { migrationsFolder: DRIZZLE }); // again: nothing to do
    expect((sqlite.prepare('select count(*) n from notes').get() as { n: number }).n).toBe(500);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('the schema number (migrate.ts user_version, backup/stream.ts `schema`) = the journal length: 2 — an older app refuses a newer backup', () => {
  expect(bundled.entries.map((e) => e.tag)).toEqual(['0000_init', '0001_note_reminder']);
});
