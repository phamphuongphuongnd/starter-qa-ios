/** @jest-environment node */
/**
 * White-box: both sides of every branch in src/db/services/*.ts. deleteAll.ts is driven through its two entry points
 * with a file store that can refuse (a file that won't delete, a write that is lost or throws, a text that can't be
 * read) — the states a kill or a full phone leaves behind.
 */
import { countNotes, insertNote, listNotes } from '@/db/repos/notes';
import * as settingsRepo from '@/db/repos/settings';
import { getSetting, updateSettings, type DeletePending } from '@/db/repos/settings';
import type { AppDb } from '@/db/types';

import { changeSettings, completeOnboarding, markTipSeen, showTipsAgain, tipSeen } from '../appSettings';
import { deleteAllData, finishDeleteAll } from '../deleteAll';
import { cleanUpOnStart, formatBytes } from '../housekeeping';
import { holdFromCleanup, isInFlight, whileInFlight } from '../inFlight';
import { deleteNote } from '../notes';
import { DELETE_ALL_MARK, RESTORE_JOURNAL, photoPath } from '../paths';
import { makeTestDeps, type TestDeps } from '../testing/fakes';

const B = new Uint8Array([1]);
const AT = '2026-12-15T10:00:00.000Z';
const note = (deps: TestDeps, photo: string | null = null) =>
  insertNote(deps.db, { title: 'N', body: '', amountCents: null, date: '2026-12-15', photoPath: photo, createdAt: AT, updatedAt: AT });
const markOf = (token: string) => JSON.stringify({ v: 1, token });

/**
 * Test deps whose files can refuse. `stuck`: paths that never delete (deleteFile / deleteDir leave them).
 * `write`: 'lost' = writeText returns but nothing lands, 'throw' = it throws (phone full). `unreadable`: readText → null.
 */
function deps(opts: { stuck?: string[]; write?: 'lost' | 'throw'; unreadable?: string[] } = {}) {
  const d = makeTestDeps();
  const f = d.files;
  const stuck = new Set(opts.stuck ?? []);
  const unreadable = new Set(opts.unreadable ?? []);
  const write = f.writeText;
  const read = f.readText;
  const dirCalls: string[] = [];
  f.deleteFile = (p) => void (stuck.has(p) || f.files.delete(p));
  f.deleteDir = (dir) => {
    dirCalls.push(dir);
    for (const p of [...f.files.keys()]) if (p.startsWith(`${dir}/`) && !stuck.has(p)) f.files.delete(p);
  };
  f.writeText = (p, t) => {
    if (opts.write === 'throw') throw new Error('ENOSPC');
    if (opts.write === 'lost') return;
    write(p, t);
  };
  f.readText = (p) => (unreadable.has(p) ? null : read(p));
  const put = (p: string, text?: string) => void f.files.set(p, text === undefined ? B : new TextEncoder().encode(text));
  return { d, f, put, dirCalls, has: (p: string) => f.files.has(p) };
}

const pending = (d: TestDeps, p: Partial<DeletePending> = {}) =>
  updateSettings(d.db, { deletePending: { token: 'tok', files: [], journal: null, ...p } });

afterEach(() => jest.restoreAllMocks());

// ------------------------------------------------------------------------------------------------ deleteAllData

