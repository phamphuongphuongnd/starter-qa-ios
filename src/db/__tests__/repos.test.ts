/** @jest-environment node */
import { readFileSync } from 'fs';
import { join } from 'path';

import { rawRows, rawRun } from '../raw';
import { TABLE_NAMES, countDataJson, deleteAllRows, dumpAll, dumpJson, replaceAllDataJson } from '../repos/data';
import { getNote, listNotes, noteFilePaths } from '../repos/notes';
import { DEFAULT_SETTINGS, getSetting, getSettings, resetSettings, updateSettings } from '../repos/settings';
import { makeTestDb } from '../testing/testDb';

jest.mock('../client', () => ({ expoDb: {}, sqlite: {} }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../../../drizzle/migrations', () => ({ __esModule: true, default: {} }));
// eslint-disable-next-line import/first
import { REQUIRED_TABLES, assertSchema } from '../migrate';

describe('schema after the migrations', () => {
  it('has every table and column (STARTER: the app\'s own tables)', () => {
    const db = makeTestDb();
    expect([...REQUIRED_TABLES].sort()).toEqual([...TABLE_NAMES].sort());
    const cols = (t: string) => rawRows<{ name: string }>(db, `pragma table_info("${t}")`).map((r) => r.name);
    expect(cols('notes')).toEqual('id title body amount_cents date photo_path created_at updated_at remind_at'.split(' '));
    expect(cols('settings')).toEqual(['key', 'value']);
    expect(() => assertSchema({ getAllSync: <T,>(s: string) => rawRows(db, s) as T[] } as never)).not.toThrow();
  });

  it('the bundled migration creates exactly the app tables (no other app’s SQL)', () => {
    const sqlText = readFileSync(join(__dirname, '../../../drizzle/0000_init.sql'), 'utf8');
    expect([...sqlText.matchAll(/CREATE TABLE `([a-z_]+)`/g)].map((m) => m[1]).sort()).toEqual([...REQUIRED_TABLES].sort());
  });
});

describe('settings', () => {
  it('defaults for keys never written; written values read back', () => {
    const db = makeTestDb();
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    updateSettings(db, { themeMode: 'dark', onboarded: true, seenTips: ['home.intro'], lastBackupBytes: 1234 });
    expect(getSettings(db)).toMatchObject({ themeMode: 'dark', onboarded: true, seenTips: ['home.intro'], lastBackupBytes: 1234 });
    resetSettings(db, ['themeMode']);
    expect(getSetting(db, 'themeMode')).toBe('system');
  });

  it('a damaged or out-of-range value reads as its default; unknown keys are ignored', () => {
    const db = makeTestDb();
    rawRun(db, `insert into settings (key, value) values ('themeMode', '"purple"'), ('onboarded', 'not json'), ('lastBackupBytes', '-5'), ('device.x', 'y'), ('old', '1')`);
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('whole database', () => {
  function seed() {
    const db = makeTestDb();
    rawRun(
      db,
      `insert into notes (title, body, amount_cents, date, photo_path, created_at) values
        ('It''s "mine"', 'line 1
line 2', 1250, '2026-12-01', 'photos/n-1.jpg', '2026-12-01T00:00:00Z'),
        ('No photo', '', null, '2026-12-02', null, '2026-12-02T00:00:00Z')`,
    );
    updateSettings(db, { themeMode: 'dark', onboarded: true });
    return db;
  }

  it('notes repo: newest first, paths of their files', () => {
    const db = seed();
    expect(listNotes(db).map((n) => n.title)).toEqual(['No photo', 'It\'s "mine"']);
    expect(getNote(db, 1)).toMatchObject({ amountCents: 1250, photoPath: 'photos/n-1.jpg' });
    expect(noteFilePaths(db)).toEqual(['photos/n-1.jpg']);
  });

  it('dumpJson = JSON.stringify(dumpAll) minus the skipped settings and device.* rows, with counts', async () => {
    const db = seed();
    rawRun(db, `insert into settings (key, value) values ('device.backupKey', 'secret')`);
    const { json, counts } = await dumpJson(db, { skipSettings: ['onboarded'] });
    const all = dumpAll(db);
    expect(JSON.parse(json as string)).toEqual({ ...all, settings: all.settings.filter((s) => s.key !== 'onboarded' && !s.key.startsWith('device.')) });
    expect(counts).toEqual({ notes: 2, settings: 1 });
    expect(await countDataJson(db, json)).toEqual({ notes: 2 });
    expect(await countDataJson(db, '{"nope":1}')).toBeNull();
    expect(await countDataJson(db, 'not json')).toBeNull();
  });

  it('replaceAllDataJson restores every table exactly', async () => {
    const src = seed();
    const { json } = await dumpJson(src, { skipSettings: [] }, 'bytes');
    const target = makeTestDb();
    rawRun(target, `insert into notes (title, date) values ('old', '2026-01-01')`);
    await replaceAllDataJson(target, json, (rows) => rows);
    expect(dumpAll(target)).toEqual(dumpAll(src));
  });

  it('a row that can’t be trusted rolls the whole restore back (ROW_RULES)', async () => {
    const src = seed();
    const target = seed();
    const before = dumpAll(target);
    const good = dumpAll(src);
    const note = good.notes[0]!;
    const bad: Record<string, unknown>[] = [
      { notes: [{ id: 1, body: 'x' }] }, // no title / date
      { notes: [{ ...note, photoPath: '../databases/starter.db' }] },
      { notes: [{ ...note, photoPath: 'photos/../../x.jpg' }] },
      { notes: [{ ...note, photoPath: 'incoming/x.jpg' }] },
      { notes: [{ ...note, date: 'yesterday' }] },
      { notes: [{ ...note, amountCents: 'a lot' }] },
    ];
    for (const patch of bad) {
      await expect(replaceAllDataJson(target, JSON.stringify({ ...good, ...patch }), (rows) => rows).then(() => JSON.stringify(patch))).rejects.toThrow();
      expect(dumpAll(target)).toEqual(before);
    }
  });

  it('deleteAllRows empties every table and restarts ids', () => {
    const db = seed();
    deleteAllRows(db);
    for (const t of TABLE_NAMES) expect(rawRows(db, `select * from ${t}`)).toHaveLength(0);
    rawRun(db, `insert into notes (title, date) values ('x', '2026-12-08')`);
    expect(rawRows<{ id: number }>(db, 'select id from notes')[0]!.id).toBe(1);
  });
});
