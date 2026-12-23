/** @jest-environment node */
/**
 * S-24 "Delete everything" with the app KILLED at every file operation in turn (before it, and right after it), then the
 * next start(s): no file and no row of the user may stay, and nothing made afterwards may go. Also together with an
 * interrupted restore: the user's last action wins.
 */
import { dumpAll } from '@/db/repos/data';
import { getNote, listNotes } from '@/db/repos/notes';
import { getSetting, getSettings, updateSettings } from '@/db/repos/settings';
import { finishDeleteAll } from '@/db/services/deleteAll';
import { cleanUpOnStart, deleteAllData } from '@/db/services/housekeeping';
import type { FileStore } from '@/db/services/ports';
import { saveNote } from '@/db/services/notes';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';

import { buildBackup, openBackup, restoreBackup } from '../service';
import { recoverOnStart } from '../startRecovery';
import { backupFilesOf, memOutputs, memSource, testRng } from '../testing/fakes';

const MARK = 'delete-all.pending';
const JOURNAL = 'restore-journal.json';
const put = (t: TestDeps, ...paths: string[]) => paths.forEach((p) => t.files.files.set(p, new Uint8Array([7])));
const onDisk = (t: TestDeps) => [...t.files.files.keys()].sort();
const rowsLeft = (t: TestDeps) => Object.values(dumpAll(t.db)).flat().length;

async function savePhoto(t: TestDeps, title: string): Promise<string> {
  const r = await saveNote(t, null, { title, body: '', amount: '', date: '2026-12-09' }, { kind: 'new', uri: t.files.temp(`${title}.jpg`) });
  if (!r.ok) throw new Error('save');
  return getNote(t.db, r.id)!.photoPath!;
}

async function phone() {
  const t = makeTestDeps({ now: '2026-12-09T10:00:00' });
  t.files.delayMs = 0;
  let n = 0;
  t.token = () => `k${Math.random().toString(36).slice(2, 8)}${++n}`; // unique across "starts", like the phone's
  updateSettings(t.db, { onboarded: true });
  await savePhoto(t, 'Mine');
  const plain = await saveNote(t, null, { title: 'Plain', body: '', amount: '', date: '2026-12-08' });
  if (!plain.ok) throw new Error('save');
  put(t, 'incoming/x.part', 'other/keep.txt');
  return t;
}

/** The app dies at operation `at` ('before': it does not happen; 'after': it was the last thing to happen). */
function dying(t: TestDeps, at: number, when: 'before' | 'after') {
  const s = { ops: 0, dead: false, names: [] as string[] };
  const op = (name: string, run: () => void) => {
    if (s.dead) throw new Error('dead');
    s.ops++;
    s.names.push(name);
    if (s.ops === at) {
      s.dead = true;
      if (when === 'after') run();
      throw new Error('dead');
    }
    run();
  };
  const alive = <T>(v: () => T): T => {
    if (s.dead) throw new Error('dead');
    return v();
  };
  const f = t.files;
  const files: FileStore = {
    ...f,
    exists: (p) => alive(() => f.exists(p)),
    list: (d) => alive(() => f.list(d)),
    dirSize: (d) => alive(() => f.dirSize(d)),
    readText: (p) => alive(() => f.readText(p)),
    writeText: (p, x) => op(`write ${p}`, () => f.writeText(p, x)),
    deleteFile: (p) => op(`delete ${p}`, () => f.deleteFile(p)),
    // A folder goes file by file: killed in the middle, half of it is gone.
    deleteDir: (d) => alive(() => f.list(d)).forEach((p) => op(`delete ${p}`, () => f.deleteFile(p))),
  };
  return { s, files };
}

const start = (t: TestDeps, files: FileStore = t.files) =>
  recoverOnStart({ db: t.db, files, backupFiles: backupFilesOf(t.files) }, () => new Set(onDisk(t).map((p) => p.split('/')[0]!)), true);
const housekeeping = async (t: TestDeps) => {
  await recoverOnStart({ db: t.db, files: t.files, backupFiles: backupFilesOf(t.files) }, () => new Set(onDisk(t).map((p) => p.split('/')[0]!)), false);
  cleanUpOnStart(t);
};
const expectClean = (t: TestDeps) => {
  expect(rowsLeft(t)).toBe(0);
  expect(onDisk(t)).toEqual(['other/keep.txt']);
};

