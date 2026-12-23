/** @jest-environment node */
/**
 * Regression (2026-12-09, found by lanes 2D and 3D): expo-file-system 58's File.write / move / copy and Directory.move are
 * Promises. Called without await they return before the bytes are on disk (2D: 7 of 3,600 frames "do not exist").
 * The fakes here complete writes / moves only after a real timer, and can reject at any call (the app killed
 * half-way): every service must resolve only once its files are in place, and a failure must leave the old data.
 */
import { getNote, listNotes } from '@/db/repos/notes';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { saveNote } from '@/db/services/notes';
import { thumbPathFor } from '@/db/services/paths';
import { makeTestDeps, sleep, type TestDeps } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';
import { SAMPLE_NOW } from '@/sample/sampleData';

import { makeBackupActions, type PickedFolder } from '../actions';
import { buildBackup, openBackup, restoreBackup } from '../service';
import { backupFilesOf, dumpPhoneRows, memOutputs, memSource, noWeekly, testRng } from '../testing/fakes';

const draft = { title: 'A', body: '', amount: '', date: '2026-12-08' };

describe('services: resolve only after the file is in place; a failed move writes no row', () => {
  it('saveNote (photo + thumb) with slow moves', async () => {
    const deps = makeTestDeps({ now: '2026-12-08T10:00:00' });
    deps.files.delayMs = 25;
    const pending = saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.jpg') });
    expect(listNotes(deps.db)).toHaveLength(0); // no row while the files are still moving
    const r = await pending;
    if (!r.ok) throw new Error('save');
    const path = getNote(deps.db, r.id)!.photoPath!;
    expect([deps.files.exists(path), deps.files.exists(thumbPathFor(path))]).toEqual([true, true]);
  });

  it('saveNote: the move of the photo is killed → rejects, no row, no file', async () => {
    const deps = makeTestDeps({ now: '2026-12-08T10:00:00' });
    deps.files.failImports = 1;
    await expect(saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.jpg') })).rejects.toThrow('killed');
    expect(listNotes(deps.db)).toHaveLength(0);
    expect(deps.files.files.size).toBe(0);
  });

  it('saveNote: replacing a photo whose move is killed keeps the old photo and the old row', async () => {
    const deps = makeTestDeps({ now: '2026-12-08T10:00:00' });
    const r = await saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.jpg') });
    if (!r.ok) throw new Error('save');
    const before = { row: getNote(deps.db, r.id), files: new Map(deps.files.files) };
    deps.files.failImports = 1;
    await expect(saveNote(deps, r.id, { ...draft, title: 'B' }, { kind: 'new', uri: deps.files.temp('b.jpg') })).rejects.toThrow('killed');
    expect(getNote(deps.db, r.id)).toEqual(before.row);
    expect(deps.files.files).toEqual(before.files);
  });
});

async function phone(): Promise<TestDeps> {
  const deps = makeTestDeps({ now: SAMPLE_NOW });
  await loadTestSample(deps);
  updateSettings(deps.db, { lastBackupAt: '2026-12-01T09:00:00.000Z' });
  return deps;
}

const backupDeps = (deps: TestDeps, files = backupFilesOf(deps.files)) => ({ db: deps.db, files, rng: testRng, now: () => deps.clock.now(), kdfIterations: 1000 });

async function made(deps: TestDeps) {
  const out = memOutputs();
  const m = await buildBackup(backupDeps(deps), out.output, { password: null });
  return out.store.get(m.uri)!;
}

describe('backup: the file is written before it counts', () => {
  it('to a folder: "Last backup" only after the slow copy finished; a failed copy records nothing', async () => {
    const deps = await phone();
    const written: string[] = [];
    const slowFolder: PickedFolder = {
      async write(name, from) {
        while ((await from.read(1 << 20)).length) await sleep(10);
        from.close();
        written.push(name);
        return name;
      },
    };
    const out = memOutputs();
    const env = { ...backupDeps(deps), ...noWeekly, openInput: out.openInput, output: out.output, pickFile: async () => null, share: async () => true };
    const r = await makeBackupActions({ ...env, pickFolder: async () => slowFolder }).backUpToFolder({ password: null });
    expect(written).toEqual(['Starter-backup-2026-12-15-1000.starterbackup']);
    if (r.where !== 'folder') throw new Error(r.where);
    expect(getSettings(deps.db).lastBackupAt).toBe(r.made.createdAt);

    updateSettings(deps.db, { lastBackupAt: '2026-12-01T09:00:00.000Z' });
    const broken = makeBackupActions({ ...env, pickFolder: async () => ({ write: async () => (await sleep(5), Promise.reject(new Error('provider gone'))) }) });
    await expect(broken.backUpToFolder({ password: null })).rejects.toThrow('provider gone');
    expect(getSettings(deps.db).lastBackupAt).toBe('2026-12-01T09:00:00.000Z');
  });

  it('share: the share sheet opens only after the backup file is completely written', async () => {
    const deps = await phone();
    const out = memOutputs();
    let sizeWhenShared = -1;
    const actions = makeBackupActions({
      ...backupDeps(deps),
      ...noWeekly,
      pickFolder: async () => null,
      pickFile: async () => null,
      openInput: out.openInput,
      output: out.output,
      share: async (uri) => ((sizeWhenShared = out.store.get(uri)!.length), true),
    });
    const r = await actions.backUpAndShare({ password: null });
    if (r.where !== 'shared') throw new Error(r.where);
    expect(sizeWhenShared).toBe(r.made.size);
  });
});

describe('3D (emulator 2026-12-09): a folder move not awaited, then restore-staging deleted → files lost', () => {
  it('restore never deletes a folder while a move is still running; every file is in place when it resolves', async () => {
    const file = await made(await phone());
    const t = makeTestDeps({ now: '2026-12-09T10:00:00' });
    t.files.delayMs = 30; // moves land 30 ms after being started
    const io = backupFilesOf(t.files);
    const opened = await openBackup({ db: t.db, files: io }, memSource(file), null);
    await restoreBackup(backupDeps(t, io), opened);
    expect(io.deletesDuringMove).toEqual([]);
    expect(listNotes(t.db)).toHaveLength(5);
    for (const r of listNotes(t.db).filter((n) => n.photoPath)) {
      expect(t.files.exists(r.photoPath!)).toBe(true);
      expect(t.files.exists(thumbPathFor(r.photoPath!))).toBe(true);
    }
    expect([...t.files.files.keys()].some((k) => k.startsWith('restore-'))).toBe(false);
  });
});

describe('restore killed at ANY write or move → the phone keeps its rows and files', () => {
  it('every call number in turn (staging writes while opening, folder moves while replacing)', async () => {
    const file = await made(await phone());

    // A phone with different data of its own.
    const mkTarget = async () => {
      const deps = makeTestDeps({ now: '2026-12-09T10:00:00' });
      deps.files.delayMs = 0; // dozens of runs: no timer per operation
      for (const title of ['Mine', 'Mine too']) {
        const r = await saveNote(deps, null, { ...draft, title }, { kind: 'new', uri: deps.files.temp(`${title}.jpg`) });
        if (!r.ok) throw new Error('save');
      }
      return deps;
    };

    // How many writes / moves a full open + restore makes.
    const probe = await mkTarget();
    const probeFiles = backupFilesOf(probe.files);
    await restoreBackup(backupDeps(probe, probeFiles), await openBackup({ db: probe.db, files: probeFiles }, memSource(file), null));
    const total = probeFiles.calls;
    expect(total).toBeGreaterThan(8); // every staged piece + the folder moves
    expect(listNotes(probe.db)).toHaveLength(5);

    for (let n = 1; n <= total; n++) {
      const t = await mkTarget();
      const rows = dumpPhoneRows(t.db);
      const files = new Map(t.files.files);
      const io = backupFilesOf(t.files);
      io.failAtCall = n;
      await expect(
        (async () => {
          const opened = await openBackup({ db: t.db, files: io }, memSource(file), null);
          await restoreBackup(backupDeps(t, io), opened);
        })(),
      ).rejects.toThrow('killed');
      expect(dumpPhoneRows(t.db)).toEqual(rows);
      expect(t.files.files).toEqual(files);
    }
  }, 60_000);
});
