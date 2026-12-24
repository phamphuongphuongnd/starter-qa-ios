/**
 * "This database came back from the phone's own backup" (Android Auto Backup / phone-to-phone transfer, after a
 * reinstall or on a new phone) → forget what belonged to the OLD install. Idea from A007 src/backup/installMarker.ts.
 *
 * The same random id is kept twice: in the database (`device.installId`) and in the file `install-id` at the root of
 * the document folder. The backup rules (plugins/withBackupRules.js) take the database but never that file, so after a
 * restore the database has an id and the file is missing (or holds another install's id).
 *
 * On a restore: every `device.*` row goes (stored backup key, "Automatic backup: Weekly", its failure and folder name,
 * and any phone-only value an app adds there) and so does backupFolderUri — a SAF folder permission never moves to
 * another install, so the weekly backup would only fail "couldn't reach the folder". The user picks the folder again.
 * The notes, photos and their settings stay.
 * An old database without an id (made before this check) is never taken for a restore: it gets an id, nothing goes.
 * iOS: Documents (file included) is in the iCloud backup, so the check always reads "same" there — as before.
 * Never throws: a marker problem must not keep the app from opening.
 */
import { rawRun } from '@/db/raw';
import { updateSettings } from '@/db/repos/settings';
import type { FileStore } from '@/db/services/ports';
import type { AppDb } from '@/db/types';

import { DEVICE_KEYS, getDeviceValue } from './deviceStore';

/** At the root of the document folder: outside BACKUP_ROOTS / APP_ROOTS (never in a backup, never emptied by Delete all). */
export const INSTALL_ID_FILE = 'install-id';

export type InstallState = 'fresh' | 'same' | 'restored';

/** Pure: `dbId` = device.installId (null = none), `fileId` = the file's text (null = missing / unreadable). */
export function installState(dbId: string | null, fileId: string | null): InstallState {
  if (!dbId) return 'fresh';
  return dbId === fileId ? 'same' : 'restored';
}

/** Forgets this install's phone-only values (one transaction): device.* rows and the weekly backup folder. */
export function forgetDeviceValues(db: AppDb, newId: string): void {
  db.transaction((tx) => {
    const t = tx as unknown as AppDb;
    rawRun(t, `delete from "settings" where "key" like 'device.%'`);
    updateSettings(t, { backupFolderUri: null });
    rawRun(t, 'insert into "settings" ("key", "value") values (?, ?)', [DEVICE_KEYS.installId, newId]);
  });
}

const readId = (files: FileStore) => {
  try {
    return files.exists(INSTALL_ID_FILE) ? files.readText(INSTALL_ID_FILE)?.trim() || null : null;
  } catch {
    return null;
  }
};

/**
 * Once per start, after migrations and before any screen reads. The file is written FIRST: when it cannot be (phone
 * full), nothing changes this time and the check runs again next start — never "restored" twice for one restore
 * (which would clear a folder the user picked again since).
 */
export function checkInstall(deps: { db: AppDb; files: FileStore; newId: () => string }): InstallState {
  try {
    const dbId = getDeviceValue(deps.db, DEVICE_KEYS.installId);
    const fileId = readId(deps.files);
    const state = installState(dbId, fileId);
    if (state === 'same') return state;
    const id = state === 'fresh' && fileId ? fileId : deps.newId();
    if (id !== fileId) deps.files.writeText(INSTALL_ID_FILE, id);
    if (state === 'restored') forgetDeviceValues(deps.db, id);
    else rawRun(deps.db, 'insert into "settings" ("key", "value") values (?, ?) on conflict ("key") do update set "value" = excluded."value"', [DEVICE_KEYS.installId, id]);
    return state;
  } catch {
    return 'same';
  }
}
