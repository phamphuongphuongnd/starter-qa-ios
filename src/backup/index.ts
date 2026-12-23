/**
 * Backup on the phone: the backup screen's actions bound to expo modules, plus its status hook. Jest imports the inner files
 * (format, pack, service, actions) directly. README.md in this folder.
 */
import Constants from 'expo-constants';

import { devLog } from '@/diag/devLog';
import { db, markTablesChanged, suspendLiveUpdates, useLive } from '@/db';
import { getSetting, getSettings } from '@/db/repos/settings';
import { expoFileStore } from '@/db/services/native/expoFiles';

import { StarterCrypto } from '../../modules/starter-crypto';
import { autoBackupMode } from './deviceStore';
import { makeBackupActions } from './actions';
import { codecStatus, installCodec, makeCodec, type EngineStatus } from './codec';
import { installPbkdf2, kdfStatus, makePbkdf2 } from './kdf';
import { lastBackupDay } from './lastBackup';
import { cacheOutput, expoBackupFiles, folderPort, nativeRng, openInput, pickAutoFolder, pickBackupFile, pickBackupFolder, shareBackupFile } from './native';
import { estimateBackup } from './service';

// PBKDF2, DEFLATE, AES-GCM, SHA-256 in native code when the module is in this build and passes its self-check, else JS.
installPbkdf2(makePbkdf2(StarterCrypto));
installCodec(makeCodec(StarterCrypto));

const said = (s: EngineStatus) => (s.engine === 'native' ? 'native' : `JS (${s.why})`);

/** Which path the backup's byte work takes on this phone: logged once (logcat ReactNativeJS), warned when it's JS. */
export async function backupEngineStatus(): Promise<{ codec: EngineStatus; pbkdf2: EngineStatus }> {
  const [codec, pbkdf2] = await Promise.all([codecStatus(), kdfStatus()]);
  return { codec, pbkdf2 };
}

void backupEngineStatus().then(({ codec, pbkdf2 }) => {
  const line = `[backup] codec ${said(codec)} · pbkdf2 ${said(pbkdf2)}`;
  if (codec.engine === 'native' && pbkdf2.engine === 'native') devLog(line);
  else console.warn(`${line} — backups will be slow`);
});

export const backupActions = makeBackupActions({
  db,
  files: expoBackupFiles,
  rng: nativeRng,
  appVersion: Constants.expoConfig?.version ?? null,
  pickFolder: pickBackupFolder,
  pickAutoFolder,
  folder: folderPort,
  pickFile: pickBackupFile,
  openInput,
  output: cacheOutput,
  share: shareBackupFile,
  tablesChanged: markTablesChanged,
  suspendLive: suspendLiveUpdates,
  log: (line) => devLog(`[backup] ${line}`),
});

export { BackupError, type BackupErrorCode } from './format';
export { lastBackupDay } from './lastBackup';
export { type BackUpResult, type PickedFile } from './actions';
export { type BackupEstimate, type BackupOptions, type BackupStep, type MadeBackup, type OpenedBackup } from './service';

export interface BackupStatus {
  /** Day for "Last backup: 3 Dec 2026", null = "Never". */
  lastBackupDay: string | null;
  lastBackupBytes: number | null;
  /** "Automatic backup: Weekly" is on. */
  weekly: boolean;
}

/** Backup screen header state. */
export function useBackupStatus(): BackupStatus {
  'use no memo';
  return useLive(
    () => {
      const s = getSettings(db);
      return { lastBackupDay: lastBackupDay(s.lastBackupAt, new Date()), lastBackupBytes: s.lastBackupBytes, weekly: autoBackupMode(db) === 'weekly' };
    },
    [],
    ['settings'],
  );
}

/** "About 152 MB" (reads file sizes: call on focus, not per frame). */
export function backupEstimate() {
  return estimateBackup(expoFileStore, getSetting(db, 'deletePending')?.files);
}

/** "Automatic backup: Weekly" state for the screen (re-reads when settings change). */
export function useWeeklyStatus(): ReturnType<typeof backupActions.weeklyStatus> {
  'use no memo';
  return useLive(() => backupActions.weeklyStatus(), [], ['settings']);
}
