import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import journal from '../../drizzle/meta/_journal.json';
import migrations from '../../drizzle/migrations';
import { expoDb, sqlite } from './client';

/**
 * `PRAGMA user_version` once every bundled migration is in: the number of entries of drizzle's journal. A new
 * migration (drizzle-kit generate) adds an entry, so the number moves with it — nothing to bump by hand.
 */
export const SCHEMA_VERSION: number = journal.entries.length;

/** The calls `migrateIfNeeded` makes on the connection (expo-sqlite on the phone, better-sqlite3 in Jest). */
export type MigrateConn = {
  getFirstSync<T>(sql: string): T | null;
  getAllSync<T>(sql: string): T[];
  execSync(sql: string): void;
};

/**
 * Cold start (2026-12-10, A13 ~125 ms before the first screen): when the database already says it is at
 * SCHEMA_VERSION, ONE pragma read + the table check — drizzle's migrator (its bookkeeping table, the bundled SQL split
 * and compared) is not even loaded. Otherwise (a new install, an older app's database, a migration killed half-way,
 * an app downgraded) drizzle runs as before; `user_version` is written only after it AND the table check succeeded,
 * so a run that stopped anywhere runs again at the next start (drizzle skips what it already applied).
 * Returns whether drizzle ran.
 */
export async function migrateIfNeeded(conn: MigrateConn, runMigrate: () => Promise<void>, latest = SCHEMA_VERSION): Promise<boolean> {
  const at = conn.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  if (at === latest) {
    assertSchema(conn);
    return false;
  }
  await runMigrate();
  assertSchema(conn);
  conn.execSync(`PRAGMA user_version = ${Math.trunc(latest)}`);
  return true;
}

let running: Promise<void> | null = null;

/**
 * Brings the database to the bundled schema once per JS runtime. Awaited by the root layout before any screen reads
 * the database, and by anything that can start without a screen (notification taps, background tasks). Retried on the
 * next call after a failure. Metro's inline requires (metro.config.js) load the migrator and the bundled SQL only
 * when `migrate` runs.
 */
export function ensureMigrated(): Promise<void> {
  // Async: a database that cannot be opened (B-21, phone full) rejects here — never throws into the caller's effect.
  running ??= (async () => migrateIfNeeded(sqlite, () => migrate(expoDb, migrations)))().then(
    () => {},
    (e: unknown) => {
      running = null;
      throw e;
    },
  );
  return running;
}

/** Tables every screen relies on (schema.ts). */
export const REQUIRED_TABLES: readonly string[] = ['notes', 'settings'];

/**
 * After migrating, the app's own tables must exist. A wrong migration bundle (2026-11-27, A008: a shared Metro cache
 * shipped another app's SQL) "succeeds" with the wrong schema; failing here shows the database error screen instead of
 * crashing on the first query.
 */
export function assertSchema(conn: Pick<MigrateConn, 'getAllSync'>): void {
  const rows = conn.getAllSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
  const have = new Set(rows.map((r) => r.name));
  const missing = REQUIRED_TABLES.filter((t) => !have.has(t));
  if (missing.length > 0) throw new Error(`Database schema is missing tables: ${missing.join(', ')}`);
}
