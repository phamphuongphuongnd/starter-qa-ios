/**
 * Whole folders in one call to the phone (B-09). A File object and a size question per file cost ~1.5 s of JS thread with
 * 500 drawings on an emulator, every time the Settings tab opened.
 */
import { Directory, Paths } from 'expo-file-system';

const dirAt = (path: string) => new Directory(Paths.document, path);

function walk(dir: Directory, prefix: string, out: string[]) {
  // The records behind `list()`, without making a File object of each.
  for (const { isDirectory, uri } of dir.listAsRecords()) {
    const path = `${prefix}/${decodeURIComponent(uri.replace(/\/+$/, '').split('/').pop()!)}`;
    if (isDirectory) walk(new Directory(uri), path, out);
    else out.push(path);
  }
}

/**
 * Every file under `dir` (relative to the document folder, recursive) as relative paths; [] when missing. Throws when the
 * folder cannot be read: a backup must fail then, not come out without the pictures.
 */
export function filesUnder(dir: string): string[] {
  const d = dirAt(dir);
  if (!d.exists) return [];
  const out: string[] = [];
  walk(d, dir, out);
  return out;
}

/** Bytes of everything under `dir`, 0 when missing. Added up by the phone. */
export function bytesUnder(dir: string): number {
  try {
    const d = dirAt(dir);
    return d.exists ? (d.size ?? 0) : 0;
  } catch {
    return 0;
  }
}
