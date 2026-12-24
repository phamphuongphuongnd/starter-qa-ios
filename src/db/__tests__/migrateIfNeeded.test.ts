/** @jest-environment node */
/**
 * Cold start 2026-12-10: drizzle's migrator only runs when `PRAGMA user_version` is not SCHEMA_VERSION. Real SQLite
 * (better-sqlite3) + drizzle's real migrator on the shipped drizzle/ folder (and a copy with a broken migration).
 */
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('../client', () => ({ expoDb: {}, sqlite: {} }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../../../drizzle/migrations', () => ({ __esModule: true, default: {} }));

// eslint-disable-next-line import/first
import { migrateIfNeeded, REQUIRED_TABLES, SCHEMA_VERSION, type MigrateConn } from '../migrate';

const DRIZZLE = join(__dirname, '../../../drizzle');

function open() {
  const sqlite = new Database(':memory:');
  const conn: MigrateConn = {
    getFirstSync: <T,>(sql: string) => (sqlite.prepare(sql).get() ?? null) as T | null,
    getAllSync: <T,>(sql: string) => sqlite.prepare(sql).all() as T[],
    execSync: (sql: string) => void sqlite.exec(sql),
  };
  const runs: string[] = [];
  const drizzleMigrate = (folder = DRIZZLE) => async () => {
    runs.push(folder);
    migrate(drizzle(sqlite), { migrationsFolder: folder });
  };
  const version = () => (sqlite.pragma('user_version', { simple: true }) as number);
  const tables = () => (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
  return { sqlite, conn, runs, drizzleMigrate, version, tables };
}

describe('migrateIfNeeded (PRAGMA user_version fast path)', () => {
  it('SCHEMA_VERSION = the number of migrations drizzle/ ships', () => {
    const journal = JSON.parse(readFileSync(join(DRIZZLE, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] };
    expect(SCHEMA_VERSION).toBe(journal.entries.length);
    expect(SCHEMA_VERSION).toBeGreaterThan(0);
  });

  it('new install: drizzle runs, the tables exist, user_version is set; the next start skips drizzle', async () => {
    const d = open();
    expect(d.version()).toBe(0);
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(true);
    expect(d.tables()).toEqual(expect.arrayContaining([...REQUIRED_TABLES]));
    expect(d.version()).toBe(SCHEMA_VERSION);

    // Next cold start: one pragma read + the table check, no migrator.
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(false);
    expect(d.runs).toHaveLength(1);
  });

  it('a database of the app before this change (migrated, user_version 0): drizzle runs once (applies nothing), then skipped', async () => {
    const d = open();
    migrate(drizzle(d.sqlite), { migrationsFolder: DRIZZLE });
    d.sqlite.prepare("INSERT INTO settings (key, value) VALUES ('onboarded', '1')").run();
    expect(d.version()).toBe(0);
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(true);
    expect(d.version()).toBe(SCHEMA_VERSION);
    expect(d.sqlite.prepare("SELECT value FROM settings WHERE key = 'onboarded'").get()).toEqual({ value: '1' });
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(false);
  });

  it('a migration that fails half-way: rolled back, user_version unchanged → the next start runs it again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'starter-mig-'));
    try {
      cpSync(DRIZZLE, dir, { recursive: true });
      const journalPath = join(dir, 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number; when: number; tag: string; version: string; breakpoints: boolean }[] };
      const last = journal.entries[journal.entries.length - 1]!;
      const next = { ...last, idx: last.idx + 1, when: last.when + 1000, tag: `${String(last.idx + 1).padStart(4, '0')}_next` };
      journal.entries.push(next);
      writeFileSync(journalPath, JSON.stringify(journal));
      const sqlPath = join(dir, `${next.tag}.sql`);
      // First statement works, the second fails: drizzle's transaction must undo the first.
      writeFileSync(sqlPath, 'ALTER TABLE `settings` ADD `extra` text;\n--> statement-breakpoint\nALTER TABLE `no_such_table` ADD `x` text;');

      const d = open();
      await migrateIfNeeded(d.conn, d.drizzleMigrate()); // the app at the shipped version
      expect(d.version()).toBe(SCHEMA_VERSION);

      // Update with the broken migration: fails, nothing of it stays, user_version still the old one.
      await expect(migrateIfNeeded(d.conn, d.drizzleMigrate(dir), SCHEMA_VERSION + 1)).rejects.toThrow();
      expect(d.version()).toBe(SCHEMA_VERSION);
      const cols = (d.sqlite.prepare('PRAGMA table_info(settings)').all() as { name: string }[]).map((c) => c.name);
      expect(cols).not.toContain('extra');

      // Fixed bundle: the next start runs it, then skips it.
      writeFileSync(sqlPath, 'ALTER TABLE `settings` ADD `extra` text;');
      expect(await migrateIfNeeded(d.conn, d.drizzleMigrate(dir), SCHEMA_VERSION + 1)).toBe(true);
      expect(d.version()).toBe(SCHEMA_VERSION + 1);
      expect((d.sqlite.prepare('PRAGMA table_info(settings)').all() as { name: string }[]).map((c) => c.name)).toContain('extra');
      expect(await migrateIfNeeded(d.conn, d.drizzleMigrate(dir), SCHEMA_VERSION + 1)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('killed after drizzle but before user_version was written: the next start runs drizzle again (a no-op)', async () => {
    const d = open();
    const killed = { ...d.conn, execSync: () => { throw new Error('killed'); } };
    await expect(migrateIfNeeded(killed, d.drizzleMigrate())).rejects.toThrow('killed');
    expect(d.version()).toBe(0);
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(true);
    expect(d.version()).toBe(SCHEMA_VERSION);
  });

  it('a wrong schema (another app’s SQL) never gets the version: the error screen, every start', async () => {
    const d = open();
    const wrong = async () => void d.sqlite.exec('CREATE TABLE IF NOT EXISTS other_app (id integer)');
    await expect(migrateIfNeeded(d.conn, wrong)).rejects.toThrow('missing tables');
    expect(d.version()).toBe(0);
    await expect(migrateIfNeeded(d.conn, wrong)).rejects.toThrow('missing tables');
  });

  it('user_version says current but a table is gone: the fast path still fails loudly', async () => {
    const d = open();
    await migrateIfNeeded(d.conn, d.drizzleMigrate());
    d.sqlite.exec('DROP TABLE settings');
    await expect(migrateIfNeeded(d.conn, d.drizzleMigrate())).rejects.toThrow('settings');
  });

  it('a database from a NEWER app (downgrade): drizzle runs, user_version follows the bundled schema', async () => {
    const d = open();
    await migrateIfNeeded(d.conn, d.drizzleMigrate());
    d.sqlite.pragma(`user_version = ${SCHEMA_VERSION + 3}`);
    expect(await migrateIfNeeded(d.conn, d.drizzleMigrate())).toBe(true);
    expect(d.version()).toBe(SCHEMA_VERSION);
  });
});
