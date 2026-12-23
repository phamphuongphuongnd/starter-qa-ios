/** @jest-environment node */
/**
 * The app KILLED in the middle of a restore (coordinator 2026-12-09): at every file operation of open + "Replace" in
 * turn, nothing more runs (no clean-up), then the next start runs `recoverInterruptedRestore`. The phone must end in
 * exactly the old state or exactly the restored one — rows and files matching — with no restore folders / journal
 * left. Killed again during the recovery itself, the following start must still get there.
 */
import { dumpAll } from '@/db/repos/data';
import { saveNote } from '@/db/services/notes';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';
import { cleanUpOnStart } from '@/db/services/housekeeping';
import { DEVICE_LOCAL_SETTINGS } from '@/db/repos/settings';
import { loadTestSample } from '@/sample/testing';
import { SAMPLE_NOW } from '@/sample/sampleData';

import { hasRestoreLeftovers, recoverIfLeftovers, recoverInterruptedRestore } from '../recovery';
import { buildBackup, openBackup, restoreBackup } from '../service';
import { backupFilesOf, dumpPhoneRows, memOutputs, memSource, testRng } from '../testing/fakes';

const LOCAL: readonly string[] = DEVICE_LOCAL_SETTINGS;
const appRows = (db: TestDeps['db']) => {
  const d = dumpAll(db);
  return { ...d, settings: d.settings.filter((s) => !LOCAL.includes(s.key)) };
};
const appFiles = (deps: TestDeps) => new Map([...deps.files.files].filter(([p]) => /^photos\//.test(p)));
const leftovers = (deps: TestDeps) => [...deps.files.files.keys()].filter((p) => /^restore-/.test(p));
/** The document folder's entries (the fake keeps files only: a folder exists while it has a file). */
const topNames = (deps: TestDeps) => new Set([...deps.files.files.keys()].map((p) => p.split('/')[0]!));

async function setup() {
  const src = makeTestDeps({ now: SAMPLE_NOW });
  src.files.delayMs = 0;
  await loadTestSample(src);
  const out = memOutputs();
  const made = await buildBackup({ db: src.db, files: backupFilesOf(src.files), rng: testRng, now: () => src.clock.now() }, out.output, { password: null });
  return { file: out.store.get(made.uri)!, newRows: appRows(src.db), newFiles: appFiles(src) };
}

/** A phone with data of its own (two notes with a photo). */
async function target() {
  const t = makeTestDeps({ now: '2026-12-09T10:00:00' });
  t.files.delayMs = 0; // hundreds of runs: no timer per operation
  for (const title of ['Mine', 'Mine too']) {
    const r = await saveNote(t, null, { title, body: '', amount: '', date: '2026-12-09' }, { kind: 'new', uri: t.files.temp(`${title}.jpg`) });
    if (!r.ok) throw new Error('save');
  }
  return { t, oldRows: dumpPhoneRows(t.db), oldFiles: appFiles(t) };
}

async function restoreKilledAt(t: TestDeps, file: Uint8Array, op: number | undefined) {
  const io = backupFilesOf(t.files);
  io.crashAtOp = op;
  try {
    const opened = await openBackup({ db: t.db, files: io }, memSource(file), null);
    await restoreBackup({ db: t.db, files: io, rng: testRng }, opened);
    return { io, crashed: false };
  } catch {
    return { io, crashed: true };
  }
}

describe('restore killed at any step → the next start makes the phone consistent', () => {
  jest.setTimeout(120_000);
  it('every operation in turn; then also the recovery killed at each of its own steps', async () => {
    const { file, newRows, newFiles } = await setup();

    // Operations of a full open + restore (writes, moves, deletes).
    const probe = await target();
    const full = await restoreKilledAt(probe.t, file, undefined);
    expect(full.crashed).toBe(false);
    const total = full.io.ops;
    expect(total).toBeGreaterThan(10); // sample: 6 files staged, moved aside, moved in, cleaned

    const outcomes = new Set<string>();
    for (let n = 1; n <= total; n++) {
      const { t, oldRows, oldFiles } = await target();
      const run = await restoreKilledAt(t, file, n);
      // The last three operations are the clean-up after the rows were committed: it never throws (the restore is done),
      // so a kill there looks like a restore that finished — its leftovers are removed by the next start all the same.
      if (!run.crashed) expect(n).toBeGreaterThan(total - 3);

      // Killed again during the recovery, at each of its operations, until one recovery completes.
      for (let m = 1; m < 50; m++) {
        const io = backupFilesOf(t.files);
        io.crashAtOp = m;
        // The app start's path: one listing of the document folder decides whether the recovery runs.
        await recoverIfLeftovers({ db: t.db, files: io }, () => hasRestoreLeftovers(topNames(t)));
        if (io.ops < m) break; // this recovery finished without reaching its crash point
      }
      const outcome = await recoverInterruptedRestore({ db: t.db, files: backupFilesOf(t.files) });
      expect(outcome).toBe('nothing'); // already consistent
      expect(hasRestoreLeftovers(topNames(t))).toBe(false); // the next start skips the recovery

      expect(leftovers(t)).toEqual([]);
      const isOld = JSON.stringify(dumpPhoneRows(t.db)) === JSON.stringify(oldRows);
      if (isOld) {
        expect(appFiles(t)).toEqual(oldFiles);
        outcomes.add('old');
      } else {
        expect(appRows(t.db)).toEqual(newRows);
        expect(appFiles(t)).toEqual(newFiles);
        outcomes.add('new');
      }
      // The orphan clean-up after recovery deletes nothing that a row points at.
      const before = appFiles(t);
      cleanUpOnStart({ db: t.db, files: t.files });
      expect(appFiles(t)).toEqual(before);
    }
    // Both kinds of crash happen: before the rows were committed (old) and after (finished).
    expect([...outcomes].sort()).toEqual(['new', 'old']);
  });

  it('killed while only staging (opening the file): the staged files are removed, nothing else changed', async () => {
    const { file } = await setup();
    const { t, oldRows, oldFiles } = await target();
    const run = await restoreKilledAt(t, file, 4); // a few staged pieces written
    expect(run.crashed).toBe(true);
    expect(leftovers(t).length).toBeGreaterThan(0);
    expect(await recoverInterruptedRestore({ db: t.db, files: backupFilesOf(t.files) })).toBe('staging_removed');
    expect(leftovers(t)).toEqual([]);
    expect(dumpPhoneRows(t.db)).toEqual(oldRows);
    expect(appFiles(t)).toEqual(oldFiles);
  });

  it('the orphan clean-up never deletes restore files when the recovery could not run', async () => {
    const { file } = await setup();
    const { t } = await target();
    const probe = await restoreKilledAt(t, file, undefined);
    expect(probe.crashed).toBe(false);
    // Make a half-done "Replace" by hand: journal present, old folder aside.
    t.files.files.set('restore-journal.json', new TextEncoder().encode('{"v":1,"token":"x","roots":[]}'));
    t.files.files.set('restore-old/photos/n-mine.jpg', new Uint8Array([1]));
    t.files.files.set('photos/n-stray.jpg', new Uint8Array([1]));
    expect(cleanUpOnStart({ db: t.db, files: t.files }).orphans).toBe(0);
    expect(t.files.exists('photos/n-stray.jpg')).toBe(true);
  });
});

describe('app start: the recovery only runs when the document folder has a restore leftover (cold start 2026-12-10)', () => {
  it('hasRestoreLeftovers looks at the folder names only', () => {
    expect(hasRestoreLeftovers([])).toBe(false);
    expect(hasRestoreLeftovers(['SQLite', 'photos', 'incoming'])).toBe(false);
    for (const n of ['restore-journal.json', 'restore-old', 'restore-staging']) expect(hasRestoreLeftovers(['photos', n])).toBe(true);
    expect(hasRestoreLeftovers(['restore-old-not', 'restore'])).toBe(false);
  });

  it('nothing left: not a single file operation; a check that throws counts as "maybe" and recovers', async () => {
    const { file } = await setup();
    const { t, oldRows } = await target();
    const used: string[] = [];
    const io = backupFilesOf(t.files);
    const watched = new Proxy(io, { get: (o, k) => (typeof o[k as keyof typeof o] === 'function' && used.push(String(k)), o[k as keyof typeof o]) });
    expect(await recoverIfLeftovers({ db: t.db, files: watched }, () => false)).toBe('nothing');
    expect(used).toEqual([]); // not even a list / exists

    const run = await restoreKilledAt(t, file, 4); // staged pieces left
    expect(run.crashed).toBe(true);
    const outcome = await recoverIfLeftovers({ db: t.db, files: backupFilesOf(t.files) }, () => {
      throw new Error('listing failed');
    });
    expect(outcome).toBe('staging_removed');
    expect(leftovers(t)).toEqual([]);
    expect(dumpPhoneRows(t.db)).toEqual(oldRows);
  });
});
