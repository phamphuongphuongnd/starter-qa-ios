/**
 * What an app killed half-way left to do, in the right order: "Delete everything" (src/db/services/deleteAll.ts) and a
 * restore (recovery.ts). Pure: src/services/startup.ts passes the phone's files, Jest fakes.
 */
import { RESTORE_STAGING } from '@/db/services/paths';
import { finishDeleteAll } from '@/db/services/deleteAll';
import type { FileStore } from '@/db/services/ports';
import type { AppDb } from '@/db/types';

import { hasRestoreLeftovers, recoverIfLeftovers } from './recovery';
import type { BackupFiles } from './service';

/**
 * `names`: the entries of the document folder (one listing). `beforeScreens`: true for the call at app start, before
 * anything reads; false for the later one (housekeeping).
 */
export async function recoverOnStart(deps: { db: AppDb; files: FileStore; backupFiles: BackupFiles }, names: () => Iterable<string>, beforeScreens: boolean): Promise<void> {
  const state = finishDeleteAll(deps, beforeScreens);
  if (state === 'files_left') {
    // No restore newer than the delete: what is in its folders is deleted data, never put back. Only a backup opened
    // since can be staged.
    deps.files.deleteDir(RESTORE_STAGING);
    return;
  }
  await recoverIfLeftovers({ db: deps.db, files: deps.backupFiles }, () => hasRestoreLeftovers(names()));
  if (state === 'restore_newer') finishDeleteAll(deps, false);
}
