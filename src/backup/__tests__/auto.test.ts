/** @jest-environment node */
import { rawValue } from '@/db/raw';
import { localDate } from '@/domain/dates';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { completeOnboarding } from '@/db/services/appSettings';
import { deleteAllData } from '@/db/services/housekeeping';
import { saveNote } from '@/db/services/notes';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';
import { SAMPLE_NOW } from '@/sample/sampleData';

import {
  AUTO_INTERVAL_DAYS,
  AUTO_KEEP,
  REMIND_AFTER_DAYS,
  autoBackupDue,
  autoBackupFailedAt,
  backupReminder,
  backupReminderFor,
  filesToPrune,
  firstDataAt,
  runAutoBackup,
  type AutoEnv,
  type FolderPort,
} from '../auto';
import { DEVICE_KEYS, autoBackupMode, setDeviceValue } from '../deviceStore';
import { BackupError, keyToJson, newBackupKey } from '../format';
import { freeName } from '../folderName';
import { AUTO_BACKUP_NAME_PATTERN, BACKUP_NAME_PATTERN, backupFileName, inspectBackup, openBackup } from '../service';
import { backupFilesOf, memOutputs, memSource, testRng } from '../testing/fakes';

/**
 * "Automatic backup: Weekly" (from A010 auto + service tests, on A003's streamed backup). Every if / ?: / try-catch of
 * src/backup/auto.ts runs both ways; ST-77 (TESTCASES.md): Delete all data with the weekly backup on must never write an
 * empty backup into the folder nor prune the good ones there.
 */
const DAY = 24 * 60 * 60 * 1000;
const KDF = 1000;
const FOLDER = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FStarter';

/** A picked folder: file names → bytes; each operation can be made to fail. */
function fakeFolder(read: (uri: string) => Uint8Array | undefined) {
  const files = new Map<string, Uint8Array>();
  const fail = { write: false, list: false, remove: false };
  const calls: string[] = [];
  const port: FolderPort = {
    async list() {
      calls.push('list');
      if (fail.list) throw new BackupError('folder_gone');
      return [...files.keys()];
    },
    async write(name, fileUri) {
      calls.push(`write ${name}`);
      if (fail.write) throw new BackupError('folder_gone');
      const b = read(fileUri);
      if (!b) throw new Error(`no cache file ${fileUri}`);
      const as = freeName(name, files.keys());
      files.set(as, b.slice());
      return as;
    },
    async remove(name) {
      calls.push(`remove ${name}`);
      if (fail.remove) throw new BackupError('folder_gone');
      files.delete(name);
    },
  };
  return { files, fail, calls, port };
}

type Phone = { deps: TestDeps; env: AutoEnv; out: ReturnType<typeof memOutputs>; folder: ReturnType<typeof fakeFolder>; asked: string[] };

function phone(deps: TestDeps = makeTestDeps({ now: SAMPLE_NOW })): Phone {
  deps.files.delayMs = 0;
  const out = memOutputs(0);
  const folder = fakeFolder((uri) => out.store.get(uri));
  const asked: string[] = [];
  const env: AutoEnv = {
    db: deps.db,
    files: backupFilesOf(deps.files),
    rng: testRng,
    now: () => deps.clock.now(),
    kdfIterations: KDF,
    appVersion: '1.0.0',
    folder: (uri) => {
      asked.push(uri);
      return folder.port;
    },
    output: out.output,
  };
  return { deps, env, out, folder, asked };
}

function weeklyOn(p: Phone, uri: string | null = FOLDER) {
  setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackup, 'weekly');
  updateSettings(p.deps.db, { backupFolderUri: uri });
}

const later = (p: Phone, days: number) => p.deps.clock.set(new Date(p.deps.clock.now().getTime() + days * DAY).toISOString());

// ---------------------------------------------------------------------------

describe('autoBackupDue', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it('off, or no folder → never due', () => {
    expect(autoBackupDue('off', { backupFolderUri: FOLDER, lastBackupAt: null }, now)).toBe(false);
    expect(autoBackupDue('weekly', { backupFolderUri: null, lastBackupAt: null }, now)).toBe(false);
    expect(autoBackupDue('weekly', { backupFolderUri: '', lastBackupAt: null }, now)).toBe(false);
  });

  it('never backed up (or an unusable last backup) → due now', () => {
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: null }, now)).toBe(true);
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: 'garbage' }, now)).toBe(true);
    // A010 B-02: a last backup far in the future does not postpone it.
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: '2027-02-03T09:00:00Z' }, now)).toBe(true);
  });

  it('7 days less 1 hour of scheduling slack', () => {
    const edge = AUTO_INTERVAL_DAYS * DAY - 60 * 60 * 1000;
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: ago(DAY) }, now)).toBe(false);
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: ago(edge - 1) }, now)).toBe(false);
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: ago(edge) }, now)).toBe(true);
    expect(autoBackupDue('weekly', { backupFolderUri: FOLDER, lastBackupAt: ago(30 * DAY) }, now)).toBe(true);
  });
});

