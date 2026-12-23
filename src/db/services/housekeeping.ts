/**
 * App-start clean-up, storage numbers ("Using 184 MB") and Delete all data.
 */
import { noteFilePaths } from '@/db/repos/notes';

import { isInFlight } from './inFlight';
import { BACKUP_ROOTS, INCOMING_DIR, RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING, thumbPathFor } from './paths';
import type { AppDeps, FileStore } from './ports';

/**
 * Every file a row points at, thumbnails included. STARTER: add the app's own `…FilePaths(db)` here.
 */
export function usedFilePaths(db: AppDeps['db']): Set<string> {
  const used = new Set<string>();
  for (const p of noteFilePaths(db)) used.add(p).add(thumbPathFor(p));
  return used;
}

/**
 * Run once per app start, after the first screen (src/services/startup.ts): copies cut off by a kill, and files in the
 * backed-up folders no row points at (a save interrupted between moving the file and writing its row). Never throws.
 */
export function cleanUpOnStart(deps: Pick<AppDeps, 'db' | 'files'>): { orphans: number } {
  let orphans = 0;
  // A copy from the cache cut off by a crash (adoptFile.ts): nothing points at it.
  try {
    for (const p of deps.files.list(INCOMING_DIR)) if (!isInFlight(p)) deps.files.deleteFile(p);
  } catch {
    // Next start.
  }
  try {
    const used = usedFilePaths(deps.db);
    // No row at all but files on disk is not "an interrupted save" (a database that failed to open, a restore that
    // stopped half-way): keep the files — losing someone's photos is worse than a few stray MB. After "Delete everything"
    // its own record says which files go (deleteAll.ts, run before this).
    if (used.size === 0) return { orphans };
    // A restore left unfinished (recoverInterruptedRestore runs first; if it could not finish, keep everything).
    if (deps.files.exists(RESTORE_JOURNAL) || deps.files.list(RESTORE_OLD).length || deps.files.list(RESTORE_STAGING).length) return { orphans };
    for (const root of BACKUP_ROOTS) {
      for (const p of deps.files.list(root)) {
        if (!used.has(p) && !isInFlight(p)) {
          deps.files.deleteFile(p);
          orphans++;
        }
      }
    }
  } catch {
    // Next start.
  }
  return { orphans };
}

/** "Using 184 MB": bytes of the user's files (the database is tiny next to them). */
export const storageUse = (files: Pick<FileStore, 'dirSize'>): number => BACKUP_ROOTS.reduce((sum, dir) => sum + files.dirSize(dir), 0);

export { deleteAllData } from './deleteAll';

/** Delete all: the Delete button is enabled once "DELETE" is typed (case-sensitive, spaces around ignored). */
export const deleteConfirmed = (typed: string) => typed.trim() === 'DELETE';

/** "184 MB" · "85 KB" (decimal units, like the phone's Files app). The next unit starts where rounding would say "1000 KB". */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 999_500) return `${Math.round(n / 1000)} KB`;
  if (n < 999_500_000) return `${Math.round(n / 1_000_000)} MB`;
  return `${(n / 1_000_000_000).toFixed(1)} GB`;
}
