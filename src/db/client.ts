import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import * as schema from './schema';
import { cachingClient } from './stmtCache';
import type { AppDb } from './types';

export const DB_NAME = 'starter.db';

let current: SQLiteDatabase | null = null;

/**
 * The connection, opened on first use — NOT while this module loads (B-21: on a nearly full phone opening it threw
 * SQLITE_FULL at import, which made the module itself fail for good: "Something went wrong" until the app was killed).
 * Throws when it cannot be opened; the next call tries again (ensureMigrated → the database error screen → Try again).
 * enableChangeListener: every write fires an event that `useLive` turns into a refresh of the screens reading it.
 */
export function openSqlite(): SQLiteDatabase {
  if (current) return current;
  const conn = openDatabaseSync(DB_NAME, { enableChangeListener: true });
  try {
    conn.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  } catch (e) {
    try {
      conn.closeSync();
    } catch {
      // Already unusable — the error that matters is the one above.
    }
    throw e;
  }
  return (current = conn);
}

/** Stands for the connection: every property is read from it, opening it first. One object for the app's whole life. */
const sqlite = new Proxy({} as SQLiteDatabase, {
  get(_target, prop) {
    const conn = openSqlite();
    const value: unknown = Reflect.get(conn, prop, conn);
    return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(conn) : value;
  },
  has: (_target, prop) => prop in openSqlite(),
});

// One reused native statement per SQL text: Drizzle alone prepares a new one per query and never frees it (stmtCache.ts).
const statements = cachingClient(sqlite);
export const expoDb = drizzle(statements as unknown as typeof sqlite, { schema });
/** The app's database. Repositories take it first: `listJobs(db, …)`. */
export const db = expoDb as unknown as AppDb;
export { sqlite };
