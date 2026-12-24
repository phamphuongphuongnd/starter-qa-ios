/**
 * Why the database could not be opened at start (B-21) → which message app/_layout.tsx shows. Pure.
 *
 * On a nearly full phone the error does not always say so: expo-sqlite reports "Error code 13: database or disk is
 * full" for a failed statement, but a failed open is only "Could not open database starter.db.", and SQLite's shared
 * memory file failing to grow is "disk I/O error" (code 4874, errno 28 ENOSPC underneath — seen in logcat for
 * WorkManager's database on the emulator). So: the message says full, OR the phone has little free space left. On
 * the emulator (API 36) opening failed below ~80 MB free (+ 16 MB kept for the system) and worked from 128 MB.
 * Anything else (a damaged file, a wrong bundle) keeps the general message.
 */
import { looksLikeNoSpace } from '@/backup/format';

/** Below this the "phone full" message is shown (with a little room the database opens fine). */
export const LOW_SPACE_BYTES = 200 * 1024 * 1024;

export type DbFailure = 'full' | 'failed';

export function dbFailureKind(error: unknown, freeBytes: () => number): DbFailure {
  if (looksLikeNoSpace(error)) return 'full';
  try {
    const free = freeBytes();
    return Number.isFinite(free) && free >= 0 && free < LOW_SPACE_BYTES ? 'full' : 'failed';
  } catch {
    return 'failed';
  }
}