describe('filesToPrune', () => {
  const NOW = new Date('2026-12-23T12:00:00');
  const ours = (d: string, n = '', hm = '0900') => `Starter-backup-weekly-${d}-${hm}${n}.starterbackup`;
  const byHand = (d: string, n = '') => `Starter-backup-${d}-0900${n}.starterbackup`;

  it(`keeps the newest ${AUTO_KEEP} weekly ones; every other file in the folder is left alone`, () => {
    const names = [ours('2026-12-01'), 'notes.txt', ours('2026-12-15'), ours('2026-12-08'), 'Starter-backup-old.starterbackup', ours('2026-11-24'), 'Other-backup-weekly-2026-12-20-0900.starterbackup', ours('2026-12-01').toUpperCase()];
    expect(filesToPrune(names, AUTO_KEEP, NOW)).toEqual([ours('2026-11-24')]);
    expect(filesToPrune([...names, ours('2026-11-17')], AUTO_KEEP, NOW)).toEqual([ours('2026-11-24'), ours('2026-11-17')]);
  });

  it('BB-98: backups saved BY HAND into the same folder are never deleted, however many and however old', () => {
    const hand = [byHand('2026-10-01'), byHand('2026-10-02'), byHand('2026-12-20'), byHand('2026-12-20', ' (2)')];
    expect(filesToPrune([...hand, ours('2026-12-15'), ours('2026-12-08'), ours('2026-12-01'), ours('2026-11-24')], AUTO_KEEP, NOW)).toEqual([ours('2026-11-24')]);
    expect(filesToPrune(hand, AUTO_KEEP, NOW)).toEqual([]);
  });

  it('BB-98: newest by the time in the name, then the copy number — "(3)" was made after "(2)" and the plain name', () => {
    const files = [ours('2026-12-15', '', '1251'), ours('2026-12-15', ' (2)', '1251'), ours('2026-12-15', ' (3)', '1251'), ours('2026-12-08')];
    expect(filesToPrune(files, AUTO_KEEP, NOW)).toEqual([ours('2026-12-08')]);
    expect(filesToPrune(files, 1, NOW)).toEqual([ours('2026-12-15', ' (2)', '1251'), ours('2026-12-15', '', '1251'), ours('2026-12-08')]);
  });

  it('BB-98: a name dated after now (the clock was wrong) counts as the oldest and rotates out', () => {
    const future = ours('2027-02-17');
    expect(filesToPrune([future, ours('2026-12-15'), ours('2026-12-08'), ours('2026-12-01')], AUTO_KEEP, NOW)).toEqual([future]);
  });

  it('fewer than keep → nothing; another keep', () => {
    expect(filesToPrune([], AUTO_KEEP, NOW)).toEqual([]);
    expect(filesToPrune([ours('2026-12-15'), ours('2026-12-08')], AUTO_KEEP, NOW)).toEqual([]);
    expect(filesToPrune([ours('2026-12-15'), ours('2026-12-08')], 1, NOW)).toEqual([ours('2026-12-08')]);
  });

  it('auto.ts:54 both defaults (keep = AUTO_KEEP, now = the real clock): the oldest beyond 3 goes', () => {
    const old = ['2020-01-05', '2020-01-12', '2020-01-19', '2020-01-26'].map((d) => ours(d));
    expect(filesToPrune(old)).toEqual([ours('2020-01-05')]);
  });

  it('names: by hand = Starter-backup-<time>, weekly = Starter-backup-weekly-<time>; both are ours, only weekly rotates', () => {
    const at = new Date('2026-12-23T12:51:00');
    expect([backupFileName(at), backupFileName(at, true)]).toEqual(['Starter-backup-2026-12-23-1251.starterbackup', 'Starter-backup-weekly-2026-12-23-1251.starterbackup']);
    for (const n of [backupFileName(at), backupFileName(at, true)]) expect(BACKUP_NAME_PATTERN.test(n)).toBe(true);
    expect([AUTO_BACKUP_NAME_PATTERN.test(backupFileName(at)), AUTO_BACKUP_NAME_PATTERN.test(backupFileName(at, true))]).toEqual([false, true]);
  });
});

