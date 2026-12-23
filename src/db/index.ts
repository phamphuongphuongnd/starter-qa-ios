/**
 * Data layer (product.md §7): SQLite via expo-sqlite + Drizzle.
 *   schema.ts, migrate.ts, raw.ts, repos/   tables and queries (synchronous, database first)
 *   services/                               what the buttons do (files + rows, one transaction); take `AppDeps`
 *   app.ts                                  `appDeps` + the live hooks the screens use
 * Screens: `import { appDeps, useNotes } from '@/db/app'` and `import { saveNote } from '@/db/services/notes'`.
 * Jest: import repos / services directly with `makeTestDeps()` (this index and app.ts open the real database).
 * Named re-exports only — Metro's inline requires make each a lazy getter, an `export *` loads its module (and
 * everything it imports) the first time the barrel is touched (A010 perf4).
 */
export { db, DB_NAME } from './client';
export { ensureMigrated, assertSchema, REQUIRED_TABLES } from './migrate';
export { useLive, useTablesVersion, markTablesChanged, suspendLiveUpdates, type LiveTable } from './useLive';
export type { AppDb, DbOrTx, NoteRow, Patch } from './types';
