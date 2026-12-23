/**
 * Backup & restore: one file of the database + the app's user files (BACKUP_ROOTS), optional password; restoring one
 * replaces everything after the whole file was checked (lõi A003 S-20, tên file + tự sao lưu A010). The file is a stream of ≤ 1 MiB frames (stream.ts): backup and restore keep a few MiB in
 * memory whatever the size (a zip held whole ran out of memory at 130 MB — A002, 2026-12-09).
 * Native parts (files, picker, share) come in through `BackupFiles` / `BackupOutput` so Jest runs all of it. Never logs
 * data or file contents. STARTER: rename BACKUP_EXTENSION / BACKUP_BASENAME (and format.ts MAGIC, stream.ts APP_ID).
 */
import { countDataJson, dumpJson, replaceAllDataJson, TABLE_NAMES, type DataJsonCounts } from '@/db/repos/data';
import { DEVICE_LOCAL_SETTINGS, getSetting, getSettings, updateSettings, type AppSettings } from '@/db/repos/settings';
import type { AppDb } from '@/db/types';
import { localIso } from '@/domain/dates';
import { BACKUP_ROOTS, RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING } from '@/db/services/paths';

import { BACKUP_KDF, BackupError, KDF_NONE, looksLikeNoSpace, newBackupKey, writeHeader, type BackupKey, type Rng } from './format';
import { deviceRows, isDeviceKey } from './deviceStore';
import { clampToNow } from './lastBackup';
import { readBackupStream, readStreamHeader, writeBackupStream, type BackupCounts, type ByteSink, type ByteSource, type Manifest, type OnProgress } from './stream';

/** The app's own files for backup / restore (relative to the document directory). */
export interface BackupFiles {
  /** Every file under `root` (recursive), relative paths; [] when missing. */
  list(root: string): string[];
  size(path: string): number;
  /** Bytes of everything under `root` in one go, 0 when missing. */
  dirSize(root: string): number;
  /** Reads a file of the app piece by piece. */
  openRead(path: string): ByteSource;
  /** Creates (or empties) a file of the app, folders as needed, for writing piece by piece. */
  openWrite(path: string): ByteSink;
  /** Missing is fine. */
  deleteDir(path: string): void;
  /** A file of the app exists (the restore journal). */
  exists(path: string): boolean;
  /** Missing is fine. */
  deleteFile(path: string): void;
  /**
   * Moves a folder to `to` (same last name, e.g. `designs` → `restore-old/designs`; replaces `to`; parent created).
   * Missing `from` is fine. Resolves only once the move is complete.
   */
  moveDir(from: string, to: string): Promise<void>;
  freeBytes(): number;
}

/** Where a new backup file is written (the cache, for the share sheet / the folder copy). */
export interface BackupOutput {
  sink: ByteSink;
  uri: string;
  /** Removes the file (a failed or cancelled backup). */
  discard(): void;
}

export interface BackupDeps {
  db: AppDb;
  files: BackupFiles;
  rng: Rng;
  now?: () => Date;
  appVersion?: string | null;
  /** PBKDF2 cost (tests use a small one; the app the BACKUP_KDF default). */
  kdfIterations?: number;
  /** Tell open screens which tables changed (@/db markTablesChanged): restore's deletes send no change event. */
  tablesChanged?: (tables: readonly string[]) => void;
  /** Hold screen refreshes while a restore runs off the JS thread (@/db suspendLiveUpdates). */
  suspendLive?: () => () => void;
}

/** 'reading' = the picked file is being opened (header, password); 'checking' = its frames are read, checked and staged. */
export type BackupStep = 'packing' | 'encrypting' | 'reading' | 'checking' | 'restoring';
export type OnStep = (step: BackupStep) => void;

export { RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING };
/** STARTER: the app's own extension and file name start. */
export const BACKUP_EXTENSION = 'starterbackup';
export const BACKUP_BASENAME = 'Starter-backup';
export const BACKUP_MIME = 'application/octet-stream';
/** Room kept free beyond the file itself. */
export const SPACE_MARGIN = 20 * 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, '0');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "Starter-backup-2026-12-16-1545.starterbackup" (phone's local time, sorts by time, never a person's name — A010;
 * Phương 16/12: date + hour-minute, a name already in the folder becomes "… (2)", nothing there is ever replaced).
 */
export function backupFileName(at: Date, auto = false): string {
  return `${BACKUP_BASENAME}-${auto ? `${AUTO_BACKUP_TAG}-` : ''}${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${BACKUP_EXTENSION}`;
}

