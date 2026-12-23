/**
 * Bringing a file the camera / image tools / video thumbnailer made in the CACHE into the app's files/ folder.
 * A move (rename) keeps the file's cache ownership — Android then counts our photos and videos as "Cache" in App info,
 * and "Clear cache" could look like it frees them (A002 3D, 2026-12-09). So a file from outside files/ is COPIED:
 * into `incoming/<name>.part` first (a crash mid-copy never leaves half a photo at its real path), then renamed into
 * place inside files/. The original is NOT deleted here: the caller does it (the returned function) once the database row
 * is written. Deleted sooner, a database that then failed (phone full) lost the user's only copy of the photo / video and
 * "Save" could not be tried again (B-08).
 * Pure: the phone's operations come in (./native/expoFiles.ts); Jest checks the order and the failures.
 */
import { INCOMING_DIR } from './paths';

export interface AdoptOps {
  /** Copies the file at `fromUri` to the relative `toPath` (parent folder created). */
  copy(fromUri: string, toPath: string): Promise<void>;
  /** Moves / renames the file at `fromUri` to the relative `toPath` (parent created, replaces what is there). */
  move(fromUri: string, toPath: string): Promise<void>;
  uriOf(path: string): string;
  deletePath(path: string): void;
  /** Best effort (a cache file left behind is the OS's to clear). */
  deleteUri(uri: string): void;
}

/** `incoming/<file name>.part`: never under a backed-up folder, emptied when the app opens. */
export const incomingPartFor = (path: string) => `${INCOMING_DIR}/${path.split('/').pop()}.part`;

/**
 * Resolves once the file is at `path` (in files/, owned as an app file), with the function that deletes the original (never
 * throws); rejects with nothing left at `path` and the original untouched.
 */
export async function adoptFile(ops: AdoptOps, fromUri: string, path: string): Promise<() => void> {
  const part = incomingPartFor(path);
  try {
    await ops.copy(fromUri, part);
    await ops.move(ops.uriOf(part), path);
  } catch (e) {
    ops.deletePath(part);
    throw e;
  }
  return () => {
    try {
      ops.deleteUri(fromUri);
    } catch {
      // The cache copy stays until the OS clears it.
    }
  };
}

/** `file:///a//b/` and `file:/a/b` → `/a/b/` (expo URIs come with one or three slashes). */
export function filePathOfUri(uri: string): string {
  const raw = uri.replace(/^file:\/*/i, '/');
  let p = raw;
  try {
    p = decodeURI(raw);
  } catch {
    // A stray % (not an escape): compare as written.
  }
  return p.replace(/\/{2,}/g, '/');
}

/** True when `uri` is `base` or inside it (both file URIs or absolute paths). */
export function isInside(uri: string, base: string): boolean {
  const root = filePathOfUri(base).replace(/\/?$/, '/');
  return filePathOfUri(uri).startsWith(root);
}
