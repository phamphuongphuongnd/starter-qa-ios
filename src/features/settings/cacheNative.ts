/** Copies the app leaves in its cache folder (Jest mocks this file). The phone clears the cache only when it needs room. */
import { Directory, File, Paths } from 'expo-file-system';

const MIN_AGE_MS = 10_000;
/** Last exported backup · picked backups · picked pictures · pictures being resized · last PDF / CSV export · expo-print. */
const FOLDERS = ['backup', 'DocumentPicker', 'ImagePicker', 'ImageManipulator', 'export', 'Print'];

/** Delete all: nothing of the user's stays behind in the cache either. Never throws. */
export function emptyCache(): void {
  for (const name of FOLDERS) {
    try {
      const dir = new Directory(Paths.cache, name);
      if (dir.exists) dir.delete();
    } catch {
      // Cache only.
    }
  }
}

/**
 * App start: copies of picked backups (each as big as the backup) left by an app that was killed while restoring. A copy
 * younger than `MIN_AGE_MS` may be in use. Not the ImagePicker folder: a picture chosen before a kill may still be taken from there.
 * Never throws.
 */
export function dropLeftPicks(now = Date.now()): number {
  let n = 0;
  try {
    const dir = new Directory(Paths.cache, 'DocumentPicker');
    if (!dir.exists) return 0;
    for (const entry of dir.list()) {
      try {
        if (entry instanceof File && now - (entry.lastModified ?? 0) < MIN_AGE_MS) continue;
        entry.delete();
        n++;
      } catch {
        // Next start.
      }
    }
  } catch {
    // Cache only.
  }
  return n;
}

/** The picker's copy of a backup file (as big as the backup), once the restore is done with it. Never throws. */
export function dropPickedFile(uri: string): void {
  try {
    if (!uri.startsWith(Paths.cache.uri)) return;
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Cache only.
  }
}