describe('deleteAllData (S-24)', () => {
  it('happy path: rows, files and the mark all gone; no restore journal → restore-staging emptied first (L91 true)', () => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put('incoming/x.part');
    t.put('restore-staging/s.jpg');
    deleteAllData(t.d);
    expect(countNotes(t.d.db)).toBe(0);
    expect([...t.f.files.keys()]).toEqual([]);
    expect(getSetting(t.d.db, 'deletePending')).toBeNull();
    expect(t.dirCalls.slice(0, 2)).toEqual(['incoming', 'restore-staging']);
  });

  it('L91 false: a restore journal at delete time → restore-staging is NOT emptied before the rows go; the older restore is then cleared', () => {
    const t = deps();
    note(t.d);
    t.put(RESTORE_JOURNAL, '{"j":1}');
    t.put('restore-staging/s.jpg');
    deleteAllData(t.d);
    expect(t.dirCalls.slice(0, 2)).toEqual(['incoming', 'photos']);
    expect([...t.f.files.keys()]).toEqual([]);
    expect(getSetting(t.d.db, 'deletePending')).toBeNull();
  });

  it('writeMark L46 false + L53 `?? token`: the mark write is silently lost → the delete still runs under the new token', () => {
    const t = deps({ write: 'lost' });
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    deleteAllData(t.d);
    expect([countNotes(t.d.db), t.has('photos/a.jpg'), t.has(DELETE_ALL_MARK)]).toEqual([0, false, false]);
  });

  it('L53 left side: an older mark that can be neither replaced nor removed → its token is taken over (and kept until it goes)', () => {
    const t = deps({ write: 'throw', stuck: [DELETE_ALL_MARK] });
    t.put(DELETE_ALL_MARK, markOf('old'));
    note(t.d);
    deleteAllData(t.d);
    expect(countNotes(t.d.db)).toBe(0);
    // L131 true: the mark refuses to go → 'files_left', the setting (same token as the mark) stays for the next start.
    expect(getSetting(t.d.db, 'deletePending')).toMatchObject({ token: 'old' });
    // Next start: mark token = setting token (L152 false) → only the files part again, still blocked by the mark.
    expect(finishDeleteAll(t.d, true)).toBe('files_left');
  });

  it('wipe catch: the rows can\'t be deleted → throws, the mark is dropped, photos and rows stay', () => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    (t.d.db as { transaction: unknown }).transaction = () => {
      throw new Error('SQLITE_FULL');
    };
    expect(() => deleteAllData(t.d)).toThrow('SQLITE_FULL');
    expect([countNotes(t.d.db), t.has('photos/a.jpg'), t.has(DELETE_ALL_MARK)]).toEqual([1, true, false]);
  });

  it('a whole folder that refuses → each file is tried on its own → done', () => {
    const t = deps();
    const del = t.f.deleteDir;
    t.f.deleteDir = (dir) => {
      if (dir === 'photos') throw new Error('EBUSY');
      del(dir);
    };
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    deleteAllData(t.d);
    expect([t.has('photos/a.jpg'), getSetting(t.d.db, 'deletePending')]).toEqual([false, null]);
  });
});

// ------------------------------------------------------------------------------------------------ finishDeleteAll