describe('Delete everything killed at any step', () => {
  it('every operation, before and after it: the next start leaves nothing, and what is made next stays', async () => {
    const probe = await phone();
    const whole = dying(probe, 0, 'before');
    deleteAllData({ ...probe, files: whole.files });
    expectClean(probe);
    expect(whole.s.names[0]).toBe(`write ${MARK}`);
    expect(whole.s.names.at(-1)).toBe(`delete ${MARK}`); // the mark goes last
    expect(whole.s.ops).toBeGreaterThan(4); // mark, temporary file, photo + thumb, mark

    const seen = { rowsThere: 0, rowsGone: 0 };
    for (const when of ['before', 'after'] as const) {
      for (let n = 1; n <= whole.s.ops; n++) {
        const t = await phone();
        const before = { rows: rowsLeft(t), disk: onDisk(t) };
        const d = dying(t, n, when);
        try {
          deleteAllData({ ...t, files: d.files });
        } catch {
          // killed before the rows went
        }
        if (n === 1 && when === 'before') {
          // Killed before the mark: nothing was deleted, everything still shows.
          expect({ rows: rowsLeft(t), disk: onDisk(t) }).toEqual(before);
          await start(t);
          expect(rowsLeft(t)).toBe(before.rows);
          continue;
        }
        seen[listNotes(t.db).length ? 'rowsThere' : 'rowsGone']++;

        await start(t);
        expectClean(t);
        expect(getSettings(t.db).onboarded).toBe(false);

        const fresh = await savePhoto(t, 'New');
        await housekeeping(t);
        await start(t); // the second start in a row
        await housekeeping(t);
        expect(listNotes(t.db).map((r) => r.title)).toEqual(['New']);
        expect(t.files.exists(fresh)).toBe(true);
      }
    }
    expect(seen.rowsThere).toBeGreaterThan(0);
    expect(seen.rowsGone).toBeGreaterThan(0);
  });

  it('the clean-up at the next start killed too, at each of its own steps', async () => {
    for (const first of [1, 4, 6]) {
      for (let n = 1; n < 40; n++) {
        const t = await phone();
        try {
          deleteAllData({ ...t, files: dying(t, first, 'after').files });
        } catch {
          // killed
        }
        const d = dying(t, n, 'after');
        await start(t, d.files).catch(() => {});
        await start(t);
        expectClean(t);
        if (!d.s.dead) break;
      }
    }
  });

  it('a mark cut off while being written: nothing was deleted, so nothing is; the mark goes', async () => {
    const t = await phone();
    const rows = rowsLeft(t);
    t.files.writeText(MARK, '{"v":1,"tok');
    await start(t);
    expect([rowsLeft(t), t.files.exists(MARK)]).toEqual([rows, false]);
  });

  it('files without any row and WITHOUT a mark are still kept', async () => {
    const t = makeTestDeps();
    put(t, 'photos/n-1.jpg', 'photos/n-2.jpg');
    await start(t);
    await housekeeping(t);
    expect(onDisk(t)).toEqual(['photos/n-1.jpg', 'photos/n-2.jpg']);
  });
});

