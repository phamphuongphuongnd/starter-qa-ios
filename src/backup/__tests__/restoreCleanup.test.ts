/** @jest-environment node */
/**
 * A restore (or its undoing) whose last clean-up step fails while the app LIVES: the journal stays and the user goes on
 * using the app. The next start may only remove what the restore left aside — never a file made in the meantime.
 */
import { getNote, listNotes } from '@/db/repos/notes';
import { getSettings } from '@/db/repos/settings';
import { cleanUpOnStart } from '@/db/services/housekeeping';
import { saveNote } from '@/db/services/notes';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';

import { buildBackup, openBackup, restoreBackup, type OpenedBackup } from '../service';
import { recoverOnStart } from '../startRecovery';
import { backupFilesOf, memOutputs, memSource, testRng, type FakeBackupFiles } from '../testing/fakes';

const JOURNAL = 'restore-journal.json';
const onDisk = (t: TestDeps) => [...t.files.files.keys()].sort();
const leftovers = (t: TestDeps) => onDisk(t).filter((p) => p.startsWith('restore-'));

let seq = 0;
function phone(): TestDeps {
  const t = makeTestDeps({ now: '2026-12-09T10:00:00' });
  t.files.delayMs = 0;
  t.token = () => `k${++seq}`; // names never repeat, between phones either
  return t;
}
/** A note with a photo; returns the photo's path. */
async function photo(t: TestDeps, title: string): Promise<string> {
  const r = await saveNote(t, null, { title, body: '', amount: '', date: '2026-12-09' }, { kind: 'new', uri: t.files.temp(`${title}.jpg`, new TextEncoder().encode(title)) });
  if (!r.ok) throw new Error('save');
  return getNote(t.db, r.id)!.photoPath!;
}
/** A note without a photo. */
async function plain(t: TestDeps, title: string): Promise<void> {
  const r = await saveNote(t, null, { title, body: '', amount: '', date: '2026-12-09' });
  if (!r.ok) throw new Error('save');
}
async function backupOf(t: TestDeps): Promise<Uint8Array> {
  const out = memOutputs(0);
  const made = await buildBackup({ db: t.db, files: backupFilesOf(t.files), rng: testRng, now: () => t.clock.now() }, out.output, { password: null });
  return out.store.get(made.uri)!;
}
/** The phone's files, where deleting these folders / moving these folders fails. */
function refusing(t: TestDeps, no: { deleteDir?: RegExp; deleteFile?: RegExp }): FakeBackupFiles {
  const io = backupFilesOf(t.files);
  const { deleteDir, deleteFile } = io;
  io.deleteDir = (d) => {
    if (no.deleteDir?.test(d) && t.files.list(d).length) throw new Error(`failed to delete '${d}'`);
    deleteDir(d);
  };
  io.deleteFile = (p) => {
    if (no.deleteFile?.test(p)) throw new Error(`failed to delete '${p}'`);
    deleteFile(p);
  };
  return io;
}
async function restore(t: TestDeps, file: Uint8Array, io = backupFilesOf(t.files)) {
  await restoreBackup({ db: t.db, files: io, rng: testRng }, await openBackup({ db: t.db, files: io }, memSource(file), null));
}
const start = (t: TestDeps, io = backupFilesOf(t.files)) =>
  recoverOnStart({ db: t.db, files: t.files, backupFiles: io }, () => new Set(onDisk(t).map((p) => p.split('/')[0]!)), true);
const stillThere = (t: TestDeps, ...paths: string[]) => expect(paths.filter((p) => !t.files.exists(p))).toEqual([]);

describe('restored, but the old folder could not be deleted', () => {
  it('the backup has no photos/: a photo the user adds afterwards stays', async () => {
    const src = phone();
    await plain(src, 'Backup');
    const t = phone();
    const old = await photo(t, 'Old');
    const bad = refusing(t, { deleteDir: /^restore-old$/ });
    await restore(t, await backupOf(src), bad).catch(() => {});
    expect(leftovers(t)).toContain(JOURNAL);
    expect(t.files.exists(old)).toBe(false); // the restored notes don't point at it

    const fresh = await photo(t, 'New');
    await start(t, bad); // still refuses
    stillThere(t, fresh);
    await start(t);
    cleanUpOnStart(t);
    stillThere(t, fresh);
    expect(leftovers(t)).toEqual([]);
  });

  it('the backup has photos/: restored photos and a photo added afterwards stay', async () => {
    const src = phone();
    const restored = await photo(src, 'Backup');
    const t = phone();
    await photo(t, 'Old');
    const bad = refusing(t, { deleteDir: /^restore-old$/ });
    await restore(t, await backupOf(src), bad).catch(() => {});
    stillThere(t, restored);
    const fresh = await photo(t, 'New');
    await start(t, bad);
    await start(t);
    cleanUpOnStart(t);
    stillThere(t, fresh, restored);
    expect(leftovers(t)).toEqual([]);
  });

  it('it counts as restored (not "nothing was changed"), and "Last backup" is set', async () => {
    const src = phone();
    await photo(src, 'Backup');
    const t = phone();
    await photo(t, 'Old');
    await expect(restore(t, await backupOf(src), refusing(t, { deleteDir: /^restore-old$/ }))).resolves.toBeUndefined();
    expect(listNotes(t.db).map((r) => r.title)).toEqual(['Backup']);
    expect(getSettings(t.db).lastBackupAt).not.toBeNull();
  });

  it('another backup only OPENED afterwards (killed before "Replace") never replaces the photos in use', async () => {
    const src = phone();
    const restored = await photo(src, 'Backup');
    const other = phone();
    await photo(other, 'Other');
    const t = phone();
    await photo(t, 'Old');
    await restore(t, await backupOf(src), refusing(t, { deleteDir: /^restore-old$/ })).catch(() => {});
    const fresh = await photo(t, 'New');
    await openBackup({ db: t.db, files: backupFilesOf(t.files) }, memSource(await backupOf(other)), null);
    await start(t);
    stillThere(t, restored, fresh);
    expect(leftovers(t)).toEqual([]);
  });
});