/** Our backup files, made by hand or by the weekly backup (also "… (2).ext"). */
export const BACKUP_NAME_PATTERN = new RegExp(`^${escapeRe(BACKUP_BASENAME)}-(?:weekly-)?\\d{4}-\\d{2}-\\d{2}-\\d{4}( \\(\\d+\\))?\\.${escapeRe(BACKUP_EXTENSION)}$`);

/**
 * The weekly backup's own files: `Starter-backup-weekly-2026-12-23-1251.starterbackup` (also "… (2)"). ONLY these are
 * rotated — a backup the user saved by hand into the same folder is never deleted (STARTER BB-98). Groups: stamp
 * (YYYY-MM-DD-HHMM, local time), copy number.
 */
export const AUTO_BACKUP_TAG = 'weekly';
export const AUTO_BACKUP_NAME_PATTERN = new RegExp(`^${escapeRe(BACKUP_BASENAME)}-${AUTO_BACKUP_TAG}-(\\d{4}-\\d{2}-\\d{2}-\\d{4})(?: \\((\\d+)\\))?\\.${escapeRe(BACKUP_EXTENSION)}$`);

export interface BackupOptions {
  /** null / '' = no password (the file opens anywhere; the screen says a password protects it). */
  password: string | null;
  /** A key derived before (the weekly backup's stored key, format.ts keyFromJson): used instead of `password`. */
  key?: BackupKey | null;
  /** The weekly backup: its own file name (AUTO_BACKUP_NAME_PATTERN), the only files it rotates. */
  auto?: boolean;
}

/**
 * The files a backup carries. `deleted`: files of a "Delete everything" that could not be removed yet — gone for the
 * user, so never in a backup.
 */
export function backupFilePaths(files: Pick<BackupFiles, 'list'>, deleted: readonly string[] = []): string[] {
  const gone = new Set(deleted);
  return BACKUP_ROOTS.flatMap((r) => files.list(r)).filter((p) => !gone.has(p));
}

export interface BackupEstimate {
  /** Bytes the file will roughly take (photos are stored as is; the database is small next to them). */
  bytes: number;
}

/** "About 152 MB". */
export function estimateBackup(files: Pick<BackupFiles, 'size' | 'dirSize'>, deleted: readonly string[] = []): BackupEstimate {
  // Whole folders at once; only what is already deleted for the user is asked one by one.
  const gone = deleted.filter((p) => BACKUP_ROOTS.some((r) => p.startsWith(`${r}/`)));
  const all = BACKUP_ROOTS.reduce((sum, r) => sum + files.dirSize(r), 0) - gone.reduce((sum, p) => sum + files.size(p), 0);
  // 64 KB: header, manifest, data.json of a typical database.
  return { bytes: 64 * 1024 + all };
}

export interface MadeBackup {
  /** The finished file (in the cache): share it or copy it to the picked folder. */
  uri: string;
  size: number;
  fileName: string;
  createdAt: string;
  encrypted: boolean;
  counts: BackupCounts & { files: number };
  /** Removes the cache file. */
  discard(): void;
}

/**
 * Streams a new backup into `output(fileName)`: the rows (built by SQLite), then every file in ≤ 1 MiB pieces.
 * Throws BackupError('no_space') before writing when the phone can't hold it; any failure removes the partial file.
 */
export async function buildBackup(
  deps: BackupDeps,
  output: (fileName: string) => BackupOutput,
  opts: BackupOptions,
  onStep?: OnStep,
  onProgress?: OnProgress,
): Promise<MadeBackup> {
  const at = deps.now?.() ?? new Date();
  const deleted = getSetting(deps.db, 'deletePending')?.files ?? [];
  const est = estimateBackup(deps.files, deleted);
  if (deps.files.freeBytes() < est.bytes + SPACE_MARGIN) throw new BackupError('no_space');
  onStep?.('packing');
  const { json, counts: rows } = await dumpJson(deps.db, { skipSettings: DEVICE_LOCAL_SETTINGS }, 'bytes');
  const counts: BackupCounts = Object.fromEntries(TABLE_NAMES.filter((n) => n !== 'settings').map((n) => [n, rows[n]]));
  const files = backupFilePaths(deps.files, deleted).map((path) => ({ path, size: deps.files.size(path) }));
  const key = opts.key ?? (opts.password ? await newBackupKey(opts.password, deps.rng, deps.kdfIterations ?? BACKUP_KDF.iterations) : null);
  if (key) onStep?.('encrypting');
  const createdAt = localIso(at);
  const fileName = backupFileName(at, opts.auto);
  const out = output(fileName);
  let size: number;
  try {
    size = await writeBackupStream({
      sink: out.sink,
      header: writeHeader(key, deps.rng),
      key,
      manifest: { createdAt, appVersion: deps.appVersion ?? null, counts: { ...counts, files: files.length }, files },
      data: json as Uint8Array,
      openFile: (p) => deps.files.openRead(p),
      onProgress,
    });
    out.sink.close();
  } catch (e) {
    out.sink.close();
    out.discard();
    throw e;
  }
  return { uri: out.uri, size, fileName, createdAt, encrypted: !!key, counts: { ...counts, files: files.length }, discard: out.discard };
}