describe('runAutoBackup', () => {
  it("off: nothing is asked of the folder — mode off, or weekly without a folder", async () => {
    const p = phone();
    expect(await runAutoBackup(p.env)).toBe('off');
    expect(await runAutoBackup(p.env, { force: true })).toBe('off');
    weeklyOn(p, null);
    expect(await runAutoBackup(p.env, { force: true })).toBe('off');
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackup, 'off');
    updateSettings(p.deps.db, { backupFolderUri: FOLDER });
    expect(await runAutoBackup(p.env, { force: true })).toBe('off');
    expect(p.asked).toEqual([]);
    expect(p.folder.files.size).toBe(0);
  });

  it('due → made in the cache, copied in, "Last backup" written, failure cleared, cache file removed', async () => {
    const p = phone();
    await loadTestSample(p.deps);
    weeklyOn(p);
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-01T00:00:00.000Z');
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(p.asked).toEqual([FOLDER]);
    expect([...p.folder.files.keys()]).toEqual(['Starter-backup-weekly-2026-12-15-1000.starterbackup']);
    const s = getSettings(p.deps.db);
    expect(s.lastBackupAt).toMatch(/^2026-12-15T10:00/);
    expect(s.lastBackupBytes).toBe(p.folder.files.get('Starter-backup-weekly-2026-12-15-1000.starterbackup')!.length);
    expect(autoBackupFailedAt(p.deps.db)).toBeNull();
    expect(p.out.store.size).toBe(0);
    // A plain file: opens without a password and has the notes.
    const file = p.folder.files.get('Starter-backup-weekly-2026-12-15-1000.starterbackup')!;
    expect(await inspectBackup(memSource(file))).toEqual({ needsPassword: false });
  });

  it('not due → not_due and nothing made; force runs it anyway', async () => {
    const p = phone();
    weeklyOn(p);
    expect(await runAutoBackup(p.env)).toBe('done');
    later(p, 1);
    expect(await runAutoBackup(p.env)).toBe('not_due');
    expect(p.folder.files.size).toBe(1);
    expect(await runAutoBackup(p.env, { force: true })).toBe('done');
    expect(p.folder.files.size).toBe(2);
    later(p, AUTO_INTERVAL_DAYS);
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(p.folder.files.size).toBe(3);
  });

  it('with the stored key (the password set when turning it on): the weekly file needs that password', async () => {
    const p = phone();
    await loadTestSample(p.deps);
    weeklyOn(p);
    const key = await newBackupKey('weekly pw', testRng, KDF);
    setDeviceValue(p.deps.db, DEVICE_KEYS.backupKey, keyToJson(key));
    expect(await runAutoBackup(p.env)).toBe('done');
    const file = [...p.folder.files.values()][0];
    expect(await inspectBackup(memSource(file))).toEqual({ needsPassword: true });
    await expect(openBackup(makeBackupTarget(), memSource(file), 'wrong')).rejects.toMatchObject({ code: 'wrong_password' });
    const opened = await openBackup(makeBackupTarget(), memSource(file), 'weekly pw');
    expect(opened.counts.notes).toBe(5);
  });

  it('a stored key that cannot be read → a plain backup, never a failure', async () => {
    const p = phone();
    weeklyOn(p);
    setDeviceValue(p.deps.db, DEVICE_KEYS.backupKey, '{broken');
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(await inspectBackup(memSource([...p.folder.files.values()][0]))).toEqual({ needsPassword: false });
  });

  it(`keeps the newest ${AUTO_KEEP} of ours in the folder; the user's other files stay`, async () => {
    const p = phone();
    weeklyOn(p);
    p.folder.files.set('my notes.txt', new Uint8Array([1]));
    p.folder.files.set('Starter-backup-2026-12-01-0900.starterbackup', new Uint8Array([2])); // saved there by hand (BB-98)
    for (let i = 0; i < 5; i++) {
      expect(await runAutoBackup(p.env)).toBe('done');
      later(p, AUTO_INTERVAL_DAYS);
    }
    expect([...p.folder.files.keys()].sort()).toEqual([
      'Starter-backup-2026-12-01-0900.starterbackup',
      'Starter-backup-weekly-2026-12-29-1000.starterbackup',
      'Starter-backup-weekly-2027-01-05-1000.starterbackup',
      'Starter-backup-weekly-2027-01-12-1000.starterbackup',
      'my notes.txt',
    ]);
  });

  it('pruning that fails (list or remove refused) still counts as done: the new file is saved', async () => {
    const p = phone();
    weeklyOn(p);
    for (const d of ['2026-11-01', '2026-11-08', '2026-11-15']) p.folder.files.set(`Starter-backup-${d}-0900.starterbackup`, new Uint8Array([1]));
    p.folder.fail.list = true;
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(p.folder.files.size).toBe(4);
    p.folder.fail.list = false;
    p.folder.fail.remove = true;
    later(p, AUTO_INTERVAL_DAYS);
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(p.folder.files.size).toBe(5);
    expect(autoBackupFailedAt(p.deps.db)).toBeNull();
    expect(getSettings(p.deps.db).lastBackupAt).toMatch(/^2026-12-22T10:00/);
  });

  it('folder gone on write: failed, failure time kept, no "Last backup", the cache file removed; never throws', async () => {
    const p = phone();
    weeklyOn(p);
    p.folder.fail.write = true;
    expect(await runAutoBackup(p.env)).toBe('failed');
    expect(autoBackupFailedAt(p.deps.db)).toBe(new Date(SAMPLE_NOW).toISOString());
    expect(getSettings(p.deps.db).lastBackupAt).toBeNull();
    expect(p.out.store.size).toBe(0);
    // Still due: the next run tries again, and a good one clears the failure.
    p.folder.fail.write = false;
    expect(await runAutoBackup(p.env)).toBe('done');
    expect(autoBackupFailedAt(p.deps.db)).toBeNull();
  });

  it('the folder itself cannot be reached (env.folder throws): failed before anything is made', async () => {
    const p = phone();
    weeklyOn(p);
    const env: AutoEnv = {
      ...p.env,
      folder: () => {
        throw new BackupError('folder_gone');
      },
    };
    expect(await runAutoBackup(env)).toBe('failed');
    expect(autoBackupFailedAt(p.deps.db)).not.toBeNull();
    expect(p.out.store.size).toBe(0);
  });

  it('phone full: buildBackup refuses (nothing made, nothing to discard) → failed', async () => {
    const p = phone();
    weeklyOn(p);
    p.deps.files.free = 0;
    expect(await runAutoBackup(p.env)).toBe('failed');
    expect(p.folder.calls).toEqual([]);
    expect(p.out.store.size).toBe(0);
    expect(getSettings(p.deps.db).lastBackupAt).toBeNull();
  });

  it('no clock given → the real time is used', async () => {
    const p = phone();
    weeklyOn(p);
    const { now: _now, ...env } = p.env;
    const before = Date.now();
    expect(await runAutoBackup(env)).toBe('done');
    const at = new Date(getSettings(p.deps.db).lastBackupAt!).getTime();
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 1000);
  });
});