describe('a restore that failed and was undone, but not completely', () => {
  /** The rows are refused, so everything is put back. */
  const badRows = (opened: OpenedBackup): OpenedBackup => ({ ...opened, data: new TextEncoder().encode('not json') });

  it('the phone had no photo, the staging folder refused to go: the first photo taken afterwards stays', async () => {
    const src = phone();
    await photo(src, 'Backup');
    const t = phone();
    const opened = await openBackup({ db: t.db, files: backupFilesOf(t.files) }, memSource(await backupOf(src)), null);
    const bad = refusing(t, { deleteFile: /^restore-journal\.json$/ });
    await expect(restoreBackup({ db: t.db, files: bad, rng: testRng }, badRows(opened))).rejects.toThrow();
    expect(listNotes(t.db)).toEqual([]);

    const fresh = await photo(t, 'New');
    await start(t, bad);
    stillThere(t, fresh);
    await start(t);
    cleanUpOnStart(t);
    stillThere(t, fresh);
    expect(onDisk(t)).toEqual([fresh, fresh.replace('.jpg', '.thumb.jpg')].sort());
  });

  it('the old photos are back, the journal refused to go: killed at any step of the next start, nothing is undone twice', async () => {
    const src = phone();
    await photo(src, 'Backup');
    const file = await backupOf(src);
    let kills = 0;
    for (let n = 1; n < 60; n++) {
      const t = phone();
      const old = [await photo(t, 'Old A'), await photo(t, 'Old B')];
      const opened = await openBackup({ db: t.db, files: backupFilesOf(t.files) }, memSource(file), null);
      const bad = refusing(t, { deleteFile: /^restore-journal\.json$/, deleteDir: /^restore-old$/ });
      await expect(restoreBackup({ db: t.db, files: bad, rng: testRng }, badRows(opened))).rejects.toThrow();
      const fresh = await photo(t, 'New');
      stillThere(t, fresh, ...old);

      const dying = backupFilesOf(t.files);
      dying.crashAtOp = n;
      await start(t, dying);
      if (dying.ops >= n) kills++;
      await start(t);
      cleanUpOnStart(t);
      stillThere(t, fresh, ...old);
      expect(onDisk(t)).toEqual([fresh, ...old].flatMap((p) => [p, p.replace('.jpg', '.thumb.jpg')]).sort());
      expect(leftovers(t)).toEqual([]);
      if (dying.ops < n) break;
    }
    expect(kills).toBeGreaterThan(1);
  });

  it('the recovery itself undoes a killed restore, then a refusing leftover must not make the next start undo it again', async () => {
    const src = phone();
    await photo(src, 'Backup');
    const file = await backupOf(src);
    // The deepest kill inside "Replace": journal written, folders being swapped, the rows not yet written.
    // (STARTER has one folder, photos/; an app with more folders also gets kills between two folders.)
    const killAt = async (n: number) => {
      const phoneT = phone(); // no photo of its own: whatever is in photos/ afterwards was moved in by the restore, or made since
      const io = backupFilesOf(phoneT.files);
      io.crashAtOp = n;
      const crashed = await restore(phoneT, file, io).then(() => false, () => true);
      return { phoneT, crashed, inReplace: leftovers(phoneT).includes(JOURNAL) && listNotes(phoneT.db).length === 0 };
    };
    let deepest = 0;
    for (let n = 1; n < 60; n++) {
      const k = await killAt(n);
      if (!k.crashed) break;
      if (k.inReplace) deepest = n;
    }
    expect(deepest).toBeGreaterThan(0);
    const t = (await killAt(deepest)).phoneT;
    expect(leftovers(t)).toContain(JOURNAL);

    await start(t, refusing(t, { deleteFile: /^restore-journal\.json$/ })); // puts the old photos back, can't delete the journal
    expect(leftovers(t)).toContain(JOURNAL);
    expect(onDisk(t).filter((p) => p.startsWith('photos/'))).toEqual([]);
    const fresh = await photo(t, 'New');
    await start(t);
    stillThere(t, fresh);
    expect(leftovers(t)).toEqual([]);
  });
});
