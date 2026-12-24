/** @jest-environment node */
/**
 * White-box: both sides of every branch in src/db/raw.ts, src/db/repos/*.ts and src/db/migrate.ts that the behaviour
 * tests leave on one side. The phone's driver (expo-sqlite: prepareSync / executeSync, the async API, the statement
 * cache's `inner`) is played by a fake over a real better-sqlite3 database; `hook` makes a query return what SQLite
 * never would (no row) or fail, to reach the defensive fallbacks.
 */
import type Database from 'better-sqlite3';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { BOOL, JSON_, OTHER, PLAIN, columnKinds, mapperOf, rawAll, rawGet, rawGetAsync, rawInsert, rawInsertRow, rawRows, rawRowsAsync, rawRun, rawRunAsync, rawUpdate, rawValue } from '../raw';
import { countDataJson, dumpAll, dumpJson, replaceAllData, replaceAllDataJson } from '../repos/data';
import { countNotes, getNote, insertNote, listNotes } from '../repos/notes';
import { getSetting, getSettings, updateSettings } from '../repos/settings';
import { notes, settings } from '../schema';
import { makeTestDb } from '../testing/testDb';
import type { AppDb } from '../types';

jest.mock('../client', () => ({ expoDb: {}, sqlite: { getFirstSync: jest.fn(), getAllSync: jest.fn(), execSync: jest.fn() } }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../../../drizzle/migrations', () => ({ __esModule: true, default: {} }));
// eslint-disable-next-line import/first
import { migrate as expoMigrate } from 'drizzle-orm/expo-sqlite/migrator';
// eslint-disable-next-line import/first
import { SCHEMA_VERSION, ensureMigrated, migrateIfNeeded } from '../migrate';

type Row = Record<string, unknown>;
/** Returns rows to answer `sql` itself (`[]` = no row), or undefined to let SQLite answer. May throw. */
type Hook = (sql: string, params: readonly unknown[]) => Row[] | undefined;

/**
 * An expo-sqlite-shaped client over a migrated in-memory database.
 * `caches`: marked like stmtCache.ts's client. `async`: 'own' = the async API on the client (a plain expo-sqlite
 * database), 'inner' = on `client.inner` (stmtCache.ts), 'runOnly' = only runAsync (not a usable async client).
 */
function expoDb(opts: { caches?: boolean; async?: 'own' | 'inner' | 'runOnly'; hook?: Hook } = {}) {
  const base = makeTestDb();
  const sqlite = (base as unknown as { session: { client: Database.Database } }).session.client;
  const prepared: string[] = [];
  const asyncCalls: string[] = [];
  let resets = 0;
  const exec = (s: string, params: readonly unknown[]): Row[] => {
    const own = opts.hook?.(s, params);
    if (own) return own;
    const st = sqlite.prepare(s);
    const p = params.map((v) => (v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v) : v));
    if (st.reader) return st.all(...p) as Row[];
    st.run(...p);
    return [];
  };
  const client: Record<string, unknown> = {
    prepareSync(s: string) {
      prepared.push(s);
      return {
        executeSync(params: unknown[]) {
          const rows = exec(s, params);
          return { getAllSync: () => rows, getFirstSync: () => rows[0] ?? null, resetSync: () => void resets++ };
        },
      };
    },
  };
  const asyncApi = {
    runAsync: async (s: string, p: unknown[]) => {
      asyncCalls.push(s);
      exec(s, p);
    },
    getFirstAsync: async (s: string, p: unknown[]) => {
      asyncCalls.push(s);
      return exec(s, p)[0] ?? null;
    },
    getAllAsync: async (s: string, p: unknown[]) => {
      asyncCalls.push(s);
      return exec(s, p);
    },
  };
  if (opts.caches) client.cachesStatements = true;
  if (opts.async === 'own') Object.assign(client, asyncApi);
  if (opts.async === 'inner') client.inner = asyncApi;
  if (opts.async === 'runOnly') client.runAsync = asyncApi.runAsync;
  const db = { session: { client } } as unknown as AppDb;
  return { db, base, prepared, asyncCalls, resets: () => resets };
}

const NOTE = { title: 'T', body: '', amountCents: null, date: '2026-12-01', photoPath: null, remindAt: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };

// ------------------------------------------------------------------------------------------------ raw.ts: connection

describe('raw.ts connOf — expo-sqlite client (prepareSync)', () => {
  it('L50 true / L54 false / L56 both: a client without its own cache gets one prepare per SQL text, reused', () => {
    const f = expoDb();
    expect([rawValue(f.db, 'select 1'), rawValue(f.db, 'select 1'), rawValue(f.db, 'select 2')]).toEqual([1, 1, 2]);
    expect(f.prepared).toEqual(['select 1', 'select 2']);
  });

  it('L54 true: a client that caches statements itself (stmtCache) is asked on every call', () => {
    const f = expoDb({ caches: true });
    rawValue(f.db, 'select 1');
    rawValue(f.db, 'select 1');
    expect(f.prepared).toEqual(['select 1', 'select 1']);
  });

  it('L64 both: get → the row, or undefined for no row; the statement is reset after both', () => {
    const f = expoDb();
    expect(rawGet(f.db, 'select 5 as v', [], (r) => r.v)).toBe(5);
    expect(rawGet(f.db, 'select 5 as v where 0', [], (r) => r.v)).toBeNull();
    expect(f.resets()).toBe(2);
  });

  it('L107 false: rawValue of a query with no row is undefined (not the first column of nothing)', () => {
    expect(rawValue(makeTestDb(), 'select 1 where 0')).toBeUndefined();
    expect(rawValue(expoDb().db, 'select 1 where 0')).toBeUndefined();
  });

  it('writes and reads through the expo path reach the same database (insert returning id, update, all, rows)', () => {
    const f = expoDb();
    const id = rawInsert(f.db, notes, NOTE);
    rawUpdate(f.db, notes, id, { title: 'U' });
    expect(rawAll(f.db, 'select * from "notes"', [], mapperOf(notes)).map((n) => n.title)).toEqual(['U']);
    expect(rawRows(f.db, 'select "id" from "notes"')).toEqual([{ id }]);
    expect(getNote(f.base, id)?.title).toBe('U');
  });
});

describe('raw.ts asyncOf — the async API (off the JS thread)', () => {
  it('L131 true, L141/L147/L153 true: an expo database with runAsync + getFirstAsync runs everything async', async () => {
    const f = expoDb({ async: 'own' });
    await rawRunAsync(f.db, 'insert into "settings" ("key", "value") values (?, ?)', ['k', '1']);
    expect(await rawGetAsync(f.db, 'select count(*) as n from "settings"')).toEqual({ n: 1 }); // L145 default params
    expect(await rawRowsAsync(f.db, 'select "key" from "settings"')).toEqual([{ key: 'k' }]);
    expect(f.asyncCalls).toHaveLength(3);
    expect(f.prepared).toEqual([]); // the sync path was never used
  });

  it('L147 `?? undefined` both: a row → the row, null → undefined', async () => {
    const f = expoDb({ async: 'own' });
    expect(await rawGetAsync(f.db, 'select 7 as v', [])).toEqual({ v: 7 });
    expect(await rawGetAsync(f.db, 'select 7 as v where 0', [])).toBeUndefined();
  });

  it('stmtCache client: the async API is found on `inner`', async () => {
    const f = expoDb({ caches: true, async: 'inner' });
    await rawRunAsync(f.db, 'insert into "settings" ("key", "value") values (?, ?)', ['k', '1']);
    expect(f.asyncCalls).toEqual(['insert into "settings" ("key", "value") values (?, ?)']);
    expect(getSetting(f.base, 'onboarded')).toBe(false);
    expect(rawValue(f.base, 'select "value" from "settings" where "key" = ?', ['k'])).toBe('1');
  });

  it('L131 `&&` false: runAsync without getFirstAsync is not an async client → the sync path', async () => {
    const f = expoDb({ async: 'runOnly' });
    await rawRunAsync(f.db, 'insert into "settings" ("key", "value") values (?, ?)', ['k', '1']);
    expect(await rawGetAsync(f.db, 'select "value" as v from "settings"')).toEqual({ v: '1' });
    expect(await rawRowsAsync(f.db, 'select "key" from "settings"')).toEqual([{ key: 'k' }]);
    expect(f.asyncCalls).toEqual([]);
    expect(f.prepared).toHaveLength(3);
  });
});

// ------------------------------------------------------------------------------------------------ raw.ts: mapping

const kinds = sqliteTable('kinds', {
  id: integer('id').primaryKey(),
  flag: integer('flag', { mode: 'boolean' }),
  meta: text('meta', { mode: 'json' }),
  ratio: real('ratio'),
  at: integer('at', { mode: 'timestamp' }),
  label: text('label'),
});

describe('raw.ts columnKinds / mapperOf — every column kind', () => {
  it('L172 every side: boolean → BOOL, json → JSON_, integer / real / text → PLAIN, anything else (timestamp) → OTHER', () => {
    expect(columnKinds(kinds).map((c) => [c.key, c.name, c.kind])).toEqual([
      ['id', 'id', PLAIN],
      ['flag', 'flag', BOOL],
      ['meta', 'meta', JSON_],
      ['ratio', 'ratio', PLAIN],
      ['at', 'at', OTHER],
      ['label', 'label', PLAIN],
    ]);
  });

  it('L196 every side: null, plain, boolean (1 / 0), JSON text parsed, OTHER through the column\'s own decoder', () => {
    const map = mapperOf(kinds);
    expect(map({ id: 1, flag: 1, meta: '{"a":[1]}', ratio: 0.5, at: 1_700_000_000, label: null })).toEqual({
      id: 1,
      flag: true,
      meta: { a: [1] },
      ratio: 0.5,
      at: new Date(1_700_000_000_000),
      label: null,
    });
    expect(map({ id: 2, flag: 0, meta: null, ratio: null, at: null, label: 'x' })).toEqual({ id: 2, flag: false, meta: null, ratio: null, at: null, label: 'x' });
    expect(mapperOf(kinds)).toBe(map); // built once per table
  });

  it('L194 true: a column the SELECT did not return stays absent (lean list queries)', () => {
    const out = mapperOf(kinds)({ id: 3, label: 'only' });
    expect(out).toEqual({ id: 3, label: 'only' });
    expect('flag' in out).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ raw.ts: writes

describe('raw.ts insert / update — only the fields given', () => {
  it('L232 true: an unknown key and an undefined field are left out of the INSERT (the SQL default applies)', () => {
    const db = makeTestDb();
    const id = rawInsert(db, notes, { ...NOTE, body: undefined, bogus: 1 } as never);
    expect(rawRows(db, 'select "body" from "notes" where "id" = ?', [id])).toEqual([{ body: '' }]);
  });

  it('L251 true: rawInsertRow with an `on conflict` clause upserts; without it a duplicate key throws', () => {
    const db = makeTestDb();
    const upsert = 'on conflict ("key") do update set "value" = excluded."value"';
    rawInsertRow(db, settings, { key: 'k', value: '1' }, upsert);
    rawInsertRow(db, settings, { key: 'k', value: '2' }, upsert);
    expect(rawRows(db, 'select * from "settings"')).toEqual([{ key: 'k', value: '2' }]);
    expect(() => rawInsertRow(db, settings, { key: 'k', value: '3' })).toThrow(/UNIQUE/);
  });

  it('L262 true: rawUpdate skips unknown keys, undefined values and the id', () => {
    const db = makeTestDb();
    const id = insertNote(db, { ...NOTE, body: 'keep' });
    rawUpdate(db, notes, id, { id: 99, title: 'New', body: undefined, bogus: 1 } as never);
    expect(getNote(db, id)).toMatchObject({ id, title: 'New', body: 'keep' });
    expect(getNote(db, 99)).toBeNull();
  });

  it('L266 true: nothing left to set → no UPDATE is even prepared', () => {
    const f = expoDb();
    const id = rawInsert(f.db, notes, NOTE);
    rawUpdate(f.db, notes, id, { id: 5, body: undefined } as never);
    expect(f.prepared.some((s) => s.startsWith('update'))).toBe(false);
    expect(getNote(f.base, id)).toMatchObject({ id, title: 'T' });
  });
});

// ------------------------------------------------------------------------------------------------ repos

describe('repos/notes countNotes', () => {
  it('L30 left side: the count SQLite returns', () => {
    const db = makeTestDb();
    insertNote(db, NOTE);
    insertNote(db, NOTE);
    expect(countNotes(db)).toBe(2);
  });

  it('L30 `?? 0`: a driver that returns no row counts as 0', () => {
    const f = expoDb({ hook: (s) => (s.startsWith('select count(*) from "notes"') ? [] : undefined) });
    insertNote(f.db, NOTE);
    expect(countNotes(f.db)).toBe(0);
    expect(listNotes(f.db)).toHaveLength(1);
  });
});

describe('repos/settings normalisation', () => {
  const put = (db: AppDb, key: string, json: string) =>
    rawRun(db, 'insert into "settings" ("key", "value") values (?, ?) on conflict ("key") do update set "value" = excluded."value"', [key, json]);

  it('L119 false: seenTips that is not an array reads as [] ; an array keeps only known tip ids', () => {
    const db = makeTestDb();
    put(db, 'seenTips', '"home.intro"');
    expect(getSetting(db, 'seenTips')).toEqual([]);
    put(db, 'seenTips', '["home.intro","gone.tip"]');
    expect(getSettings(db).seenTips).toEqual(['home.intro']);
  });

  it('L125 both: restoreId must be a non-empty string, else null', () => {
    const db = makeTestDb();
    for (const bad of ['""', '5', 'null', '{}']) {
      put(db, 'restoreId', bad);
      expect(getSetting(db, 'restoreId')).toBeNull();
    }
    put(db, 'restoreId', '"r-1"');
    expect(getSetting(db, 'restoreId')).toBe('r-1');
  });

  it('deletePending L114: a string journal is kept, anything else becomes null; non-string files are dropped', () => {
    const db = makeTestDb();
    put(db, 'deletePending', JSON.stringify({ token: 't', files: ['photos/a.jpg', 7], journal: '{"j":1}' }));
    expect(getSetting(db, 'deletePending')).toEqual({ token: 't', files: ['photos/a.jpg'], journal: '{"j":1}' });
    put(db, 'deletePending', JSON.stringify({ token: 't', files: [], journal: 3 }));
    expect(getSetting(db, 'deletePending')).toEqual({ token: 't', files: [], journal: null });
  });

  it('L157 true: updateSettings writes nothing for an undefined value or an unknown key', () => {
    const db = makeTestDb();
    updateSettings(db, { themeMode: undefined, bogus: true, onboarded: true } as never);
    expect(rawRows(db, 'select "key" from "settings" order by "key"')).toEqual([{ key: 'onboarded' }]);
  });
});

describe('repos/data replaceAllData (parsed dump)', () => {
  it('L58 both: a table missing from the dump is emptied, a present one is written', () => {
    const db = makeTestDb();
    updateSettings(db, { onboarded: true });
    insertNote(db, { ...NOTE, title: 'old' });
    replaceAllData(db, { notes: [{ ...NOTE, id: 7, title: 'restored' }] });
    expect(dumpAll(db)).toEqual({ notes: [{ ...NOTE, id: 7, title: 'restored' }], settings: [] });
  });
});

describe('repos/data dumpJson — what the driver returns', () => {
  const hooked = (row: Row[] | undefined) => expoDb({ async: 'own', hook: (s) => (s.includes(' as "json"') ? row : undefined) });

  it('L117 `!r`: no row → "no result"', async () => {
    await expect(dumpJson(hooked([]).db, { skipSettings: [] })).rejects.toThrow('dumpJson: no result');
  });

  it('L117 bytes asked but text returned, text asked but bytes returned → "no result"', async () => {
    await expect(dumpJson(hooked([{ json: '{}' }]).db, { skipSettings: [] }, 'bytes')).rejects.toThrow('dumpJson: no result');
    await expect(dumpJson(hooked([{ json: new Uint8Array([123, 125]) }]).db, { skipSettings: [] }, 'text')).rejects.toThrow('dumpJson: no result');
  });

  it('L117 bytes asked and bytes returned → accepted (real SQLite through the async API)', async () => {
    const f = expoDb({ async: 'own' });
    insertNote(f.base, NOTE);
    const { json, counts } = await dumpJson(f.db, { skipSettings: [] }, 'bytes');
    expect(json).toBeInstanceOf(Uint8Array);
    expect(JSON.parse(new TextDecoder().decode(json as Uint8Array))).toEqual(dumpAll(f.base));
    expect(counts).toEqual({ notes: 1, settings: 0 });
  });

  it('L119 `?? 0`: a count column missing from the row reads 0', async () => {
    expect(await dumpJson(hooked([{ json: '{}' }]).db, { skipSettings: [] })).toEqual({ json: '{}', counts: { notes: 0, settings: 0 } });
  });
});

describe('repos/data countDataJson', () => {
  it('L145 `?? 0`: a count column missing from the row reads 0', async () => {
    const f = expoDb({ async: 'own', hook: (s) => (s.includes('json_valid') ? [{ ok: 1, top: 'object', s: 'array' }] : undefined) });
    expect(await countDataJson(f.db, '{"settings":[]}')).toEqual({ notes: 0 });
  });

  it('L145 left side: the count SQLite returns', async () => {
    expect(await countDataJson(makeTestDb(), JSON.stringify({ notes: [{}, {}, {}], settings: [] }))).toEqual({ notes: 3 });
  });
});

describe('repos/data replaceAllDataJson — branches of the SQLite restore', () => {
  const keep = (rows: { key: string; value: string }[]) => rows;
  const row = (over: Record<string, unknown> = {}) => ({ title: 'R', body: 'b', amountCents: 5, date: '2026-12-02', photoPath: null, ...over });

  it('L218 true: a table with no rows in the file is left empty (nothing inserted)', async () => {
    const db = makeTestDb();
    insertNote(db, NOTE);
    await replaceAllDataJson(db, JSON.stringify({ notes: [], settings: [{ key: 'onboarded', value: 'true' }] }), keep);
    expect(countNotes(db)).toBe(0);
    expect(getSetting(db, 'onboarded')).toBe(true);
  });

  it('L235 false: rows with different properties are inserted row by row (the missing property takes its default)', async () => {
    const db = makeTestDb();
    const { body: _omit, ...noBody } = row({ title: 'first' });
    await replaceAllDataJson(db, JSON.stringify({ notes: [noBody, row({ title: 'second', body: 'B2' })], settings: [] }), keep);
    expect(rawRows(db, 'select "title", "body" from "notes" order by "id"')).toEqual([
      { title: 'first', body: '' },
      { title: 'second', body: 'B2' },
    ]);
  });

  it('L245 true + `?? e`: a non-constraint failure (thrown without .message) is rethrown and everything rolls back', async () => {
    const f = expoDb({
      async: 'own',
      hook: (s) => {
        if (s.startsWith('insert into "notes"')) throw 'disk I/O error';
        return undefined;
      },
    });
    insertNote(f.base, { ...NOTE, title: 'before' });
    await expect(replaceAllDataJson(f.db, JSON.stringify({ notes: [row()], settings: [] }), keep)).rejects.toBe('disk I/O error');
    expect(listNotes(f.base).map((n) => n.title)).toEqual(['before']);
  });

  it('L245 false: a constraint failure in the bulk insert falls back to row by row (which then names the bad row)', async () => {
    const db = makeTestDb();
    insertNote(db, { ...NOTE, title: 'before' });
    await expect(replaceAllDataJson(db, JSON.stringify({ notes: [row(), row({ title: null })], settings: [] }), keep)).rejects.toThrow(/NOT NULL/);
    expect(listNotes(db).map((n) => n.title)).toEqual(['before']);
  });

  it('L217 `?? 0`: no count row for a table → treated as empty, the table stays empty', async () => {
    const f = expoDb({ async: 'own', hook: (s) => (s.startsWith('select count(*) as n from temp.restore_rows') ? [] : undefined) });
    await replaceAllDataJson(f.db, JSON.stringify({ notes: [row()], settings: [{ key: 'onboarded', value: 'true' }] }), keep);
    expect(countNotes(f.base)).toBe(0);
    expect(getSetting(f.base, 'onboarded')).toBe(true);
  });

  it('L233 `?? 0`: no row from the property census → every property counts 0 (absent everywhere) → one bulk insert', async () => {
    const f = expoDb({ async: 'own', hook: (s) => (s.includes('coalesce(sum(json_type') ? [] : undefined) });
    await replaceAllDataJson(f.db, JSON.stringify({ notes: [row({ title: 'a' }), row({ title: 'b' })], settings: [] }), keep);
    expect(listNotes(f.base).map((n) => [n.title, n.body, n.amountCents])).toEqual([
      ['b', 'b', 5],
      ['a', 'b', 5],
    ]);
    expect(f.asyncCalls.filter((s) => s.startsWith('insert into "notes"'))).toHaveLength(1);
  });

  it('L208 `?? 0`: no row from the row check → 0 bad rows → the restore commits', async () => {
    const f = expoDb({ async: 'own', hook: (s) => (s.includes('where not coalesce(') ? [] : undefined) });
    await replaceAllDataJson(f.db, JSON.stringify({ notes: [row()], settings: [] }), keep);
    expect(countNotes(f.base)).toBe(1);
  });

  it('L208 left side: a crafted path outside photos/ is counted bad → rollback', async () => {
    const db = makeTestDb();
    await expect(replaceAllDataJson(db, JSON.stringify({ notes: [row({ photoPath: 'photos/../../x' })], settings: [] }), keep)).rejects.toThrow('1 invalid notes rows');
    expect(countNotes(db)).toBe(0);
  });

  it('notifications block: a crafted reminder (not YYYY-MM-DDTHH:mm) is counted bad → rollback; a real one restores', async () => {
    const db = makeTestDb();
    await expect(replaceAllDataJson(db, JSON.stringify({ notes: [row({ remindAt: 'tomorrow' })], settings: [] }), keep)).rejects.toThrow('1 invalid notes rows');
    expect(countNotes(db)).toBe(0);
    await replaceAllDataJson(db, JSON.stringify({ notes: [row({ remindAt: '2026-12-24T09:30' })], settings: [] }), keep);
    expect(countNotes(db)).toBe(1);
  });
});

// ------------------------------------------------------------------------------------------------ migrate.ts

describe('migrate.ts', () => {
  const tables = [{ name: 'notes' }, { name: 'settings' }];

  it('L92 `?? 0`: no PRAGMA row → version 0 → drizzle runs, then user_version is written', async () => {
    const conn = { getFirstSync: jest.fn(() => null), getAllSync: jest.fn(() => tables), execSync: jest.fn() };
    const run = jest.fn(async () => {});
    expect(await migrateIfNeeded(conn as never, run, 3)).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(conn.execSync).toHaveBeenCalledWith('PRAGMA user_version = 3');
  });

  it('ensureMigrated: a failure is not remembered (next call retries); a success is shared by later calls', async () => {
    const mockConn = (jest.requireMock('../client') as { sqlite: Record<'getFirstSync' | 'getAllSync' | 'execSync', jest.Mock> }).sqlite;
    mockConn.getFirstSync.mockReturnValue({ user_version: 0 });
    mockConn.getAllSync.mockReturnValue(tables);
    const m = expoMigrate as jest.Mock;
    m.mockRejectedValueOnce(new Error('disk full'));
    await expect(ensureMigrated()).rejects.toThrow('disk full');
    m.mockResolvedValue(undefined);
    const p = ensureMigrated();
    await expect(p).resolves.toBeUndefined();
    expect(ensureMigrated()).toBe(p);
    expect(m).toHaveBeenCalledTimes(2);
    expect(mockConn.execSync).toHaveBeenCalledWith(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
});
