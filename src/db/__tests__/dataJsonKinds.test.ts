/** @jest-environment node */
/**
 * White-box, src/db/repos/data.ts with column kinds the demo schema does not have (an app's own tables will): a
 * boolean column and a JSON column in `notes`. The schema is swapped for one with them; the database is created to
 * match (no migration). Covers rowJsonSql's BOOL / JSON_ rendering and insertFromRows' JSON_ expression + the census of
 * a nullable column that has a default.
 */
import Database from 'better-sqlite3';

import { rawRows } from '../raw';
import { dumpAll, dumpJson, replaceAllDataJson } from '../repos/data';
import type { AppDb } from '../types';

jest.mock('../schema', () => {
  const { integer, sqliteTable, text } = jest.requireActual('drizzle-orm/sqlite-core') as typeof import('drizzle-orm/sqlite-core');
  return {
    notes: sqliteTable('notes', {
      id: integer('id').primaryKey({ autoIncrement: true }),
      title: text('title').notNull(),
      body: text('body').notNull().default(''),
      amountCents: integer('amount_cents'),
      date: text('date').notNull(),
      photoPath: text('photo_path'),
      /** Nullable with a default: always in the census. */
      pinned: integer('pinned', { mode: 'boolean' }).default(false),
      tags: text('tags', { mode: 'json' }),
    }),
    settings: sqliteTable('settings', { key: text('key').primaryKey(), value: text('value').notNull() }),
  };
});

function makeDb(): AppDb {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
    create table notes (id integer primary key autoincrement, title text not null, body text not null default '',
      amount_cents integer, date text not null, photo_path text, pinned integer default 0, tags text, remind_at text);
    create table settings (key text primary key, value text not null);`);
  return { session: { client: sqlite } } as unknown as AppDb;
}

const seed = (db: AppDb) => {
  const ins = (db as unknown as { session: { client: Database.Database } }).session.client.prepare(
    'insert into notes (title, body, amount_cents, date, photo_path, pinned, tags) values (?, ?, ?, ?, ?, ?, ?)',
  );
  ins.run('yes', 'b', 100, '2026-12-01', 'photos/a.jpg', 1, '["a","b"]');
  ins.run('no', '', null, '2026-12-02', null, 0, '{"k":1}');
  ins.run('unknown', '', null, '2026-12-03', null, null, null);
};

it('rowJsonSql L79 BOOL + JSON_: dumpJson renders true / false / null and JSON values exactly like JSON.stringify(dumpAll)', async () => {
  const db = makeDb();
  seed(db);
  const all = dumpAll(db);
  expect(all.notes.map((n) => [(n as Record<string, unknown>).pinned, (n as Record<string, unknown>).tags])).toEqual([
    [true, ['a', 'b']],
    [false, { k: 1 }],
    [null, null],
  ]);
  const { json, counts } = await dumpJson(db, { skipSettings: [] });
  expect(json).toBe(JSON.stringify(all));
  expect(counts).toEqual({ notes: 3, settings: 0 });
});

it('insertFromRows L233 census of a nullable-with-default column present in every row + L236 JSON_ expression: round trip is exact', async () => {
  const db = makeDb();
  seed(db);
  const before = dumpAll(db);
  const { json } = await dumpJson(db, { skipSettings: [] });
  const target = makeDb();
  await replaceAllDataJson(target, json, (rows) => rows);
  expect(dumpAll(target)).toEqual(before);
  // JSON stored as JSON text (not a quoted string), booleans as 0 / 1, JSON null as SQL NULL.
  expect(rawRows(target, 'select pinned, tags from notes order by id')).toEqual([
    { pinned: 1, tags: '["a","b"]' },
    { pinned: 0, tags: '{"k":1}' },
    { pinned: null, tags: null },
  ]);
});

it('census L233: the default-having column missing from the later rows only → row by row, each missing one takes its default', async () => {
  const db = makeDb();
  const rows = [
    { title: 'a', body: '', date: '2026-12-01', pinned: true, tags: [1] },
    { title: 'b', body: '', date: '2026-12-02' },
  ];
  await replaceAllDataJson(db, JSON.stringify({ notes: rows, settings: [] }), (r) => r);
  expect(rawRows(db, 'select title, pinned, tags from notes order by id')).toEqual([
    { title: 'a', pinned: 1, tags: '[1]' },
    { title: 'b', pinned: 0, tags: null },
  ]);
});