/** A second, empty phone to open a backup on (openBackup stages there, touching nothing). */
function makeBackupTarget() {
  const d = makeTestDeps();
  d.files.delayMs = 0;
  return { db: d.db, files: backupFilesOf(d.files) };
}

describe('ST-77: weekly backup on → Delete all data → the week after', () => {
  async function threeGoodBackups() {
    const p = phone();
    await loadTestSample(p.deps);
    completeOnboarding(p.deps);
    weeklyOn(p);
    for (let i = 0; i < 3; i++) {
      expect(await runAutoBackup(p.env)).toBe('done');
      later(p, AUTO_INTERVAL_DAYS);
    }
    const good = new Map([...p.folder.files].map(([k, v]) => [k, v.slice()]));
    expect(good.size).toBe(3);
    return { p, good };
  }

  it('the weekly backup is off after the delete: no empty file is written and the 3 good ones stay as they were', async () => {
    const { p, good } = await threeGoodBackups();
    deleteAllData(p.deps);
    expect(autoBackupMode(p.deps.db)).toBe('off');
    expect(getSettings(p.deps.db).backupFolderUri).toBeNull();

    // The background task / the app coming back, a week and two weeks later; forced too.
    later(p, AUTO_INTERVAL_DAYS);
    expect(await runAutoBackup(p.env)).toBe('off');
    later(p, AUTO_INTERVAL_DAYS);
    expect(await runAutoBackup(p.env, { force: true })).toBe('off');

    // The user starts again (onboarding, a new note): still nothing touches the folder.
    completeOnboarding(p.deps);
    expect((await saveNote(p.deps, null, { title: 'New start', body: '', amount: '', date: localDate(p.deps.clock.now()) })).ok).toBe(true);
    later(p, AUTO_INTERVAL_DAYS);
    expect(await runAutoBackup(p.env)).toBe('off');

    expect(p.asked).toHaveLength(3); // only the three runs before the delete
    expect([...p.folder.files.keys()].sort()).toEqual([...good.keys()].sort());
    for (const [name, b] of good) expect(p.folder.files.get(name)).toEqual(b);
  });

  it('the stored key and the failure mark go with the delete too (no device.* row is left)', async () => {
    const { p } = await threeGoodBackups();
    setDeviceValue(p.deps.db, DEVICE_KEYS.backupKey, keyToJson(await newBackupKey('pw', testRng, KDF)));
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-01T00:00:00.000Z');
    deleteAllData(p.deps);
    for (const k of Object.values(DEVICE_KEYS)) expect(rawValue(p.deps.db, 'select count(*) from "settings" where "key" = ?', [k])).toBe(0);
  });

  it('turned on again with the SAME folder (the user\'s choice): each new week replaces the oldest good file — after 3 weeks none is left', async () => {
    // Documents the design (A010: keep the newest 3 of ours), so the backup screen / an app can warn if it wants to.
    const { p, good } = await threeGoodBackups();
    deleteAllData(p.deps);
    weeklyOn(p);
    expect(await runAutoBackup(p.env)).toBe('done');
    const kept = () => [...good.keys()].filter((n) => p.folder.files.has(n)).length;
    expect(kept()).toBe(2);
    later(p, AUTO_INTERVAL_DAYS);
    await runAutoBackup(p.env);
    later(p, AUTO_INTERVAL_DAYS);
    await runAutoBackup(p.env);
    expect(kept()).toBe(0);
  });
});