describe('finishDeleteAll — the mark (readMark L59 / L60, L150, L161)', () => {
  it('L150 false + L160 false + L161 false: no mark, no pending delete → nothing, nothing touched', () => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    expect(finishDeleteAll(t.d, true)).toBe('nothing');
    expect([countNotes(t.d.db), t.has('photos/a.jpg')]).toEqual([1, true]);
  });

  it.each([
    ['cut off while written (empty: JSON.parse throws)', ''],
    ['JSON null', 'null'],
    ['another version', JSON.stringify({ v: 2, token: 'x' })],
    ['token not a string', JSON.stringify({ v: 1, token: 5 })],
    ['empty token', JSON.stringify({ v: 1, token: '' })],
  ])('L60 false sides — %s → not a delete: rows and photos kept, the unreadable mark removed (L161 true)', (_why, text) => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put(DELETE_ALL_MARK, text);
    expect(finishDeleteAll(t.d, true)).toBe('nothing');
    expect([countNotes(t.d.db), t.has('photos/a.jpg'), t.has(DELETE_ALL_MARK)]).toEqual([1, true, false]);
  });

  it('L59 `?? "null"`: a mark that exists but can\'t be read → not a delete', () => {
    const t = deps({ unreadable: [DELETE_ALL_MARK] });
    note(t.d);
    t.put(DELETE_ALL_MARK, markOf('t'));
    expect(finishDeleteAll(t.d, true)).toBe('nothing');
    expect(countNotes(t.d.db)).toBe(1);
  });

  it('L152 true, L153 true, L156 "done": a valid mark and the rows still there at app start → everything is deleted now', () => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, true)).toBe('done');
    expect([countNotes(t.d.db), [...t.f.files.keys()], getSetting(t.d.db, 'deletePending')]).toEqual([0, [], null]);
  });

  it('L156 "files_left": same, but a photo refuses to go → the setting keeps it for the next start', () => {
    const t = deps({ stuck: ['photos/a.jpg'] });
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put('photos/b.jpg');
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, true)).toBe('files_left');
    expect(countNotes(t.d.db)).toBe(0);
    expect(getSetting(t.d.db, 'deletePending')).toMatchObject({ token: 'k', files: ['photos/a.jpg'] });
  });

  it('L153 false + dropMark L95 true: a mark found later (user already in the app) is dropped, rows kept', () => {
    const t = deps();
    note(t.d);
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, false)).toBe('nothing');
    expect([countNotes(t.d.db), t.has(DELETE_ALL_MARK)]).toEqual([1, false]);
  });

  it('dropMark L95 false: a mark that can\'t be removed is made unreadable (and the next start ignores it)', () => {
    const t = deps({ stuck: [DELETE_ALL_MARK] });
    note(t.d);
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, false)).toBe('nothing');
    expect(t.f.readText(DELETE_ALL_MARK)).toBe('');
    expect(finishDeleteAll(t.d, true)).toBe('nothing');
    expect(countNotes(t.d.db)).toBe(1);
  });

  it('dropMark catch: neither removed nor rewritten → nothing thrown, rows kept', () => {
    const t = deps({ stuck: [DELETE_ALL_MARK], write: 'throw' });
    note(t.d);
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, false)).toBe('nothing');
    expect([countNotes(t.d.db), t.f.readText(DELETE_ALL_MARK)]).toEqual([1, markOf('k')]);
  });

  it('catch: the database can\'t be read → "nothing" (never throws)', () => {
    const t = deps();
    t.d.db = { session: { client: { prepare: () => { throw new Error('closed'); } } } } as unknown as AppDb;
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, true)).toBe('nothing');
  });
});

