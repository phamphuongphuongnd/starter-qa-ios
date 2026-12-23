/**
 * "Automatic backup: Weekly" into the folder the user picked (Android SAF → Google Drive; iOS Files → iCloud Drive), run
 * by the background task (backgroundTask.ts) or when the app opens / comes back (whenActive.ts). Keeps the newest 3 of
 * our files; nothing else in the folder is ever touched. Also the "> 30 days since the last backup" reminder.
 * From A010 src/backup/auto.ts, on A003's streamed backup: the file is made in the cache, then copied in piece by piece.
 */
import { rawValue } from '@/db/raw';
import { getSettings, type AppSettings } from '@/db/repos/settings';
import type { AppDb } from '@/db/types';

import { DEVICE_KEYS, autoBackupMode, getDeviceValue, setDeviceValue, type AutoBackupMode } from './deviceStore';
import { keyFromJson } from './format';
import { usableLastBackup } from './lastBackup';
import { BACKUP_NAME_PATTERN, buildBackup, recordBackup, type BackupDeps, type BackupOutput } from './service';

const DAY_MS = 24 * 60 * 60 * 1000;
export const AUTO_INTERVAL_DAYS = 7;
export const AUTO_KEEP = 3;
/** Remind when the last backup is more than 30 days old. */
export const REMIND_AFTER_DAYS = 30;

/** A backup folder: the one picked for one backup, or the stored weekly one. */
export interface FolderPort {
  /** File names in the folder (real display names — not Drive document ids, fact expo-native-v2-gotchas B-45). */
  list(): Promise<string[]>;
  /**
   * Copies a made backup (a file in the cache) in; resolves once completely written, with the name it got: never a file
   * that was there before ("name (2)" instead). Throws BackupError('folder_gone') when the folder or its permission is gone.
   */
  write(name: string, fileUri: string): Promise<string>;
  remove(name: string): Promise<void>;
}

export interface AutoEnv extends BackupDeps {
  /** The stored folder (settings backupFolderUri). */
  folder: (uri: string) => FolderPort;
  output: (fileName: string) => BackupOutput;
}

/** Weekly backup is due: on, a folder picked, and 7 days (less 1 h of scheduling slack) since the last one. */
export function autoBackupDue(mode: AutoBackupMode, s: Pick<AppSettings, 'backupFolderUri' | 'lastBackupAt'>, now: Date): boolean {
  if (mode !== 'weekly' || !s.backupFolderUri) return false;
  const last = usableLastBackup(s.lastBackupAt, now);
  if (!last) return true;
  return now.getTime() - new Date(last).getTime() >= AUTO_INTERVAL_DAYS * DAY_MS - 60 * 60 * 1000;
}

/** Our backup files beyond the newest `keep` (other files in the folder are never touched). */
export function filesToPrune(names: readonly string[], keep: number = AUTO_KEEP): string[] {
  return names
    .filter((n) => BACKUP_NAME_PATTERN.test(n))
    .sort()
    .reverse()
    .slice(keep);
}

export type AutoResult = 'off' | 'not_due' | 'done' | 'failed';

/**
 * One automatic backup if due (or `force`). Encrypted with the stored key when the user set a password, else plain.
 * A failure (folder gone / permission lost / full) is remembered for the screen and never throws — the background
 * task must finish.
 */
export async function runAutoBackup(env: AutoEnv, opts: { force?: boolean } = {}): Promise<AutoResult> {
  const now = env.now?.() ?? new Date();
  const s = getSettings(env.db);
  const mode = autoBackupMode(env.db);
  if (mode !== 'weekly' || !s.backupFolderUri) return 'off';
  if (!opts.force && !autoBackupDue(mode, s, now)) return 'not_due';
  let made: Awaited<ReturnType<typeof buildBackup>> | null = null;
  try {
    const port = env.folder(s.backupFolderUri);
    const key = keyFromJson(getDeviceValue(env.db, DEVICE_KEYS.backupKey));
    made = await buildBackup({ ...env, now: () => now }, env.output, { password: null, key });
    await port.write(made.fileName, made.uri);
    recordBackup(env.db, made);
    setDeviceValue(env.db, DEVICE_KEYS.autoBackupFailedAt, null);
    try {
      for (const old of filesToPrune(await port.list())) await port.remove(old);
    } catch {
      // Pruning is best effort; the new file is saved.
    }
    return 'done';
  } catch {
    // Only for the folder still chosen: a run on the lost folder that ends after "Choose it again" must not mark the new
    // folder as failing (STARTER B-08).
    if (getSettings(env.db).backupFolderUri === s.backupFolderUri) setDeviceValue(env.db, DEVICE_KEYS.autoBackupFailedAt, now.toISOString());
    return 'failed';
  } finally {
    made?.discard();
  }
}

/** The screen shows "Automatic backup couldn't reach the folder. Choose it again." */
export const autoBackupFailedAt = (db: AppDb): string | null => getDeviceValue(db, DEVICE_KEYS.autoBackupFailedAt);

// ---------------------------------------------------------------------------
// 30-day reminder
// ---------------------------------------------------------------------------

export interface BackupReminder {
  /** Over 30 days since the last backup (or since the user's first data, when never backed up). */
  due: boolean;
  /** Days since the last backup; null = never backed up. */
  days: number | null;
}

/** When the user's own data began (nothing to lose before that). STARTER: the app's first real row. */
export const firstDataAt = (db: AppDb): string | null => rawValue<string | null>(db, 'select min("created_at") from "notes"') ?? null;

/** Pure: the reminder state for the screen and a "Time to back up" notification. */
export function backupReminder(lastBackupAt: string | null, dataSince: string | null, now: Date): BackupReminder {
  const last = usableLastBackup(lastBackupAt, now);
  const since = last ?? dataSince;
  if (!since) return { due: false, days: null };
  const days = Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS);
  return { due: days > REMIND_AFTER_DAYS, days: last ? days : null };
}

export const backupReminderFor = (db: AppDb, now: Date = new Date()): BackupReminder => backupReminder(getSettings(db).lastBackupAt, firstDataAt(db), now);
