/**
 * A picture the person made but has not saved yet (a photo on S-10, an import on S-14) must not wait in the cache: when the
 * phone is nearly full Android empties the caches of running apps too, and "Save" then failed for good although there was
 * room again (B-21). It waits in files/incoming, which only this app empties (at its next start, housekeeping.ts).
 */
import { Directory, File, Paths } from 'expo-file-system';

import { holdFromCleanup } from '../inFlight';
import { INCOMING_DIR } from '../paths';

/**
 * Moves a file of the cache to files/incoming under its own name (a rename: at once, and it needs no free space); resolves with
 * its new uri, or the old one when it cannot be moved. Saving copies it on into its place, so it does not end up counted as cache.
 */
export async function keepUntilSaved(uri: string): Promise<string> {
  try {
    const name = uri.split('/').pop()!;
    const dir = new Directory(Paths.document, INCOMING_DIR);
    dir.create({ idempotent: true, intermediates: true });
    const to = new File(dir, name);
    holdFromCleanup(name);
    await new File(uri).move(to, { overwrite: true });
    return to.uri;
  } catch {
    return uri;
  }
}

/** False when there is nothing (left) to save in it. A file that cannot be asked is taken as there: saving will tell. */
export function fileThere(uri: string): boolean {
  try {
    const f = new File(uri);
    return f.exists && f.size !== 0;
  } catch {
    return true;
  }
}
