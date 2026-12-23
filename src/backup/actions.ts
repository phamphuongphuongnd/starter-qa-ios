/**
 * Backup screen buttons as one object per environment: `makeBackupActions(env)` — the phone's instance is `backupActions` in
 * ./index.ts, tests pass fakes. "Last backup" changes only when the file surely got saved. Files go through streams
 * (stream.ts): nothing here holds a whole backup in memory.
 */
import { getSettings, updateSettings } from '@/db/repos/settings';

import { autoBackupFailedAt, runAutoBackup, type AutoEnv, type AutoResult } from './auto';
import { DEVICE_KEYS, autoBackupMode, getDeviceValue, setDeviceValue, type AutoBackupMode } from './deviceStore';
import { BACKUP_KDF, BackupError, keyToJson, looksLikeNoSpace, newBackupKey } from './format';
import {
  SPACE_MARGIN,
  buildBackup,
  discardOpened,
  inspectBackup,
  openBackup,
  recordBackup,
  restoreBackup,
  type BackupOptions,
  type BackupOutput,
  type MadeBackup,
  type OnStep,
  type OpenedBackup,
} from './service';
import { shownFileName } from './pickedName';
import type { ByteSource, OnProgress } from './stream';

/** A folder the user picked (Android SAF / iOS Files) for this one backup. */
export interface PickedFolder {
  /**
   * Copies the made file in, piece by piece; resolves once completely written, with the name it got: never a file that was
   * there before ("name (2)" instead). Closes `from`, also when it fails.
   */
  write(name: string, from: ByteSource): Promise<string>;
}

/** A picked backup file (a cache copy the picker made), opened as many times as needed. */
export interface PickedFile {
  uri: string;
  size: number;
  /** The file's name, shortened, to show only (never a path). Missing when the picker gives none. */
  name?: string;
}

export interface BackupEnv extends AutoEnv {
  /** Folder picker for one backup; null = cancelled. */
  pickFolder: () => Promise<PickedFolder | null>;
  /** Folder picker for the weekly backup: a uri kept across restarts (Android tree / iOS bookmark) + its shown name. */
  pickAutoFolder: () => Promise<{ uri: string; label: string } | null>;
  /** System file picker; null = cancelled. */
  pickFile: () => Promise<PickedFile | null>;
  /** Reads a file outside the app (the picked backup, the made backup) piece by piece. */
  openInput: (uri: string) => ByteSource;
  /** A new file in the cache for the backup being made (older exported ones removed). */
  output: (fileName: string) => BackupOutput;
  /** Share sheet; false when the phone has none. */
  share: (uri: string, dialogTitle: string) => Promise<boolean>;
  /** One line per backup / restore read (size, time, MB/s) — the phone logs it so a slow path shows in logcat. */
  log?: (line: string) => void;
}

/**
 * 'folder' = written and recorded. 'shared' = the share sheet closed, but Android / iOS don't say whether the file was
 * saved or the sheet cancelled (A008 B-68) → nothing recorded: S-20 asks "Did you save the backup?" → `confirmShared`.
 */
export type BackUpResult = { where: 'folder'; made: MadeBackup; savedAs: string } | { where: 'shared'; made: MadeBackup } | { where: 'cancelled' | 'not_shared' };

/** `src`, reporting the bytes read so far after every read. */
function countedSource(src: ByteSource, onRead: (bytes: number) => void): ByteSource {
  let got = 0;
  return {
    size: src.size,
    async read(max) {
      const b = await src.read(max);
      got += b.length;
      onRead(got);
      return b;
    },
    close: () => src.close(),
  };
}