describe('a step that fails while the app lives', () => {
  /** These paths refuse to be deleted until `ok()`. */
  function stuck(t: TestDeps, match: (p: string) => boolean) {
    let on = true;
    const { deleteFile } = t.files;
    t.files.deleteFile = (p) => void ((on && match(p)) || deleteFile(p));
    t.files.deleteDir = (d) => t.files.list(d).forEach((p) => t.files.deleteFile(p));
    return () => (on = false);
  }

  it('a file that refuses: the mark stays, a photo saved meanwhile survives, a later start finishes', async () => {
    const t = await phone();
    const old = listNotes(t.db)[0]!.photoPath!;
    const ok = stuck(t, (p) => p === old);
    deleteAllData(t);
    expect(listNotes(t.db)).toEqual([]);
    expect(onDisk(t)).toEqual([MARK, 'other/keep.txt', old].sort());
    expect(getSetting(t.db, 'deletePending')?.files).toEqual([old]);

    updateSettings(t.db, { onboarded: true });
    const fresh = await savePhoto(t, 'New');
    await start(t); // still refuses
    expect(t.files.exists(MARK) && t.files.exists(fresh)).toBe(true);
    expect(getSettings(t.db).onboarded).toBe(true);

    ok();
    await start(t);
    expect(onDisk(t)).toEqual(['other/keep.txt', fresh, fresh.replace('.jpg', '.thumb.jpg')].sort());
    expect(listNotes(t.db)).toHaveLength(1);
    expect(getSetting(t.db, 'deletePending')).toBeNull();
  });

  it('a mark that refuses to go never deletes later data, even after a second Delete everything', async () => {
    const t = await phone();
    stuck(t, (p) => p === MARK);
    deleteAllData(t);
    const { writeText } = t.files;
    t.files.writeText = (p, x) => {
      if (p === MARK) throw new Error('refused');
      writeText(p, x);
    };
    await savePhoto(t, 'Second');
    deleteAllData(t);
    expect(listNotes(t.db)).toEqual([]);
    const fresh = await savePhoto(t, 'Third');
    await start(t);
    await start(t);
    expect(listNotes(t.db).map((r) => r.title)).toEqual(['Third']);
    expect(t.files.exists(fresh)).toBe(true);
  });

  it('phone full, the mark can’t be written: deletes all the same, and a kill after the rows went is still completed', async () => {
    const full = (t: TestDeps) => {
      t.files.writeText = (p) => {
        t.files.files.set(p, new Uint8Array(0)); // created, then no room
        throw new Error('ENOSPC');
      };
    };
    const a = await phone();
    full(a);
    deleteAllData(a);
    expectClean(a);

    // Killed right before the first photo goes (the rows are already gone).
    const probe = await phone();
    full(probe);
    const p = dying(probe, 0, 'before');
    deleteAllData({ ...probe, files: p.files });
    const firstPhoto = p.s.names.findIndex((x) => /delete photos\//.test(x)) + 1;
    expect(firstPhoto).toBeGreaterThan(0);
    const b = await phone();
    full(b);
    const d = dying(b, firstPhoto, 'before');
    deleteAllData({ ...b, files: d.files });
    expect([d.s.dead, listNotes(b.db).length, b.files.exists(MARK)]).toEqual([true, 0, false]);
    expect(onDisk(b).length).toBeGreaterThan(1);
    await start(b);
    expectClean(b);
  });

  it('rows that can’t be deleted: it throws, the photos stay, and no later start deletes anything', async () => {
    const t = await phone();
    const rows = rowsLeft(t);
    const db = new Proxy(t.db, { get: (o, k) => (k === 'transaction' ? () => { throw new Error('disk I/O error'); } : Reflect.get(o, k)) }) as TestDeps['db'];
    expect(() => deleteAllData({ ...t, db })).toThrow('disk I/O');
    expect(t.files.exists(MARK)).toBe(false);
    await start(t);
    expect(rowsLeft(t)).toBe(rows);
    for (const r of listNotes(t.db).filter((n) => n.photoPath)) expect(t.files.exists(r.photoPath!)).toBe(true);
  });

  it('a mark found once the user is in the app (housekeeping) deletes no row and is dropped', async () => {
    const t = await phone();
    t.files.writeText(MARK, '{"v":1,"token":"x"}');
    const rows = rowsLeft(t);
    expect(finishDeleteAll(t, false)).toBe('nothing');
    expect([rowsLeft(t), t.files.exists(MARK)]).toEqual([rows, false]);
  });
});

describe('with backup and restore', () => {
  const backupOf = async (t: TestDeps) => {
    const out = memOutputs(0);
    const made = await buildBackup({ db: t.db, files: backupFilesOf(t.files), rng: testRng, now: () => t.clock.now() }, out.output, { password: null });
    return out.store.get(made.uri)!;
  };
  /** Delete everything, stopped right after the rows went: every old file still there, mark and setting too. */
  const deletedRowsOnly = async (t: TestDeps) => {
    const probe = await phone();
    const d = dying(probe, 0, 'before');
    deleteAllData({ ...probe, files: d.files });
    const firstAfterRows = d.s.names.findIndex((x) => /delete photos\//.test(x)) + 1;
    deleteAllData({ ...t, files: dying(t, firstAfterRows, 'before').files });
    expect([listNotes(t.db).length, t.files.exists(MARK)]).toEqual([0, true]);
  };

  it('a backup never carries the mark, the setting or a deleted file', async () => {
    const t = await phone();
    await deletedRowsOnly(t);
    expect(getSetting(t.db, 'deletePending')?.files.length).toBeGreaterThan(0);
    const fresh = await savePhoto(t, 'New');
    const file = await backupOf(t);

    const other = makeTestDeps();
    other.files.delayMs = 0;
    const io = backupFilesOf(other.files);
    await restoreBackup({ db: other.db, files: io, rng: testRng }, await openBackup({ db: other.db, files: io }, memSource(file), null));
    expect(onDisk(other)).toEqual([fresh, fresh.replace('.jpg', '.thumb.jpg')].sort());
    expect(getSetting(other.db, 'deletePending')).toBeNull();
    await start(other);
    expect(listNotes(other.db)).toHaveLength(1);
  });

  it('Delete everything (files left), then a restore of the SAME photos, killed at every step: last action wins', async () => {
    const src = await phone();
    const file = await backupOf(src);
    const want = onDisk(src).filter((p) => /^photos\//.test(p));
    const outcomes = new Set<string>();
    for (let n = 1; n < 80; n++) {
      // The same phone: same rows and the very same file paths as in the backup.
      const t = makeTestDeps();
      t.files.delayMs = 0;
      const seed = backupFilesOf(t.files);
      await restoreBackup({ db: t.db, files: seed, rng: testRng }, await openBackup({ db: t.db, files: seed }, memSource(file), null));
      put(t, 'incoming/x.part', 'other/keep.txt');
      await deletedRowsOnly(t);
      const fresh = await savePhoto(t, 'Since'); // made after the delete, before the restore

      const io = backupFilesOf(t.files);
      io.crashAtOp = n;
      let killed = false;
      try {
        await restoreBackup({ db: t.db, files: io, rng: testRng }, await openBackup({ db: t.db, files: io }, memSource(file), null));
      } catch {
        killed = true;
      }
      await start(t);
      await start(t);
      if (listNotes(t.db)[0]!.title === 'Mine') {
        outcomes.add('restored');
        expect(onDisk(t)).toEqual(['other/keep.txt', ...want].sort());
        expect(listNotes(t.db)).toHaveLength(2);
      } else {
        outcomes.add('not restored');
        expect(listNotes(t.db).map((r) => r.title)).toEqual(['Since']);
        expect(onDisk(t)).toEqual(['other/keep.txt', fresh, fresh.replace('.jpg', '.thumb.jpg')].sort());
      }
      expect(getSetting(t.db, 'deletePending')).toBeNull();
      if (!killed) {
        expect(listNotes(t.db).map((r) => r.title)).toEqual(['Mine', 'Plain']);
        break;
      }
    }
    expect([...outcomes].sort()).toEqual(['not restored', 'restored']);
  });

  it('a restore left half-done, then Delete everything, killed at every step: nothing comes back', async () => {
    const half = async () => {
      const t = await phone();
      const photo = listNotes(t.db)[0]!.photoPath!;
      // Moved aside by the restore, not put back (its recovery could not run).
      for (const p of onDisk(t).filter((x) => x.startsWith('photos/'))) {
        t.files.files.set(`restore-old/${p}`, t.files.files.get(p)!);
        t.files.files.delete(p);
      }
      put(t, photo, 'restore-staging/photos/n-new.jpg');
      t.files.writeText(JOURNAL, '{"v":1,"token":"old-restore","roots":[{"root":"photos","hadOld":true,"hasNew":true}]}');
      return t;
    };
    const probe = await half();
    const whole = dying(probe, 0, 'before');
    deleteAllData({ ...probe, files: whole.files });
    expectClean(probe);
    for (const when of ['before', 'after'] as const) {
      for (let n = when === 'before' ? 2 : 1; n <= whole.s.ops; n++) {
        const t = await half();
        try {
          deleteAllData({ ...t, files: dying(t, n, when).files });
        } catch {
          // killed
        }
        await start(t);
        expectClean(t);
      }
    }
  });

  it('that old restore’s folder refusing to go is never put back by the restore recovery', async () => {
    const t = await phone();
    t.files.writeText(JOURNAL, '{"v":1,"token":"old-restore","roots":[{"root":"photos","hadOld":true,"hasNew":true}]}');
    put(t, 'restore-old/photos/n-old.jpg');
    const { deleteFile } = t.files;
    t.files.deleteFile = (p) => void (p.startsWith('restore-old/') || deleteFile(p));
    t.files.deleteDir = (d) => t.files.list(d).forEach((p) => t.files.deleteFile(p));
    deleteAllData(t);
    await start(t);
    await housekeeping(t);
    expect(onDisk(t)).toEqual([MARK, JOURNAL, 'other/keep.txt', 'restore-old/photos/n-old.jpg'].sort());
    t.files.deleteFile = deleteFile;
    await start(t);
    expectClean(t);
  });
});