describe('30-day reminder', () => {
  const n = new Date('2026-12-02T12:00:00Z');

  it('from the last backup: more than 30 days → due, with the days', () => {
    expect(backupReminder('2026-11-01T12:00:00Z', null, n)).toEqual({ due: true, days: 31 });
    expect(backupReminder('2026-11-02T12:00:00Z', null, n)).toEqual({ due: false, days: REMIND_AFTER_DAYS });
    // The first data date is not used while there is a backup.
    expect(backupReminder('2026-12-01T12:00:00Z', '2025-01-01T00:00:00Z', n)).toEqual({ due: false, days: 1 });
  });

  it('never backed up: from the first data (days null); nothing to lose → not due', () => {
    expect(backupReminder(null, '2026-10-01T00:00:00Z', n)).toEqual({ due: true, days: null });
    expect(backupReminder(null, '2026-11-20T00:00:00Z', n)).toEqual({ due: false, days: null });
    expect(backupReminder(null, null, n)).toEqual({ due: false, days: null });
  });

  it('B-02: a last backup in the future counts as never', () => {
    expect(backupReminder('2027-02-03T09:00:00Z', '2026-10-01T00:00:00Z', n)).toEqual({ due: true, days: null });
    expect(backupReminder('2027-02-03T09:00:00Z', null, n)).toEqual({ due: false, days: null });
  });

  it('firstDataAt = the oldest note; none → null; backupReminderFor reads both from the database', async () => {
    const p = phone();
    expect(firstDataAt(p.deps.db)).toBeNull();
    expect(backupReminderFor(p.deps.db)).toEqual({ due: false, days: null });
    await loadTestSample(p.deps);
    const first = firstDataAt(p.deps.db)!;
    expect(first).toBe(rawValue(p.deps.db, 'select min("created_at") from "notes"'));
    expect(first < rawValue<string>(p.deps.db, 'select max("created_at") from "notes"')!).toBe(true);
    const at = new Date(new Date(first).getTime() + (REMIND_AFTER_DAYS + 2) * DAY);
    expect(backupReminderFor(p.deps.db, at)).toEqual({ due: true, days: null });
    updateSettings(p.deps.db, { lastBackupAt: new Date(at.getTime() - 3 * DAY).toISOString() });
    expect(backupReminderFor(p.deps.db, at)).toEqual({ due: false, days: 3 });
  });
});
