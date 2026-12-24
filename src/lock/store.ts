/**
 * Where the App lock settings live: two `device.*` rows of the settings table (the phone's own values, like
 * src/backup/deviceStore.ts). So they never go into a backup file (repos/data skips `device.*`), a restore keeps this
 * phone's own, "Delete all data" removes them, and after an Android Auto Backup / phone-to-phone restore
 * (src/backup/installMarker.ts forgets every `device.*` row) the new phone opens unlocked — its owner turns the lock on
 * again with its own screen lock. Kept in this folder so the block stays in one place.
 */
import { rawRows, rawRun } from '@/db/raw';
import type { AppDb } from '@/db/types';

import { LOCK_AFTER, type LockAfter, type LockSettings } from './lock';

export const LOCK_KEYS = { appLock: 'device.appLock', lockAfter: 'device.lockAfter' } as const;

export const DEFAULT_LOCK: Readonly<LockSettings> = Object.freeze({ appLock: false, lockAfter: 'immediately' });

/** Missing or unreadable values read as off / Immediately. */
export function readLockSettings(db: AppDb): LockSettings {
  const rows = rawRows<{ key: string; value: string }>(db, 'select "key", "value" from "settings" where "key" in (?, ?)', [LOCK_KEYS.appLock, LOCK_KEYS.lockAfter]);
  const value = (k: string) => rows.find((r) => r.key === k)?.value;
  const after = value(LOCK_KEYS.lockAfter);
  return {
    appLock: value(LOCK_KEYS.appLock) === 'on',
    lockAfter: (LOCK_AFTER as readonly string[]).includes(after ?? '') ? (after as LockAfter) : DEFAULT_LOCK.lockAfter,
  };
}

/** Writes only the keys given. Off = the row is removed. */
export function writeLockSettings(db: AppDb, patch: Partial<LockSettings>): void {
  const put = (key: string, v: string) =>
    rawRun(db, 'insert into "settings" ("key", "value") values (?, ?) on conflict ("key") do update set "value" = excluded."value"', [key, v]);
  if (patch.appLock === true) put(LOCK_KEYS.appLock, 'on');
  else if (patch.appLock === false) rawRun(db, 'delete from "settings" where "key" = ?', [LOCK_KEYS.appLock]);
  if (patch.lockAfter) put(LOCK_KEYS.lockAfter, patch.lockAfter);
}
