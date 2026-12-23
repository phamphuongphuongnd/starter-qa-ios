/**
 * "Delete everything" (A003 S-24), safe against the app being killed half-way (the user's photos must never stay behind).
 *
 * Two records say how far it got:
 *  - the mark, the file `delete-all.pending` (a random token): written before the first row goes, removed when every file
 *    is really gone;
 *  - the setting `deletePending` (same token + the files that existed at that moment): written in the SAME transaction
 *    that empties the tables, removed last.
 *
 * Next start (src/backup/startRecovery.ts, before any screen reads):
 *  - mark, no `deletePending` with its token ⇒ the rows are still there ⇒ delete everything now;
 *  - `deletePending` ⇒ the rows are gone ⇒ delete only the files it names. Whatever the user made since has other names
 *    (time + random token), and a restore empties the list of the folders it replaced, so new data is never touched.
 *
 * An interrupted restore and an interrupted delete at once — the user's LAST action wins:
 *  - rows still there ⇒ the delete came last (it is synchronous: no restore can start before its rows are gone) ⇒
 *    everything goes, the restore's folders and journal too;
 *  - rows gone ⇒ the restore's journal is compared with the one that existed at the delete (`deletePending.journal`):
 *    the same ⇒ older than the delete ⇒ deleted; another one ⇒ the restore came last ⇒ it is finished / rolled back
 *    first, then the rest of the delete runs.
 *
 * The mark can't be written (phone full): the delete goes on — it is how the user frees space. The only thing lost is the
 * short moment before the rows' transaction commits: killed there, nothing has been deleted and everything still shows.
 * After it, `deletePending` alone is enough.
 */
import { deleteAllRows } from '@/db/repos/data';
import { getSetting, resetSettings, updateSettings, type DeletePending } from '@/db/repos/settings';

import { APP_ROOTS, DELETE_ALL_MARK, RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING, TEMP_DIRS, assertAppPath } from './paths';
import type { AppDeps, FileStore } from './ports';

type Deps = Pick<AppDeps, 'db' | 'files'>;

/**
 * 'nothing' = no delete under way · 'done' = completed now · 'files_left' = some file could not be deleted (the next start
 * tries again) · 'restore_newer' = a restore begun after the delete must be recovered first.
 */
export type DeleteAllState = 'nothing' | 'done' | 'files_left' | 'restore_newer';

const markOf = (token: string) => JSON.stringify({ v: 1, token });

/** Returns the token this delete runs under. */
function writeMark(files: FileStore, token: string): string {
  try {
    files.writeText(DELETE_ALL_MARK, markOf(token));
    if (files.readText(DELETE_ALL_MARK) === markOf(token)) return token;
  } catch {
    // Phone full: go on without it (see the file comment).
  }
  files.deleteFile(DELETE_ALL_MARK);
  // An older mark that can be neither replaced nor removed: take its token over, or the next start would read it as a
  // delete whose rows are still there.
  return readMark(files) ?? token;
}

/** null = no mark, or one cut off while it was being written (nothing had been deleted yet: the user can press again). */
function readMark(files: FileStore): string | null {
  try {
    const m = JSON.parse(files.readText(DELETE_ALL_MARK) ?? 'null') as { v?: unknown; token?: unknown } | null;
    return m && m.v === 1 && typeof m.token === 'string' && m.token ? m.token : null;
  } catch {
    return null;
  }
}

/** Nothing was deleted and the app stays in use: a later start must not delete what is made from now on. */
function dropMark(files: FileStore): void {
  files.deleteFile(DELETE_ALL_MARK);
  if (!files.exists(DELETE_ALL_MARK)) return;
  try {
    files.writeText(DELETE_ALL_MARK, ''); // can't be removed: make it unreadable
  } catch {
    // Both refused.
  }
}

const isAppPath = (p: string) => {
  try {
    return !!assertAppPath(p, APP_ROOTS);
  } catch {
    return false;
  }
};

const journalText = (files: FileStore) => (files.exists(RESTORE_JOURNAL) ? (files.readText(RESTORE_JOURNAL) ?? '') : null);

/** The rows in one transaction, then the files. Throws only when the rows could not be deleted (nothing is lost then). */
function wipe({ db, files }: Deps, token: string): void {
  const journal = journalText(files);
  // Temporary files first: on a full phone SQLite needs a little room to delete.
  for (const dir of [...TEMP_DIRS, ...(journal === null ? [RESTORE_STAGING] : [])]) files.deleteDir(dir);
  const pending: DeletePending = { token, journal, files: APP_ROOTS.flatMap((root) => files.list(root)) };
  try {
    deleteAllRows(db, (tx) => updateSettings(tx, { deletePending: pending }));
  } catch (e) {
    dropMark(files);
    throw e;
  }
  try {
    // Whole folders: nothing new can be in them yet. What refuses is tried file by file next.
    for (const root of APP_ROOTS) files.deleteDir(root);
  } catch {
    // finishFiles / the next start.
  }
  finishFiles({ db, files }, pending);
}

/** The files of a delete whose rows are gone. Never throws. */
function finishFiles({ db, files }: Deps, pending: DeletePending): DeleteAllState {
  try {
    const journal = journalText(files);
    if (journal !== null && journal !== pending.journal) return 'restore_newer';

    const left = pending.files.filter((p) => {
      if (!isAppPath(p)) return false; // never delete outside the app's folders
      if (files.exists(p)) files.deleteFile(p);
      return files.exists(p);
    });
    if (journal !== null) {
      // A restore older than the delete. Its journal goes after its folders: alone, they would be put back.
      files.deleteDir(RESTORE_OLD);
      files.deleteDir(RESTORE_STAGING);
      if (!files.list(RESTORE_OLD).length && !files.list(RESTORE_STAGING).length) files.deleteFile(RESTORE_JOURNAL);
    }
    if (left.length || files.exists(RESTORE_JOURNAL)) {
      if (left.length < pending.files.length) updateSettings(db, { deletePending: { ...pending, files: left } });
      return 'files_left';
    }
    // The mark before the setting: a mark alone means "the rows are still to be deleted".
    files.deleteFile(DELETE_ALL_MARK);
    if (files.exists(DELETE_ALL_MARK)) return 'files_left';
    resetSettings(db, ['deletePending']);
    return 'done';
  } catch {
    return 'files_left';
  }
}

/** S-24 "Delete everything": every row (settings too → Onboarding next), every file of the app. */
export function deleteAllData(deps: Pick<AppDeps, 'db' | 'files' | 'token'>): void {
  wipe(deps, writeMark(deps.files, deps.token()));
}

/**
 * Completes a "Delete everything" that was cut off. `beforeScreens`: the call at app start, the only one that may still
 * delete rows; the later one (housekeeping, the user is already in the app) only deletes the files left. Never throws.
 */
export function finishDeleteAll(deps: Deps, beforeScreens: boolean): DeleteAllState {
  try {
    const token = deps.files.exists(DELETE_ALL_MARK) ? readMark(deps.files) : null;
    let pending = getSetting(deps.db, 'deletePending');
    if (token && pending?.token !== token) {
      if (beforeScreens) {
        wipe(deps, token);
        pending = getSetting(deps.db, 'deletePending');
        return pending ? 'files_left' : 'done';
      }
      dropMark(deps.files);
    }
    if (pending) return finishFiles(deps, pending);
    if (!token && deps.files.exists(DELETE_ALL_MARK)) deps.files.deleteFile(DELETE_ALL_MARK);
  } catch {
    // The rows could not be deleted: everything still shows, the user can press again.
  }
  return 'nothing';
}
