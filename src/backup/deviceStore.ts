/**
 * Values that belong to this phone, not to the user's data (from A010 src/backup/deviceStore.ts): they never go into a
 * backup file (repos/data `dumpJson` skips `device.*`), and a restore keeps the phone's own (service.ts). Stored as extra
 * rows of the settings table; repos/settings `getSettings` ignores unknown keys.
 */
import { rawRows, rawRun } from '@/db/raw';
import type { AppDb } from '@/db/types';

export const DEVICE_PREFIX = 'device.';

export const DEVICE_KEYS = {
  /** Key derived from the backup password (format.ts `keyToJson`) — lets weekly backups run without asking. Missing = no password. */
  backupKey: 'device.backupKey',
  /** "Automatic backup": 'weekly' | 'off' (missing = off). */
  autoBackup: 'device.autoBackup',
  /** Last automatic backup failure (ISO) — the screen shows "couldn't reach the folder"; cleared by a good backup. */
  autoBackupFailedAt: 'device.autoBackupFailedAt',
  /** Shown name of the picked backup folder ("Starter" in Google Drive). */
  backupFolderLabel: 'device.backupFolderLabel',
  /** This install's random id, also in the file `install-id` (installMarker.ts: told apart from an Auto Backup restore). */
  installId: 'device.installId',
} as const;
export type DeviceKey = (typeof DEVICE_KEYS)[keyof typeof DEVICE_KEYS];

export const isDeviceKey = (key: string) => key.startsWith(DEVICE_PREFIX);

export function getDeviceValue(db: AppDb, key: DeviceKey): string | null {
  return rawRows<{ value: string }>(db, 'select "value" from "settings" where "key" = ?', [key])[0]?.value ?? null;
}

/** null deletes the row. */
export function setDeviceValue(db: AppDb, key: DeviceKey, value: string | null): void {
  if (value == null) rawRun(db, 'delete from "settings" where "key" = ?', [key]);
  else rawRun(db, 'insert into "settings" ("key", "value") values (?, ?) on conflict ("key") do update set "value" = excluded."value"', [key, value]);
}

/** Every device.* row (a restore keeps them). */
export function deviceRows(db: AppDb): { key: string; value: string }[] {
  return rawRows<{ key: string; value: string }>(db, `select "key", "value" from "settings" where "key" like 'device.%' order by "key"`);
}

export type AutoBackupMode = 'off' | 'weekly';

export const autoBackupMode = (db: AppDb): AutoBackupMode => (getDeviceValue(db, DEVICE_KEYS.autoBackup) === 'weekly' ? 'weekly' : 'off');