export function makeBackupActions(env: BackupEnv) {
  /**
   * The weekly run under way and its folder: app start, app back to the front and the background task share it (never two
   * backups). A call for ANOTHER folder ("Choose it again" while the run on the lost folder is still going — B-08) waits
   * for it and then runs on its own.
   */
  let autoRun: { folder: string | null; run: Promise<AutoResult> } | null = null;
  /**
   * One weekly run at a time. `force` ("turn on" — a backup now even if one is not due): after the run under way; if
   * that one was for the same folder and made a backup, it is the one (never two files — B-20).
   */
  const sharedRun = (force: boolean): Promise<AutoResult> => {
    const folder = getSettings(env.db).backupFolderUri;
    if (!force && autoRun && autoRun.folder === folder) return autoRun.run;
    const sameFolder = autoRun?.folder === folder;
    const before: Promise<AutoResult | null> = autoRun?.run ?? Promise.resolve(null);
    const run: Promise<AutoResult> = before
      .catch(() => null)
      .then((prev) => (force && sameFolder && prev === 'done' ? prev : runAutoBackup(env, force ? { force: true } : {})))
      .catch((): AutoResult => 'failed')
      .then((r) => {
        if (r !== 'off' && r !== 'not_due') env.tablesChanged?.(['settings']);
        return r;
      })
      .finally(() => {
        if (autoRun?.run === run) autoRun = null;
      });
    autoRun = { folder, run };
    return run;
  };
  const timed = async <T>(what: string, bytes: (r: T) => number, run: () => Promise<T>): Promise<T> => {
    const t0 = Date.now();
    const r = await run();
    if (env.log) {
      const s = Math.max(1, Date.now() - t0) / 1000;
      const mb = bytes(r) / 1048576;
      env.log(`${what}: ${mb.toFixed(1)} MB in ${s.toFixed(1)} s (${(mb / s).toFixed(1)} MB/s)`);
    }
    return r;
  };
  /**
   * B4-44: a restore step failing with something other than a BackupError (the picker's cache copy, a folder move,
   * the database) on a phone that is full, or that says so, is "Not enough storage to restore" — not "Something went
   * wrong". Nothing was changed either way (every step undoes itself).
   */
  const spaceAware = async <T>(need: number, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      if (e instanceof BackupError) throw e;
      let free = Infinity;
      try {
        free = env.files.freeBytes();
      } catch {
        // unknown: judge by the error alone
      }
      if (looksLikeNoSpace(e) || free < need + SPACE_MARGIN) throw new BackupError('no_space', String((e as Error)?.message ?? e));
      throw e;
    }
  };
  const build = (opts: BackupOptions, onStep?: OnStep, onProgress?: OnProgress) =>
    timed(`backup made${opts.password ? ' (password)' : ''}`, (m: MadeBackup) => m.size, () => buildBackup(env, env.output, opts, onStep, onProgress));
  return {
    /**
     * "Back up now" → "Save to a folder". The folder is picked first, then the file is made and copied in: one
     * progress over both (making = first half, copying = second half, ends at exactly 100 %).
     */
    async backUpToFolder(opts: BackupOptions, onStep?: OnStep, onProgress?: OnProgress): Promise<BackUpResult> {
      const folder = await env.pickFolder();
      if (!folder) return { where: 'cancelled' };
      const made = await build(opts, onStep, onProgress && ((done, total) => onProgress(done, 2 * total)));
      let savedAs: string;
      try {
        const copy = env.openInput(made.uri);
        savedAs = await folder.write(made.fileName, onProgress ? countedSource(copy, (n) => onProgress(made.size + n, 2 * made.size)) : copy);
        onProgress?.(2 * made.size, 2 * made.size);
      } finally {
        made.discard();
      }
      recordBackup(env.db, made);
      env.tablesChanged?.(['settings']);
      return { where: 'folder', made, savedAs };
    },

    /** "Back up now" → "Share…" (Drive, Files, email). The cache file stays for the receiving app; the next backup clears it. */
    async backUpAndShare(opts: BackupOptions & { dialogTitle?: string }, onStep?: OnStep, onProgress?: OnProgress): Promise<BackUpResult> {
      const made = await build(opts, onStep, onProgress);
      if (!(await env.share(made.uri, opts.dialogTitle ?? made.fileName))) {
        made.discard();
        return { where: 'not_shared' };
      }
      return { where: 'shared', made };
    },

    /** The user said the shared file was saved: now it counts as "Last backup". */
    confirmShared(made: Pick<MadeBackup, 'createdAt' | 'size'>): void {
      recordBackup(env.db, made);
      env.tablesChanged?.(['settings']);
    },

    /**
     * "Restore from file" step 1: pick it and read its 64-byte header (throws BackupError not_backup / newer_version /
     * corrupt before asking for a password). null = cancelled.
     */
    async pickRestoreFile(): Promise<(PickedFile & { needsPassword: boolean }) | null> {
      const file = await spaceAware(0, env.pickFile);
      if (!file) return null;
      return { ...file, name: shownFileName(file.name), ...(await inspectBackup(env.openInput(file.uri))) };
    },

    /** Step 2 (password when needed): read + fully checked, files staged; the phone's data not touched yet. */
    open: (file: PickedFile, password: string | null, onStep?: OnStep, onProgress?: OnProgress): Promise<OpenedBackup> =>
      spaceAware(file.size, () =>
        timed(`backup read${password ? ' (password)' : ''}`, (o: OpenedBackup) => o.bytes, () => openBackup(env, env.openInput(file.uri), password, onStep, onProgress)),
      ),

    /** "Replace everything on this phone?" → No. */
    cancelRestore: () => discardOpened(env),

    /** Step 3, after "Replace everything on this phone?". */
    restore: (opened: OpenedBackup, onStep?: OnStep): Promise<void> => spaceAware(0, () => restoreBackup(env, opened, onStep)),

    // ------------------------------------------------------------- weekly automatic backup (A010 S-22)

    /**
     * "Automatic backup: Weekly": pick the folder (kept across restarts), remember the password's key on this phone only
     * (null = plain files), then one backup right away so the user sees it works. false = folder picker cancelled.
     */
    async turnOnWeekly(password: string | null): Promise<boolean> {
      const picked = await env.pickAutoFolder();
      if (!picked) return false;
      const key = password ? await newBackupKey(password, env.rng, env.kdfIterations ?? BACKUP_KDF.iterations) : null;
      updateSettings(env.db, { backupFolderUri: picked.uri });
      setDeviceValue(env.db, DEVICE_KEYS.backupFolderLabel, picked.label);
      setDeviceValue(env.db, DEVICE_KEYS.backupKey, key ? keyToJson(key) : null);
      setDeviceValue(env.db, DEVICE_KEYS.autoBackup, 'weekly');
      setDeviceValue(env.db, DEVICE_KEYS.autoBackupFailedAt, null);
      env.tablesChanged?.(['settings']);
      // Through the shared run: the app coming back from the folder picker also asks for a run (STARTER B-20 — two
      // backups at once: a false red line, or two files).
      await sharedRun(true);
      env.tablesChanged?.(['settings']);
      return true;
    },

    /** "Automatic backup: Off". The folder and the files already in it stay; the stored key is forgotten. */
    turnOffWeekly(): void {
      setDeviceValue(env.db, DEVICE_KEYS.autoBackup, null);
      setDeviceValue(env.db, DEVICE_KEYS.backupKey, null);
      setDeviceValue(env.db, DEVICE_KEYS.autoBackupFailedAt, null);
      env.tablesChanged?.(['settings']);
    },

    /** "Choose it again" after the folder was lost (the stored key stays). false = cancelled. */
    async chooseFolderAgain(): Promise<boolean> {
      const picked = await env.pickAutoFolder();
      if (!picked) return false;
      updateSettings(env.db, { backupFolderUri: picked.uri });
      setDeviceValue(env.db, DEVICE_KEYS.backupFolderLabel, picked.label);
      setDeviceValue(env.db, DEVICE_KEYS.autoBackupFailedAt, null);
      env.tablesChanged?.(['settings']);
      return true;
    },

    /**
     * App start / app back to the front / background task: a backup only when one is due. Never throws. A call while
     * one runs gets that run (STARTER B-07: the start-up run and the run-on-return can meet).
     */
    runAutoIfDue(): Promise<AutoResult> {
      return sharedRun(false);
    },


    /** For the screen: "Weekly · to Starter (Google Drive)" and whether the last run failed. */
    weeklyStatus(): { mode: AutoBackupMode; folderLabel: string | null; failedAt: string | null; hasPassword: boolean } {
      return {
        mode: autoBackupMode(env.db),
        folderLabel: getDeviceValue(env.db, DEVICE_KEYS.backupFolderLabel),
        failedAt: autoBackupFailedAt(env.db),
        hasPassword: getDeviceValue(env.db, DEVICE_KEYS.backupKey) !== null,
      };
    },
  };
}

export type BackupActions = ReturnType<typeof makeBackupActions>;
