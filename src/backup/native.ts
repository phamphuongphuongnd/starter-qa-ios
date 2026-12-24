/**
 * Phone side of backup (Jest never loads this file; tests pass fakes): expo-file-system 58 (FileHandle reads / writes
 * in pieces, folder moves), expo-document-picker, expo-sharing (shareNative.ts), expo-crypto. Every write / move / read of
 * expo-file-system 58 is a Promise and is awaited (2026-12-09 data-loss fix). Nothing here loads a whole file:
 * the file is streamed ≤ 1 MiB at a time (A002: a 130 MB restore ran out of memory with a zip).
 */
import * as DocumentPicker from 'expo-document-picker';
import { getRandomBytes } from 'expo-crypto';
import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';

import { Platform } from 'react-native';

import { bytesUnder, filesUnder } from '@/db/services/native/dirs';
import { withLockSuspended } from '@/lock/outside';

import { AndroidFolders } from '../../modules/android-folders';
import { IosFiles } from '../../modules/ios-files';

import { shareFile } from './shareNative';
import type { PickedFile, PickedFolder } from './actions';
import type { FolderPort } from './auto';
import { folderLabel } from './folderLabel';
import { bookmarkFolderPort, folderSetting, isBookmarkUri } from './iosFolder';
import { freeName } from './folderName';
import { BackupError, CHUNK, type Rng } from './format';
import { BACKUP_MIME, type BackupFiles, type BackupOutput } from './service';
import type { ByteSink, ByteSource } from './stream';

/** Hermes has no crypto.getRandomValues; expo-crypto uses the OS generator. */
export const nativeRng: Rng = (n) => getRandomBytes(n);

const docFile = (path: string) => new File(Paths.document, path);
const docDir = (path: string) => new Directory(Paths.document, path);

function ensureParent(path: string) {
  const parts = path.split('/');
  parts.pop();
  if (parts.length) new Directory(Paths.document, ...parts).create({ idempotent: true, intermediates: true });
}

/** A file read piece by piece (async reads: off the JS thread). */
function sourceOf(file: File): ByteSource {
  const h: FileHandle = file.open(FileMode.ReadOnly);
  const size = h.size ?? 0;
  let closed = false;
  return {
    size,
    read: (max) => h.readBytes(max),
    close() {
      if (!closed) h.close();
      closed = true;
    },
  };
}

/** A new (empty) file written piece by piece. Checks free space per piece: a full phone stops with no_space. */
function sinkOf(file: File): ByteSink {
  if (file.exists) file.delete();
  file.create();
  const h: FileHandle = file.open(FileMode.Truncate);
  let closed = false;
  return {
    async write(bytes) {
      if (Paths.availableDiskSpace < bytes.length + 5_000_000) throw new BackupError('no_space');
      await h.writeBytes(bytes);
    },
    close() {
      if (!closed) h.close();
      closed = true;
    },
  };
}

export const expoBackupFiles: BackupFiles = {
  list: filesUnder,
  dirSize: bytesUnder,
  size(path) {
    const f = docFile(path);
    return f.exists ? (f.size ?? 0) : 0;
  },
  openRead: (path) => sourceOf(docFile(path)),
  openWrite(path) {
    ensureParent(path);
    return sinkOf(docFile(path));
  },
  deleteDir(path) {
    const d = docDir(path);
    if (d.exists) d.delete();
  },
  exists: (path) => docFile(path).exists,
  deleteFile(path) {
    const f = docFile(path);
    if (f.exists) f.delete();
  },
  async moveDir(from, to) {
    const src = docDir(from);
    if (!src.exists) return;
    const parts = to.split('/');
    const name = parts.pop();
    if (name !== from.split('/').pop()) throw new Error('moveDir keeps the folder name');
    const dest = docDir(to);
    if (dest.exists) dest.delete();
    const parent = parts.length ? new Directory(Paths.document, ...parts) : new Directory(Paths.document);
    if (parts.length) parent.create({ idempotent: true, intermediates: true });
    // move() into the parent keeps the folder's own name; a Promise in expo-file-system 58 (resolved = moved).
    await src.move(parent);
  },
  freeBytes: () => Paths.availableDiskSpace,
};

/** A file outside the app (picked backup, made backup) read piece by piece. */
/** The entries of the document folder, one listing (app start: `hasRestoreLeftovers`, recovery.ts). */
export const documentNames = (): string[] => Paths.document.list().map((e) => e.name);

export const openInput = (uri: string): ByteSource => sourceOf(new File(uri));

/** The backup being made, in the cache (older exported files removed first). */
export function cacheOutput(fileName: string): BackupOutput {
  const dir = new Directory(Paths.cache, 'backup');
  try {
    if (dir.exists) dir.delete();
  } catch {
    // The OS cleans the cache anyway.
  }
  dir.create({ intermediates: true, idempotent: true });
  const f = new File(dir, fileName);
  return {
    sink: sinkOf(f),
    uri: f.uri,
    discard: () => {
      try {
        if (f.exists) f.delete();
      } catch {
        // Cache.
      }
    },
  };
}

/** Share sheet. true = shown and closed — NOT that the file was saved (A008 B-68). */
export function shareBackupFile(uri: string, dialogTitle: string): Promise<boolean> {
  return shareFile(uri, { mimeType: BACKUP_MIME, dialogTitle });
}

/** "Restore from file": system file picker → its cache copy (read later in pieces), or null when cancelled. */
export async function pickBackupFile(): Promise<PickedFile | null> {
  const r = await withLockSuspended(() => DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false }));
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0]!;
  return { uri: a.uri, size: a.size ?? new File(a.uri).size ?? 0, name: a.name };
}