/** After the file surely got saved: "Last backup: 8 Dec 2026". */
export function recordBackup(db: AppDb, made: Pick<MadeBackup, 'createdAt' | 'size'>): void {
  updateSettings(db, { lastBackupAt: made.createdAt, lastBackupBytes: made.size });
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Step 1 (right after picking): 64 bytes read — is it a backup, can this app open it, does it need a password? */
export async function inspectBackup(src: ByteSource): Promise<{ needsPassword: boolean }> {
  try {
    return { needsPassword: (await readStreamHeader(src)).kdf !== KDF_NONE };
  } finally {
    src.close();
  }
}

export interface OpenedBackup {
  manifest: Manifest;
  /** data.json bytes (rows only; SQLite checks, counts and restores it). */
  data: Uint8Array;
  /** For "Replace everything on this phone?": "Backup from 3 Dec 2026 · 12 notes". */
  counts: DataJsonCounts;
  createdAt: string;
  bytes: number;
}

/**
 * Step 2: reads and checks the WHOLE file frame by frame, writing its photos / videos into the staging folder as they
 * arrive (space checked first) — the phone's data is not touched. Throws BackupError not_backup · newer_version ·
 * password_needed · wrong_password · corrupt · no_space (staging removed). Then `restoreBackup`, or
 * `discardOpened` when the user says no.
 */
export async function openBackup(deps: Pick<BackupDeps, 'db' | 'files'>, src: ByteSource, password: string | null, onStep?: OnStep, onProgress?: OnProgress): Promise<OpenedBackup> {
  const { files } = deps;
  onStep?.('reading');
  files.deleteDir(RESTORE_STAGING);
  try {
    const read = await readBackupStream(src, password, {
      onManifest: (m) => {
        onStep?.('checking');
        const need = m.files.reduce((n, f) => n + f.size, 0);
        if (files.freeBytes() < need + SPACE_MARGIN) throw new BackupError('no_space');
      },
      sinkFor: (path) => files.openWrite(`${RESTORE_STAGING}/${path}`),
      onProgress,
    });
    const counts = await countDataJson(deps.db, read.data);
    if (!counts) throw new BackupError('corrupt', 'dump');
    return { manifest: read.manifest, data: read.data, counts, createdAt: read.manifest.createdAt, bytes: src.size };
  } catch (e) {
    files.deleteDir(RESTORE_STAGING);
    throw e;
  } finally {
    src.close();
  }
}

/** The user cancelled after step 2. */
export function discardOpened(deps: Pick<BackupDeps, 'files'>): void {
  deps.files.deleteDir(RESTORE_STAGING);
}

/** What a "Replace" in progress wrote before its first folder move (crash recovery: recovery.ts). */
export interface RestoreJournal {
  v: 1;
  /** Also written into settings (`restoreId`) in the rows' transaction: equal ⇒ the restored rows were committed. */
  token: string;
  roots: { root: string; hadOld: boolean; hasNew: boolean }[];
}

/**
 * A "Delete everything" still waiting for some files: the restore replaces designs/ and results/ whole, and a file of the
 * backup can have the very path of a deleted one — those leave its list in the rows' own transaction.
 */
const afterRestore = (p: AppSettings['deletePending']): AppSettings['deletePending'] =>
  p && { token: p.token, journal: null, files: p.files.filter((f) => !BACKUP_ROOTS.some((r) => f.startsWith(`${r}/`))) };

/**
 * "The folders and the rows agree again, only the restore's leftovers remain": the token goes into `restoreId`, as the
 * rows' transaction does on success. recovery.ts then removes leftovers and nothing else — never a file made since.
 * Best effort: a failing write leaves the old behaviour (a later start undoes the restore again).
 */
export function markSettled(db: AppDb, token: string): void {
  try {
    updateSettings(db, { restoreId: token });
  } catch {
    // Next start.
  }
}

/** The restore's leftovers, journal last (it is what tells a later start something is left). Never throws. */
export function cleanUpRestore(files: Pick<BackupFiles, 'deleteDir' | 'deleteFile'>): void {
  for (const run of [() => files.deleteDir(RESTORE_OLD), () => files.deleteDir(RESTORE_STAGING)]) {
    try {
      run();
    } catch {
      return; // the journal stays: the next start cleans up
    }
  }
  try {
    files.deleteFile(RESTORE_JOURNAL);
  } catch {
    // Next start.
  }
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export async function writeJournal(files: BackupFiles, j: RestoreJournal): Promise<void> {
  const sink = files.openWrite(RESTORE_JOURNAL);
  try {
    await sink.write(new TextEncoder().encode(JSON.stringify(j)));
  } finally {
    sink.close();
  }
}

/**
 * Step 3, "Replace". Order (every write / move awaited — expo-file-system's are Promises):
 *  0. a journal (restore-journal.json) says which folders existed and which are staged, with a random token;
 *  1. the phone's folders moved aside, the staged ones moved in (a failed move → the old folders go back);
 *  2. all rows in one transaction, the token among them (a bad row rolls back → the old folders go back too);
 *  3. old folders and staging deleted, then the journal.
 * Any failure leaves the phone's rows and files as they were; the app KILLED at any point is put right at the next
 * start by recovery.ts (token in the database ⇒ finish, else ⇒ put the old folders back). This phone's own settings
 * (onboarding, tips seen, last backup) are kept; "Last backup" becomes the file's date when that is newer.
 */
export async function restoreBackup(deps: BackupDeps, opened: OpenedBackup, onStep?: OnStep): Promise<void> {
  const { db, files } = deps;
  onStep?.('restoring');
  files.deleteDir(RESTORE_OLD);
  const journal: RestoreJournal = {
    v: 1,
    token: hex(deps.rng(8)),
    roots: BACKUP_ROOTS.map((root) => ({ root, hadOld: files.list(root).length > 0, hasNew: files.list(`${RESTORE_STAGING}/${root}`).length > 0 })),
  };

  // What has happened to each folder so far, to undo exactly that (a failed move-aside must not delete the folder).
  const aside: string[] = [];
  const movedIn = new Set<string>();
  const putBack = async () => {
    for (const root of [...aside].reverse()) {
      if (movedIn.has(root)) files.deleteDir(root);
      await files.moveDir(`${RESTORE_OLD}/${root}`, root);
    }
    // The folders are the phone's own again: from here a later start may only clean up (recovery.ts).
    markSettled(db, journal.token);
    cleanUpRestore(files);
  };
  const resume = deps.suspendLive?.();
  try {
    try {
      await writeJournal(files, journal);
      for (const root of BACKUP_ROOTS) {
        await files.moveDir(root, `${RESTORE_OLD}/${root}`);
        aside.push(root);
        await files.moveDir(`${RESTORE_STAGING}/${root}`, root);
        movedIn.add(root);
      }
    } catch (e) {
      await putBack();
      throw e;
    }

    const phone = getSettings(db);
    const own = { ...phone, restoreId: journal.token, deletePending: afterRestore(phone.deletePending) };
    // This phone's own: its settings and its device.* rows (stored backup key, auto-backup mode — deviceStore.ts).
    const keep = [...DEVICE_LOCAL_SETTINGS.map((key) => ({ key, value: JSON.stringify(own[key]) })), ...deviceRows(db)];
    const local = new Set<string>(DEVICE_LOCAL_SETTINGS);
    const settingsOf = (fromFile: { key: string; value: string }[]) => [
      ...fromFile.filter((r) => typeof r.key === 'string' && typeof r.value === 'string' && !local.has(r.key) && !isDeviceKey(r.key)),
      ...keep,
    ];
    try {
      await replaceAllDataJson(db, opened.data, settingsOf);
    } catch (e) {
      await putBack();
      // a full phone (SQLITE_FULL) is not a damaged file (B4-44)
      throw new BackupError(looksLikeNoSpace(e) ? 'no_space' : 'corrupt', `rows: ${(e as Error)?.message ?? e}`);
    }
    // The restore is done (the rows carry the token). Clean-up is best effort: a folder that refuses to go is removed by
    // the next start, which then touches nothing else.
    cleanUpRestore(files);

    const last = getSettings(db).lastBackupAt;
    const fileAt = clampToNow(opened.createdAt, deps.now?.() ?? new Date());
    if (fileAt && (!last || new Date(last).getTime() < new Date(fileAt).getTime())) {
      updateSettings(db, { lastBackupAt: fileAt, lastBackupBytes: opened.bytes });
    }
  } finally {
    resume?.();
    deps.tablesChanged?.(TABLE_NAMES);
  }
}
