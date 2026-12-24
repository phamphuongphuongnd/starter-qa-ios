/** @jest-environment node */
/**
 * White-box, src/db/repos/data.ts when a table has a column SQLite's JSON functions can't render faithfully (kind OTHER:
 * here a blob). dumpJson must refuse (a backup that silently loses a column is worse than none) and the restore must
 * not take the one-statement path for that table.
 */
import Database from 'better-sqlite3';

import { rawRows } from '../raw';
import { dumpJson, replaceAllDataJson } from '../repos/data';
import type { AppDb } from '../types';

jest.mock('../schema', () => {
  const { blob, integer, sqliteTable, text } = jest.requireActual('drizzle-orm/sqlite-core') as typeof import('drizzle-orm/sqlite-core');
  return {
    notes: sqliteTable('notes', {
      id: integer('id').primaryKey({ autoIncrement: true }),
      title: text('title').notNull(),
      body: text('body').notNull().default(''),
      amountCents: integer('amount_cents'),
      date: text('date').notNull(),
      photoPath: text('photo_path'),
      raw: blob('raw', { mode: 'buffer' }),
    }),
    settings: sqliteTable('settings', { key: text('key').primaryKey(), value: text('value').notNull() }),
  };
});

function makeDb(): AppDb {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
    create table notes (id integer primary key autoincrement, title text not null, body text not null default '',
      amount_cents integer, date text not null, photo_path text, raw blob, remind_at text);
    create table settings (key text primary key, value text not null);`);
  return { session: { client: sqlite } } as unknown as AppDb;
}

it('rowJsonSql L75 true → dumpJson L105 true: a table with an OTHER column is refused, naming the table', async () => {
  await expect(dumpJson(makeDb(), { skipSettings: [] })).rejects.toThrow("dumpJson: notes has a column SQLite can't render");
});

it('insertFromRows: a table with an OTHER column is never "uniform" → inserted row by row (same result)', async () => {
  const db = makeDb();
  const rows = [
    { id: 4, title: 'a', body: 'x', amountCents: 1, date: '2026-12-01', photoPath: null },
    { id: 9, title: 'b', body: '', amountCents: null, date: '2026-12-02', photoPath: 'photos/b.jpg' },
  ];
  await replaceAllDataJson(db, JSON.stringify({ notes: rows, settings: [{ key: 'k', value: '1' }] }), (r) => r);
  expect(rawRows(db, 'select id, title, photo_path, raw from notes order by id')).toEqual([
    { id: 4, title: 'a', photo_path: null, raw: null },
    { id: 9, title: 'b', photo_path: 'photos/b.jpg', raw: null },
  ]);
  expect(rawRows(db, 'select * from settings')).toEqual([{ key: 'k', value: '1' }]);
});
