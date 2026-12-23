/**
 * Where the app keeps its files, as paths RELATIVE to the document directory — the database stores these; an iOS
 * reinstall / a restore on another phone moves the container, absolute URIs would break (A010).
 *   photos/     STARTER demo: note photos (+ 512 px thumbs) → in backups. Add the app's own folders to BACKUP_ROOTS.
 *   incoming/   a cache file being copied in (.part) → never backed up; cleaned when the app opens
 * Pure (no Expo import).
 */

export const PHOTOS_DIR = 'photos';
/** Copies from the cache land here before their rename into place (adoptFile.ts). */
export const INCOMING_DIR = 'incoming';
/** Folders a backup carries and a restore replaces. STARTER: the app's user-file folders. */
export const BACKUP_ROOTS = [PHOTOS_DIR] as const;
/** Restore (src/backup): the backup's files are staged here while the file is checked… */
export const RESTORE_STAGING = 'restore-staging';
/** …the phone's folders wait here during "Replace", so a failure can put them back… */
export const RESTORE_OLD = 'restore-old';
/** …and this journal says a "Replace" is under way (crash recovery at the next start). */
export const RESTORE_JOURNAL = 'restore-journal.json';
/** "Delete everything" is under way (deleteAll.ts). Outside the backup's folders: never in a backup. */
export const DELETE_ALL_MARK = 'delete-all.pending';
/** Temporary folders Delete all empties first (on a full phone SQLite needs a little room to delete). */
export const TEMP_DIRS = [INCOMING_DIR] as const;
/** Every folder the app owns (Delete all data empties them). */
export const APP_ROOTS = [...BACKUP_ROOTS, ...TEMP_DIRS, RESTORE_STAGING, RESTORE_OLD] as const;

export const THUMB_EDGE = 512;

const pad = (n: number) => String(n).padStart(2, '0');

/** `20261208-093015` (local time) — files sort by when they were made. */
export function stamp(at: Date): string {
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
}

const safeToken = (t: string) => t.replace(/[^a-z0-9]/gi, '').slice(0, 12) || '0';

/**
 * `photos/n-20261208-093015-ab12cd.jpg` (time + random token: two saves never collide). A PNG keeps `.png`: it may be
 * transparent, and its thumbnail must stay PNG too (B-03: a JPEG thumbnail turned the see-through parts black).
 */
export function photoPath(at: Date, token: string, ext: 'jpg' | 'png' = 'jpg'): string {
  return `${PHOTOS_DIR}/n-${stamp(at)}-${safeToken(token)}.${ext}`;
}

/** The thumbnail beside a photo: `photos/n-….thumb.jpg` (`.thumb.png` for a PNG). */
export function thumbPathFor(file: string): string {
  return file.replace(/\.([a-z0-9]+)$/i, (_, ext: string) => `.thumb.${ext.toLowerCase() === 'png' ? 'png' : 'jpg'}`);
}

/**
 * A safe relative path under one of the app's folders: no absolute path, no "..", no backslash, no empty segment.
 * Throws otherwise — a bad path (e.g. from a crafted backup) must never delete or overwrite something else.
 */
export function assertAppPath(path: string, roots: readonly string[] = BACKUP_ROOTS): string {
  const parts = path.split('/');
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.includes(':') ||
    parts.length < 2 ||
    parts.some((p) => p === '' || p === '.' || p === '..') ||
    !roots.includes(parts[0]!)
  ) {
    throw new Error('Invalid app file path');
  }
  return path;
}
