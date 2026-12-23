import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from './schema';

/**
 * Both drivers are synchronous: expo-sqlite on the phone, better-sqlite3 in Jest. Repositories take this type so the
 * same code runs in both (pattern from A006 – A010).
 */
export type AppDb = BaseSQLiteDatabase<'sync', unknown, typeof schema>;
/** A database or an open transaction (`db.transaction((tx) => …)`). */
export type DbOrTx = AppDb | Parameters<Parameters<AppDb['transaction']>[0]>[0];

/** Fields a caller may change on an existing row (never the id). */
export type Patch<T> = Partial<Omit<T, 'id'>>;

export type NoteRow = typeof schema.notes.$inferSelect;