/**
 * Does this uri end with the file's own name? Yes for files (iOS) and the phone's storage / SD card; other apps' folders
 * (Drive: `acc=6;doc=…`) use document ids instead.
 */
const namedByUri = (uri: string) => uri.startsWith('file:') || uri.startsWith('content://com.android.externalstorage.documents/');

/**
 * The names in a picked folder, folders included. Throws when it can't be read. `info().files` has the real names everywhere,
 * but it also adds up the size of everything below the folder (a Downloads folder: thousands of queries), so it is only
 * asked where the uris don't tell.
 */
function namesIn(dir: Directory): string[] {
  if (namedByUri(dir.uri)) return dir.list().map((item) => item.name);
  const { files } = dir.info();
  if (!files) throw new Error('the picked folder cannot be read');
  return files;
}

/**
 * Copies `from` into `dir` as `name`, piece by piece, never over a file already there ("name (2)"); resolves with the name
 * it got. A copy that fails removes only the file it made. Closes `from`.
 */
async function writeInto(dir: Directory, name: string, from: ByteSource, mime = BACKUP_MIME): Promise<string> {
  let made: File | null = null;
  let handle: FileHandle | null = null;
  try {
    const free = freeName(name, namesIn(dir));
    made = dir.createFile(free, mime);
    const savedAs = namedByUri(made.uri) ? made.name : free; // the phone may still have changed it
    handle = made.open(FileMode.WriteOnly);
    for (;;) {
      const piece = await from.read(CHUNK);
      if (piece.length === 0) break;
      await handle.writeBytes(piece);
    }
    const done = handle;
    handle = null;
    done.close(); // can still fail (the provider had no room): then it is not saved
    return savedAs;
  } catch (e) {
    // Closed first: some providers refuse to delete an open file. Whatever these say, `e` is the reason.
    try {
      handle?.close();
    } catch {
      // Already failing.
    }
    try {
      made?.delete();
    } catch {
      // Provider refused: an incomplete file stays, "Restore" refuses it as damaged.
    }
    throw e;
  } finally {
    try {
      from.close();
    } catch {
      // Only read from: says nothing about the copy.
    }
  }
}

/**
 * Folder picker for one backup (Android SAF tree / iOS Files). The file is copied right away, piece by piece, while the
 * picked folder's permission is fresh. Nothing already in the folder is ever deleted or written over: a second backup in
 * the same minute becomes "… (2)", and a copy that fails removes only the file it made.
 */
export async function pickBackupFolder(): Promise<PickedFolder | null> {
  let dir: Directory | null;
  try {
    dir = await withLockSuspended(() => Directory.pickDirectoryAsync()); // App lock: not leaving the app
  } catch {
    return null; // cancelled
  }
  if (!dir) return null;
  const picked = dir;
  return { write: (name, from) => writeInto(picked, name, from) };
}

/**
 * Folder picker → a copy of a file from the cache (src/export: PDF / CSV), with the same rules as a backup: never over a
 * file already there ("name (2)"), a failed copy removes only what it made. The name it got; null = cancelled.
 */
export async function copyToPickedFolder(uri: string, name: string, mime: string): Promise<string | null> {
  let dir: Directory | null;
  try {
    dir = await withLockSuspended(() => Directory.pickDirectoryAsync()); // App lock: not leaving the app
  } catch {
    return null; // cancelled
  }
  if (!dir) return null;
  return writeInto(dir, name, openInput(uri), mime);
}

/**
 * Folder picker for the weekly backup (A010). Android: SAF tree uri (permission kept across restarts). iOS: the picked URL
 * is security-scoped and lapses when the app restarts → a bookmark is stored instead (./iosFolder.ts).
 */
export async function pickAutoFolder(): Promise<{ uri: string; label: string } | null> {
  let dir: Directory | null;
  try {
    dir = await withLockSuspended(() => Directory.pickDirectoryAsync()); // App lock: not leaving the app
  } catch {
    return null; // cancelled
  }
  if (!dir) return null;
  // A008 B-102: Drive's Directory.name is a document id — ask the provider for the folder's display name.
  const label = folderLabel(dir.uri, dir.name, Platform.OS === 'android' ? safDisplayName(dir.uri) : null);
  if (Platform.OS !== 'ios') return { uri: dir.uri, label };
  try {
    return { uri: folderSetting(IosFiles, dir.uri), label };
  } catch {
    // No bookmark for this folder: the plain URL works until the app restarts, then the screen asks to choose it again.
    return { uri: dir.uri, label };
  }
}

function safDisplayName(uri: string): string | null {
  try {
    return AndroidFolders?.displayName(uri) ?? null;
  } catch {
    return null;
  }
}

/** The stored weekly folder. Children by their real names (Drive lists document ids — fact expo-native-v2-gotchas B-45). */
export function folderPort(uri: string): FolderPort {
  if (isBookmarkUri(uri)) return bookmarkFolderPort(IosFiles, uri);
  const dir = () => {
    let d: Directory;
    try {
      d = new Directory(uri);
      if (!d.exists) throw new Error('gone');
    } catch {
      throw new BackupError('folder_gone');
    }
    return d;
  };
  const children = () => {
    const d = dir();
    const items = d.list();
    const names = namedByUri(d.uri) ? items.map((i) => i.name) : (d.info().files ?? []);
    const same = names.length === items.length;
    return items.flatMap((f, i) => (f instanceof File ? [{ file: f, name: same ? names[i]! : f.name }] : []));
  };
  return {
    list: async () => children().map((c) => c.name),
    write: (name, fileUri) => writeInto(dir(), name, sourceOf(new File(fileUri))),
    async remove(name) {
      children()
        .find((c) => c.name === name)
        ?.file.delete();
    },
  };
}
