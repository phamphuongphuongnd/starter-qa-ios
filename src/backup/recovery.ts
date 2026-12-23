/**
 * The app was killed in the middle of a restore: put the phone back into ONE consistent state at the next start,
 * before anything reads the photos (and before the orphan clean-up, which would otherwise delete files of the restore).
 *
 * - Killed while opening the file (staging only, no journal): the staged files are removed. Nothing else changed.
 * - Killed during "Replace" (journal present):
 *   - the journal's token is in the database (`restoreId`) ⇒ the swap is OVER (rows committed — the folders were moved in
 *     before — or the old folders put back, which writes the token too) ⇒ only the leftovers are removed, nothing else;
 *   - otherwise ⇒ the rows are the phone's own (SQLite rolled the transaction back) ⇒ ROLL BACK: every folder moved
 *     aside goes back, folders moved in are removed; then the token is written, so a refusing leftover can't make the
 *     next start undo it again.
 * - A journal that can't be read (killed while writing it — before any folder moved): roll back from what is on disk.
 * Every step is idempotent: killed again during recovery, the next start completes it.
 */
import { getSetting } from '@/db/repos/settings';
import type { AppDb } from '@/db/types';
import { BACKUP_ROOTS, RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING } from '@/db/services/paths';

import { cleanUpRestore, markSettled, type BackupFiles, type RestoreJournal } from './service';

export type RecoveryOutcome = 'nothing' | 'staging_removed' | 'finished' | 'rolled_back';

async function readJournal(files: BackupFiles): Promise<RestoreJournal | null> {
  if (!files.exists(RESTORE_JOURNAL)) return null;
  const src = files.openRead(RESTORE_JOURNAL);
  try {
    const parts: Uint8Array[] = [];
    for (let n = 0; n < 64; n++) {
      const p = await src.read(64 * 1024);
      if (!p.length) break;
      parts.push(p);
    }
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      all.set(p, o);
      o += p.length;
    }
    const j = JSON.parse(new TextDecoder().decode(all)) as RestoreJournal;
    return j && j.v === 1 && typeof j.token === 'string' && Array.isArray(j.roots) ? j : null;
  } catch {
    return null;
  } finally {
    src.close();
  }
}

/** What a restore leaves in the document folder until it finished or was rolled back (journal, folders). */
export const RESTORE_LEFTOVERS: readonly string[] = [RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING];

/** `names`: the entries of the document folder. None of them a restore leftover ⇒ nothing to recover. */
export function hasRestoreLeftovers(names: Iterable<string>): boolean {
  for (const n of names) if (RESTORE_LEFTOVERS.includes(n)) return true;
  return false;
}

/**
 * App start (cold start 2026-12-10): `leftovers()` — ONE listing of the document folder on the phone — decides whether
 * `recoverInterruptedRestore` (and the backup code it needs) runs at all. A failing check counts as "maybe": recover.
 */
export async function recoverIfLeftovers(deps: { db: AppDb; files: BackupFiles }, leftovers: () => boolean): Promise<RecoveryOutcome> {
  let maybe = true;
  try {
    maybe = leftovers();
  } catch {
    // keep `maybe`
  }
  return maybe ? recoverInterruptedRestore(deps) : 'nothing';
}

const has = (files: BackupFiles, dir: string) => files.list(dir).length > 0;

/** Call once at app start (after migrations, before screens read photos / before `cleanUpOnStart`). Never throws. */
export async function recoverInterruptedRestore(deps: { db: AppDb; files: BackupFiles }): Promise<RecoveryOutcome> {
  const { db, files } = deps;
  try {
    const journalFile = files.exists(RESTORE_JOURNAL);
    const oldLeft = BACKUP_ROOTS.some((r) => has(files, `${RESTORE_OLD}/${r}`));
    if (!journalFile && !oldLeft) {
      if (!has(files, RESTORE_STAGING)) {
        // Empty restore folders (no journal, no file in them) mean nothing; removed so the next start's
        // `hasRestoreLeftovers` check finds nothing and skips this function.
        files.deleteDir(RESTORE_OLD);
        files.deleteDir(RESTORE_STAGING);
        return 'nothing';
      }
      files.deleteDir(RESTORE_STAGING);
      return 'staging_removed';
    }

    const journal = await readJournal(files);
    // `restoreId` = the journal's token: the swap is over — the rows were committed, or the old folders are back. Only
    // leftovers remain; whatever is in designs/ and results/ is in use and may have been added to since: never touched.
    if (journal && getSetting(db, 'restoreId') === journal.token) {
      cleanUpRestore(files);
      return 'finished';
    }

    // Roll back. Without a readable journal: whatever was moved aside goes back (a folder never moved aside stays).
    const roots = journal?.roots ?? BACKUP_ROOTS.map((root) => ({ root, hadOld: true, hasNew: true }));
    for (const { root, hadOld } of roots) {
      if (has(files, `${RESTORE_OLD}/${root}`)) {
        files.deleteDir(root);
        await files.moveDir(`${RESTORE_OLD}/${root}`, root);
      } else if (!hadOld) {
        // The phone had nothing here: anything present was moved in by the restore.
        files.deleteDir(root);
      }
    }
    if (journal) markSettled(db, journal.token); // from here a kill or a refusing folder can't make the next start roll back again
    files.deleteDir(RESTORE_STAGING);
    files.deleteDir(RESTORE_OLD);
    files.deleteFile(RESTORE_JOURNAL);
    return 'rolled_back';
  } catch {
    // Next start tries again; the journal is only removed once a recovery completed.
    return 'nothing';
  }
}