describe('finishDeleteAll — the files of a delete whose rows are gone (finishFiles)', () => {
  it('L112 true: a restore journal other than the one at delete → restore_newer, nothing deleted', () => {
    const t = deps();
    pending(t.d, { files: ['photos/a.jpg'], journal: '{"old":1}' });
    t.put('photos/a.jpg');
    t.put(RESTORE_JOURNAL, '{"new":1}');
    expect(finishDeleteAll(t.d, false)).toBe('restore_newer');
    expect(t.has('photos/a.jpg')).toBe(true);
  });

  it('journalText L111 `?? ""`: a journal that exists but can\'t be read counts as a newer one', () => {
    const t = deps({ unreadable: [RESTORE_JOURNAL] });
    pending(t.d, { files: ['photos/a.jpg'], journal: null });
    t.put('photos/a.jpg');
    t.put(RESTORE_JOURNAL, '{"j":1}');
    expect(finishDeleteAll(t.d, true)).toBe('restore_newer');
    expect(t.has('photos/a.jpg')).toBe(true);
  });

  it('L141 true / L142 false: a listed path outside the app folders is never deleted; one already gone is fine → done', () => {
    const t = deps();
    pending(t.d, { files: ['../outside.txt', 'notes.db', 'photos/gone.jpg', 'photos/a.jpg'] });
    t.put('notes.db');
    t.put('photos/a.jpg');
    expect(finishDeleteAll(t.d, false)).toBe('done');
    expect([t.has('notes.db'), t.has('photos/a.jpg'), getSetting(t.d.db, 'deletePending')]).toEqual([true, false, null]);
  });

  it('L145 true + L149 true: the same journal as at delete (an older restore) → its folders, then the journal go → done', () => {
    const t = deps();
    pending(t.d, { files: [], journal: '{"j":1}' });
    t.put(RESTORE_JOURNAL, '{"j":1}');
    t.put('restore-old/photos/x.jpg');
    t.put('restore-staging/photos/y.jpg');
    expect(finishDeleteAll(t.d, true)).toBe('done');
    expect([...t.f.files.keys()]).toEqual([]);
  });

  it.each([['restore-old/photos/x.jpg'], ['restore-staging/photos/y.jpg']])(
    'L149 false: %s refuses → the journal is kept (alone it would put the folders back) → files_left (L151 via the journal)',
    (stuckPath) => {
      const t = deps({ stuck: [stuckPath] });
      pending(t.d, { files: [], journal: '{"j":1}' });
      t.put(RESTORE_JOURNAL, '{"j":1}');
      t.put('restore-old/photos/x.jpg');
      t.put('restore-staging/photos/y.jpg');
      const write = jest.spyOn(settingsRepo, 'updateSettings');
      expect(finishDeleteAll(t.d, true)).toBe('files_left');
      expect([...t.f.files.keys()].sort()).toEqual([RESTORE_JOURNAL, stuckPath].sort());
      expect(write).not.toHaveBeenCalled(); // L152 false: the list did not shrink (0 of 0)
    },
  );

  it('L152 true: some files gone, one refuses → the setting now lists only what is left', () => {
    const t = deps({ stuck: ['photos/b.jpg'] });
    pending(t.d, { files: ['photos/a.jpg', 'photos/b.jpg'] });
    t.put('photos/a.jpg');
    t.put('photos/b.jpg');
    expect(finishDeleteAll(t.d, false)).toBe('files_left');
    expect(getSetting(t.d.db, 'deletePending')).toMatchObject({ files: ['photos/b.jpg'] });
  });

  it('L152 false: nothing could be deleted → the setting is not rewritten', () => {
    const t = deps({ stuck: ['photos/a.jpg'] });
    pending(t.d, { files: ['photos/a.jpg'] });
    t.put('photos/a.jpg');
    const write = jest.spyOn(settingsRepo, 'updateSettings');
    expect(finishDeleteAll(t.d, false)).toBe('files_left');
    expect(write).not.toHaveBeenCalled();
  });

  it('L157 true: every file gone but the mark refuses → files_left, the setting stays (mark before setting)', () => {
    const t = deps({ stuck: [DELETE_ALL_MARK] });
    pending(t.d, { token: 'k', files: ['photos/a.jpg'] });
    t.put('photos/a.jpg');
    t.put(DELETE_ALL_MARK, markOf('k'));
    expect(finishDeleteAll(t.d, true)).toBe('files_left');
    expect(getSetting(t.d.db, 'deletePending')).toMatchObject({ token: 'k' });
  });

  it('finishFiles catch: the file store throws → files_left (never throws)', () => {
    const t = deps();
    pending(t.d, { files: ['photos/a.jpg'] });
    const exists = t.f.exists;
    t.f.exists = (p) => {
      if (p === RESTORE_JOURNAL) throw new Error('EIO');
      return exists(p);
    };
    expect(finishDeleteAll(t.d, false)).toBe('files_left');
  });
});

// ------------------------------------------------------------------------------------------------ other services

describe('appSettings', () => {
  it('markTipSeen L20 both: first time written, already seen → no write', () => {
    const t = makeTestDeps();
    const write = jest.spyOn(settingsRepo, 'updateSettings');
    expect(tipSeen(t, 'home.intro')).toBe(false);
    markTipSeen(t, 'home.intro');
    markTipSeen(t, 'home.intro');
    expect(write).toHaveBeenCalledTimes(1);
    expect(tipSeen(t, 'home.intro')).toBe(true);
    showTipsAgain(t);
    expect(tipSeen(t, 'home.intro')).toBe(false);
  });

  it('changeSettings writes only the keys given; completeOnboarding', () => {
    const t = makeTestDeps();
    changeSettings(t, { themeMode: 'dark' });
    completeOnboarding(t);
    expect(settingsRepo.getSettings(t.db)).toMatchObject({ themeMode: 'dark', onboarded: true, sampleLoaded: false });
  });
});

