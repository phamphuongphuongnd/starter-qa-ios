/**
 * Startup jobs called by app/_layout.tsx, so the lanes never edit the root layout (pattern: A002 src/services/app.ts).
 */
import { randomUUID } from 'expo-crypto';

import { checkInstall } from '@/backup/installMarker';
import { documentNames, expoBackupFiles } from '@/backup/native';
import { recoverOnStart } from '@/backup/startRecovery';
import { db } from '@/db';
import { cleanUpOnStart } from '@/db/services/housekeeping';
import { expoFileStore } from '@/db/services/native/expoFiles';
import { registerBackupTask } from '@/backup/backgroundTask';
import { backupActions } from '@/backup';
import { dropLeftPicks } from '@/features/settings/cacheNative';
import { perfMark } from '@/perf/marks';

/**
 * After migrations, BEFORE any screen reads: complete a "Delete everything" and finish or roll back a restore that were
 * killed half-way (src/backup/startRecovery.ts). Cold start: one file check, one setting, one listing of the document folder;
 * the rest only runs when something was left.
 */
export async function runStartupRecovery(beforeScreens = true): Promise<void> {
  // Data back from Android Auto Backup (reinstall / new phone): the old install's backup key and folder go first
  // (installMarker.ts; never throws, one setting + one small file when nothing changed).
  if (beforeScreens) checkInstall({ db, files: expoFileStore, newId: randomUUID });
  await recoverOnStart({ db, files: expoFileStore, backupFiles: expoBackupFiles }, documentNames, beforeScreens);
}

/** Lets the JS thread draw / take a tap between two jobs. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * After the first screen: the recovery once more (a no-op when already done), then copies cut off by a kill,
 * files no row points at, left copies of picked backups; then the weekly backup's task (it runs a due backup when the app
 * comes back too) and a due weekly backup NOW (STARTER B-07 = A008 B-76: offline the task never runs, and an app that is
 * always cold-started never "comes back" — A010 startup.ts does the same). Never throws.
 */
export async function runStartupHousekeeping(): Promise<void> {
  perfMark('housekeeping');
  await runStartupRecovery(false).catch(() => {});
  await breathe();
  cleanUpOnStart({ db, files: expoFileStore });
  dropLeftPicks();
  await registerBackupTask();
  perfMark('housekept');
  await backupActions.runAutoIfDue().catch(() => {});
}