describe('housekeeping cleanUpOnStart', () => {
  it('L233 both: an orphan is deleted; a used photo, its thumb and an in-flight file are kept', async () => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    ['photos/a.jpg', 'photos/a.thumb.jpg', 'photos/orphan.jpg', 'photos/n-busy.jpg'].forEach((p) => t.put(p));
    let result: { orphans: number } | undefined;
    await whileInFlight('photos/n-busy.jpg', async () => {
      result = cleanUpOnStart(t.d);
    });
    expect(result).toEqual({ orphans: 1 });
    expect([...t.f.files.keys()].sort()).toEqual(['photos/a.jpg', 'photos/a.thumb.jpg', 'photos/n-busy.jpg']);
  });

  it.each([
    ['a restore journal', RESTORE_JOURNAL],
    ['restore-old not empty', 'restore-old/photos/x.jpg'],
    ['restore-staging not empty', 'restore-staging/photos/y.jpg'],
  ])('L230 true: %s (an unfinished restore) → keep every file', (_why, leftover) => {
    const t = deps();
    note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put('photos/orphan.jpg');
    t.put(leftover);
    expect(cleanUpOnStart(t.d)).toEqual({ orphans: 0 });
    expect(t.has('photos/orphan.jpg')).toBe(true);
  });
});

describe('housekeeping formatBytes', () => {
  it.each([
    [999, '999 B'],
    [1000, '1 KB'],
    [999_499, '999 KB'],
    [999_500, '1 MB'],
    [999_499_999, '999 MB'],
    [999_500_000, '1.0 GB'], // L257 false: GB
    [12_340_000_000, '12.3 GB'],
  ])('%d → %s', (n, s) => expect(formatBytes(n)).toBe(s));
});

describe('inFlight', () => {
  it('stemOf: a held file covers its thumb and its incoming .part; other names are not held', () => {
    holdFromCleanup('photos/n-hold.jpg');
    expect([isInFlight('photos/n-hold.thumb.jpg'), isInFlight('incoming/n-hold.jpg.part'), isInFlight('n-hold'), isInFlight('photos/n-other.jpg')]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('whileInFlight releases the name even when the work throws', async () => {
    await expect(whileInFlight('photos/n-boom.jpg', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(isInFlight('photos/n-boom.jpg')).toBe(false);
  });
});

describe('notes service deleteNote', () => {
  it('L75 true: an id that is not there → nothing happens', () => {
    const t = deps();
    note(t.d);
    t.put('photos/keep.jpg');
    deleteNote(t.d, 999);
    expect([countNotes(t.d.db), t.has('photos/keep.jpg')]).toEqual([1, true]);
  });

  it('L77 both: a note without a photo deletes no file; one with a photo deletes it and its thumb', () => {
    const t = deps();
    const plain = note(t.d);
    const withPhoto = note(t.d, 'photos/a.jpg');
    t.put('photos/a.jpg');
    t.put('photos/a.thumb.jpg');
    t.put('photos/other.jpg');
    deleteNote(t.d, plain);
    expect(t.f.files.size).toBe(3);
    deleteNote(t.d, withPhoto);
    expect([listNotes(t.d.db), [...t.f.files.keys()]]).toEqual([[], ['photos/other.jpg']]);
  });
});

describe('paths photoPath safeToken', () => {
  const at = new Date(2026, 11, 8, 9, 30, 15);
  it('L318 `|| "0"`: a token with no usable character → "0"; others keep letters / digits, at most 12', () => {
    expect(photoPath(at, '!!-//')).toBe('photos/n-20261208-093015-0.jpg');
    expect(photoPath(at, 'ab/../cd')).toBe('photos/n-20261208-093015-abcd.jpg');
    expect(photoPath(at, 'abcdefghijklmnopq')).toBe('photos/n-20261208-093015-abcdefghijkl.jpg');
  });
});
