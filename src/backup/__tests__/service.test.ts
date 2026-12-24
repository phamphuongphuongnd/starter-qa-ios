/** @jest-environment node */
import { sha256 } from '@noble/hashes/sha2.js';

import * as dataRepo from '@/db/repos/data';
import { dumpAll } from '@/db/repos/data';
import { listNotes } from '@/db/repos/notes';
import { DEVICE_LOCAL_SETTINGS, getSettings, updateSettings } from '@/db/repos/settings';
import { completeOnboarding, markTipSeen } from '@/db/services/appSettings';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';
import { SAMPLE_NOW } from '@/sample/sampleData';

import { makeBackupActions, type PickedFolder } from '../actions';
import { DEVICE_KEYS, getDeviceValue, setDeviceValue } from '../deviceStore';
import { installCodec, makeCodec, resetCodec } from '../codec';
import { BackupError, CHUNK, FORMAT_VERSION, FRAME_HEAD, HEADER_LENGTH, MAGIC, writeHeader } from '../format';
import { clampToNow, lastBackupDay } from '../lastBackup';
import { BACKUP_NAME_PATTERN, backupFileName, buildBackup, discardOpened, estimateBackup, inspectBackup, openBackup, restoreBackup, type BackupDeps, type BackupOptions } from '../service';
import { APP_ID, SCHEMA_VERSION, writeBackupStream } from '../stream';
import { backupFilesOf, bytes, dumpPhoneRows, makeFakeFolder, memOutputs, memSource, readStats, testRng, type FakeBackupFiles } from '../testing/fakes';
import { nodeNativeCodec } from '../testing/nodeCodec';

const KDF = 1000; // small PBKDF2 cost in tests (the app uses BACKUP_KDF)

type Phone = { deps: TestDeps; backup: BackupDeps & { files: FakeBackupFiles }; tables: string[][] };

function wrap(deps: TestDeps): Phone {
  deps.files.delayMs = 0; // slow writes are asyncWrites.test.ts's business
  const tables: string[][] = [];
  return {
    deps,
    tables,
    backup: { db: deps.db, files: backupFilesOf(deps.files), rng: testRng, now: () => deps.clock.now(), kdfIterations: KDF, appVersion: '1.0.0', tablesChanged: (t) => tables.push([...t]) },
  };
}

async function phoneWithSample(): Promise<Phone> {
  const deps = makeTestDeps({ now: SAMPLE_NOW });
  deps.files.delayMs = 0;
  await loadTestSample(deps);
  completeOnboarding(deps);
  markTipSeen(deps, 'home.intro');
  updateSettings(deps.db, { themeMode: 'dark', lastBackupAt: '2026-12-01T09:00:00.000+07:00' });
  return wrap(deps);
}

const emptyPhone = (now = '2026-12-16T08:00:00') => wrap(makeTestDeps({ now }));

/** Makes a backup and returns its bytes. */
async function make(p: Phone, opts: BackupOptions) {
  const out = memOutputs(0);
  const made = await buildBackup(p.backup, out.output, opts);
  return { made, file: out.store.get(made.uri)! };
}

const open = (p: Phone, file: Uint8Array, password: string | null) => openBackup(p.backup, memSource(file), password);

const LOCAL: readonly string[] = DEVICE_LOCAL_SETTINGS;
const appRows = (db: TestDeps['db']) => {
  const d = dumpAll(db);
  return { ...d, settings: d.settings.filter((s) => !LOCAL.includes(s.key)) };
};
const appFiles = (deps: TestDeps) => new Map([...deps.files.files].filter(([p]) => p.startsWith('photos/')));

afterEach(() => resetCodec());

describe('§3.13 back up → restore on another phone (streamed)', () => {
  it.each([
    ['no password', null],
    ['with a password', 'manga night 2026'],
  ])('%s: every row and every file come back; nothing of the other phone is left', async (_, password) => {
    const src = await phoneWithSample();
    const { made, file } = await make(src, { password });
    expect(made.fileName).toBe('Starter-backup-2026-12-15-1000.starterbackup');
    expect(made.size).toBe(file.length);
    expect(made.encrypted).toBe(!!password);
    expect(made.counts).toEqual({ notes: 5, files: 6 });
    expect(await inspectBackup(memSource(file))).toEqual({ needsPassword: !!password });

    const dst = emptyPhone();
    dst.deps.files.files.set('photos/n-old.jpg', bytes('old phone photo'));
    updateSettings(dst.deps.db, { onboarded: true, themeMode: 'light' });
    const opened = await open(dst, file, password);
    expect(opened.counts).toEqual({ notes: 5 });
    // Opening staged the files, the phone's own data is untouched until "Replace".
    expect(dst.deps.files.exists('photos/n-old.jpg')).toBe(true);
    await restoreBackup(dst.backup, opened);

    expect(appRows(dst.deps.db)).toEqual(appRows(src.deps.db));
    expect(appFiles(dst.deps)).toEqual(appFiles(src.deps));
    expect([...dst.deps.files.files.keys()].some((k) => k.startsWith('restore-'))).toBe(false);
    expect(getSettings(dst.deps.db).themeMode).toBe('dark'); // user settings travel
    expect(dst.tables.at(-1)).toEqual(expect.arrayContaining(['notes', 'settings']));
  });

  it('files bigger than one frame stream through in ≤ 1 MiB pieces (no whole-file read)', async () => {
    const src = await phoneWithSample();
    const big = new Uint8Array(CHUNK * 2 + 12345).map((_, i) => (i * 7) & 0xff);
    src.deps.files.files.set('photos/n-big.jpg', big);
    readStats.reset();
    const { made, file } = await make(src, { password: 'pw' });
    expect(readStats.maxRead).toBeLessThanOrEqual(CHUNK);
    const dst = emptyPhone();
    readStats.reset();
    await restoreBackup(dst.backup, await open(dst, file, 'pw'));
    expect(readStats.maxRead).toBeLessThanOrEqual(CHUNK + 16);
    expect(dst.deps.files.files.get('photos/n-big.jpg')).toEqual(big);
    expect(made.counts.files).toBe(7);
  });

  it("this phone's own settings stay (onboarding, tips, last backup); the file's newer date becomes Last backup", async () => {
    const src = await phoneWithSample();
    const { made, file } = await make(src, { password: null });
    const dst = emptyPhone();
    updateSettings(dst.deps.db, { onboarded: true, seenTips: ['home.intro'], lastBackupAt: '2026-11-01T10:00:00.000Z' });
    await restoreBackup(dst.backup, await open(dst, file, null));
    const s = getSettings(dst.deps.db);
    expect(s.onboarded).toBe(true);
    expect(s.seenTips).toEqual(['home.intro']);
    expect(s.sampleLoaded).toBe(false);
    expect(s.lastBackupAt).toBe(made.createdAt);
    expect(s.lastBackupBytes).toBe(file.length);
  });

  it("device.* rows (the weekly backup's stored key) never go into a file, and a restore keeps the phone's own", async () => {
    const src = await phoneWithSample();
    setDeviceValue(src.deps.db, DEVICE_KEYS.backupKey, 'SECRET-KEY-OF-PHONE-A');
    setDeviceValue(src.deps.db, DEVICE_KEYS.autoBackup, 'weekly');
    const { file } = await make(src, { password: null });
    expect(new TextDecoder().decode(file)).not.toContain('SECRET-KEY-OF-PHONE-A');
    const dst = emptyPhone();
    setDeviceValue(dst.deps.db, DEVICE_KEYS.backupKey, 'KEY-OF-PHONE-B');
    await restoreBackup(dst.backup, await open(dst, file, null));
    expect(getDeviceValue(dst.deps.db, DEVICE_KEYS.backupKey)).toBe('KEY-OF-PHONE-B');
    expect(getDeviceValue(dst.deps.db, DEVICE_KEYS.autoBackup)).toBeNull();
  });

  it('a file made with the native codec opens with JS, and the other way round', async () => {
    const src = await phoneWithSample();
    installCodec(makeCodec(nodeNativeCodec));
    const nativeMade = await make(src, { password: 'pw' });
    resetCodec();
    const jsMade = await make(src, { password: 'pw' });
    const dst = emptyPhone();
    await restoreBackup(dst.backup, await open(dst, nativeMade.file, 'pw'));
    expect(appRows(dst.deps.db)).toEqual(appRows(src.deps.db));
    installCodec(makeCodec(nodeNativeCodec));
    await expect(open(dst, jsMade.file, 'pw')).resolves.toMatchObject({ counts: { notes: 5 } });
    discardOpened(dst.backup);
  });
});

describe('§3.13 a bad file never touches the data on the phone', () => {
  async function phoneAndFile(password: string | null) {
    const src = await phoneWithSample();
    const { made, file } = await make(src, { password });
    const dst = await phoneWithSample(); // a phone with its own data
    const before = { rows: dumpPhoneRows(dst.deps.db), files: new Map(dst.deps.files.files) };
    const untouched = () => {
      expect(dumpPhoneRows(dst.deps.db)).toEqual(before.rows);
      expect(dst.deps.files.files).toEqual(before.files); // staging removed too
    };
    return { made, file, dst, untouched };
  }

  const code = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e instanceof BackupError ? e.code : `other: ${(e as Error).message}`;
    }
    return 'no error';
  };

  it('wrong password / no password given', async () => {
    const { file, dst, untouched } = await phoneAndFile('right one');
    expect(await code(open(dst, file, 'wrong one'))).toBe('wrong_password');
    expect(await code(open(dst, file, null))).toBe('password_needed');
    untouched();
  });

  it('not a backup (a photo, an empty file, another app’s backup, version 0)', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    expect(await code(inspectBackup(memSource(bytes('\xff\xd8 a JPEG'))))).toBe('not_backup');
    expect(await code(inspectBackup(memSource(new Uint8Array(0))))).toBe('not_backup');
    expect(await code(inspectBackup(memSource(bytes('TRPBAK' + 'x'.repeat(200)))))).toBe('not_backup');
    const v0 = file.slice();
    v0[6] = 0;
    v0.set(sha256(v0.subarray(0, 56)).subarray(0, 8), 56);
    expect(await code(open(dst, v0, null))).toBe('corrupt');
    untouched();
  });

  it('damaged anywhere: header, a frame head, a payload byte, the last tag — with and without a password', async () => {
    for (const pw of ['pw', null]) {
      const { file, dst, untouched } = await phoneAndFile(pw);
      for (const at of [8, 50, HEADER_LENGTH + 2, HEADER_LENGTH + 30, Math.floor(file.length / 2), file.length - 3]) {
        const bad = file.slice();
        bad[at]! ^= 0x40;
        expect(await code(open(dst, bad, pw))).toMatch(/corrupt|wrong_password|not_backup/);
      }
      untouched();
    }
  });

  it('cut off, bytes appended, a frame dropped or swapped → corrupt', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    expect(await code(open(dst, file.slice(0, file.length - 40), null))).toBe('corrupt');
    expect(await code(open(dst, file.slice(0, HEADER_LENGTH + 3), null))).toBe('corrupt');
    const longer = new Uint8Array(file.length + 1);
    longer.set(file);
    expect(await code(open(dst, longer, null))).toBe('corrupt');
    // Split into frames and drop / swap two FILE frames: the index in every check catches it.
    const frames: [number, number][] = [];
    for (let at = HEADER_LENGTH; at < file.length; ) {
      const len = new DataView(file.buffer, file.byteOffset + at + 1, 4).getUint32(0, false);
      frames.push([at, at + FRAME_HEAD + len]);
      at += FRAME_HEAD + len;
    }
    const join = (list: [number, number][]) => {
      const parts = [file.subarray(0, HEADER_LENGTH), ...list.map(([a, b]) => file.subarray(a, b))];
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) out.set(p, (o += p.length) - p.length);
      return out;
    };
    expect(join(frames)).toEqual(file);
    const swapped = [...frames];
    [swapped[3], swapped[4]] = [swapped[4]!, swapped[3]!];
    expect(await code(open(dst, join(swapped), null))).toBe('corrupt');
    expect(await code(open(dst, join(frames.filter((_, i) => i !== 5)), null))).toBe('corrupt');
    untouched();
  });

  it('an oversized frame is refused before it is read (a crafted file can’t make us allocate GBs)', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    const bad = file.slice();
    new DataView(bad.buffer).setUint32(HEADER_LENGTH + 1, 0x7fffffff, false);
    expect(await code(open(dst, bad, null))).toBe('corrupt');
    untouched();
  });

  /** A valid stream (right checks) with a chosen app id / schema. */
  async function streamAs(as: { app?: string; schema?: number }) {
    const out = memOutputs(0);
    const o = out.output('x');
    await writeBackupStream({
      sink: o.sink,
      header: writeHeader(null, testRng),
      key: null,
      manifest: { createdAt: 'x', appVersion: null, counts: { notes: 0, files: 0 }, files: [] },
      data: bytes('{"notes":[],"settings":[]}'),
      openFile: () => memSource(new Uint8Array(0)),
      as,
    });
    return out.store.get(o.uri)!;
  }

  it('made by a newer app (envelope version, or database schema)', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    const v2 = file.slice();
    v2[6] = FORMAT_VERSION + 1;
    v2.set(sha256(v2.subarray(0, 56)).subarray(0, 8), 56);
    expect(await code(open(dst, v2, null))).toBe('newer_version');
    expect(await code(open(dst, await streamAs({ schema: SCHEMA_VERSION + 1 }), null))).toBe('newer_version');
    expect(await code(open(dst, await streamAs({}), null))).toBe('no error');
    discardOpened(dst.backup);
    untouched();
  });

  it('another app’s stream (valid checks, wrong app id) → not_backup', async () => {
    const { dst, untouched } = await phoneAndFile(null);
    expect(await code(open(dst, await streamAs({ app: 'otherapp' }), null))).toBe('not_backup');
    untouched();
  });

  it('rows that fail on restore roll back; files go back; staging removed', async () => {
    const { dst, untouched } = await phoneAndFile(null);
    const out = memOutputs(0);
    const o = out.output('x');
    await writeBackupStream({
      sink: o.sink,
      header: writeHeader(null, testRng),
      key: null,
      manifest: { createdAt: '2026-12-01T00:00:00Z', appVersion: null, counts: { notes: 1, files: 1 }, files: [{ path: 'photos/x.jpg', size: 1 }] },
      // A row ROW_RULES refuses: a photo path outside the app's folders.
      data: bytes(JSON.stringify({ notes: [{ id: 1, title: 'x', body: '', amountCents: null, date: '2026-12-01', photoPath: '../../secret.db', createdAt: 'x', updatedAt: 'x' }], settings: [] })),
      openFile: () => memSource(bytes('x')),
    });
    const opened = await open(dst, out.store.get(o.uri)!, null);
    expect(await code(restoreBackup(dst.backup, opened))).toBe('corrupt');
    untouched();
  });

  it('not enough space: refused before anything is written', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    dst.deps.files.free = 1000;
    expect(await code(open(dst, file, null))).toBe('no_space');
    expect(await code(buildBackup(dst.backup, memOutputs(0).output, { password: null }))).toBe('no_space');
    untouched();
  });

  it('a failing staging write cleans its staging', async () => {
    const { file, dst, untouched } = await phoneAndFile(null);
    dst.backup.files.failWrites = true;
    expect(await code(open(dst, file, null))).toMatch(/other: disk/);
    untouched();
  });

  it('a path escaping the app folders is refused (writer and reader)', async () => {
    const out = memOutputs(0);
    await expect(
      writeBackupStream({
        sink: out.output('x').sink,
        header: writeHeader(null, testRng),
        key: null,
        manifest: { createdAt: 'x', appVersion: null, counts: { notes: 0, files: 1 }, files: [{ path: '../starter.db', size: 1 }] },
        data: bytes('{}'),
        openFile: () => memSource(bytes('x')),
      }),
    ).rejects.toThrow();
  });
});

describe('backup screen actions', () => {
  function env(p: Phone, over: Partial<Parameters<typeof makeBackupActions>[0]> = {}) {
    const folder = makeFakeFolder();
    const shared: string[] = [];
    const out = memOutputs(0);
    const actions = makeBackupActions({
      ...p.backup,
      pickFolder: async () => folder,
      pickAutoFolder: async () => null,
      folder: () => {
        throw new Error('no weekly folder in these tests');
      },
      pickFile: async () => null,
      openInput: out.openInput,
      output: out.output,
      share: async (uri) => (shared.push(uri), true),
      ...over,
    });
    return { actions, folder, shared, out };
  }

  it('to a folder: copied in, cache file removed, Last backup recorded', async () => {
    const p = await phoneWithSample();
    const { actions, folder, out } = env(p);
    const r = await actions.backUpToFolder({ password: null });
    expect(r.where).toBe('folder');
    expect([...folder.files.keys()]).toEqual(['Starter-backup-2026-12-15-1000.starterbackup']);
    expect(out.store.size).toBe(0);
    const s = getSettings(p.deps.db);
    if (r.where !== 'folder') throw new Error(r.where);
    expect(s.lastBackupAt).toBe(r.made.createdAt);
    expect(s.lastBackupBytes).toBe(folder.files.get(r.made.fileName)!.length);
  });

  it('twice in the same minute into the same folder, the second with a password: both files stay, each opens', async () => {
    const p = await phoneWithSample();
    const { actions, folder } = env(p);
    const a = await actions.backUpToFolder({ password: null });
    const first = folder.files.get('Starter-backup-2026-12-15-1000.starterbackup')!;
    const b = await actions.backUpToFolder({ password: 'pw' });
    expect([a, b].map((r) => r.where === 'folder' && r.savedAs)).toEqual(['Starter-backup-2026-12-15-1000.starterbackup', 'Starter-backup-2026-12-15-1000 (2).starterbackup']);
    expect(folder.files.get('Starter-backup-2026-12-15-1000.starterbackup')).toBe(first);
    expect(await inspectBackup(memSource(folder.files.get('Starter-backup-2026-12-15-1000 (2).starterbackup')!))).toEqual({ needsPassword: true });
    folder.files.delete('Starter-backup-2026-12-15-1000 (2).starterbackup');
    for (const file of folder.files.values()) expect(await inspectBackup(memSource(file))).toEqual({ needsPassword: false });
  });

  it('folder picker cancelled → nothing made, nothing recorded', async () => {
    const p = await phoneWithSample();
    const { actions, out } = env(p, { pickFolder: async () => null });
    expect(await actions.backUpToFolder({ password: null })).toEqual({ where: 'cancelled' });
    expect(out.store.size).toBe(0);
    expect(getSettings(p.deps.db).lastBackupAt).toBe('2026-12-01T09:00:00.000+07:00');
  });

  it('share: recorded only after the user confirms it was saved', async () => {
    const p = await phoneWithSample();
    const { actions, shared } = env(p);
    const r = await actions.backUpAndShare({ password: 'pw' });
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatch(/Starter-backup-2026-12-15-1000\.starterbackup$/);
    expect(getSettings(p.deps.db).lastBackupAt).toBe('2026-12-01T09:00:00.000+07:00');
    if (r.where !== 'shared') throw new Error(r.where);
    actions.confirmShared(r.made);
    expect(getSettings(p.deps.db).lastBackupAt).toBe(r.made.createdAt);
    expect((await env(p, { share: async () => false }).actions.backUpAndShare({ password: null })).where).toBe('not_shared');
  });

  it('restore flow: pick → needs password? → open (staged) → replace; cancel removes staging', async () => {
    const src = await phoneWithSample();
    const { file } = await make(src, { password: 'pw' });
    const dst = emptyPhone();
    const inputs = memOutputs(0);
    inputs.store.set('file:///picked.starterbackup', file);
    const { actions } = env(dst, { pickFile: async () => ({ uri: 'file:///picked.starterbackup', size: file.length, name: '../My\u202e backup.starterbackup' }), openInput: inputs.openInput });
    const picked = await actions.pickRestoreFile();
    expect(picked?.needsPassword).toBe(true);
    expect(picked).toMatchObject({ uri: 'file:///picked.starterbackup', name: 'My backup.starterbackup' });
    const opened = await actions.open(picked!, 'pw');
    expect([...dst.deps.files.files.keys()].every((k) => k.startsWith('restore-staging/'))).toBe(true);
    actions.cancelRestore();
    expect(dst.deps.files.files.size).toBe(0);
    await actions.restore(await actions.open(picked!, 'pw'));
    expect(listNotes(dst.deps.db)).toHaveLength(5);
    expect(opened.counts.notes).toBe(5);
    expect(await env(dst).actions.pickRestoreFile()).toBeNull();
  });

  it('B4-44: a restore that fails on a full phone says "not enough storage", not "something went wrong"; nothing changed', async () => {
    const src = await phoneWithSample();
    const { file } = await make(src, { password: null });
    const dst = await phoneWithSample();
    const before = JSON.stringify(dumpPhoneRows(dst.deps.db));
    const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'other');
    // the picker's cache copy fails (13 MB free, a bigger backup)
    dst.deps.files.free = 13 * 1024 * 1024;
    const copyFails = env(dst, { pickFile: () => Promise.reject(new Error('copy failed')) }).actions;
    expect(await code(copyFails.pickRestoreFile())).toBe('no_space');
    // …or says so itself, with room to spare
    dst.deps.files.free = 10_000 * 1024 * 1024;
    const enospc = env(dst, { pickFile: () => Promise.reject(new Error('write failed: ENOSPC (No space left on device)')) }).actions;
    expect(await code(enospc.pickRestoreFile())).toBe('no_space');
    // other failures with room to spare stay what they are
    const other = env(dst, { pickFile: () => Promise.reject(new Error('provider gone')) }).actions;
    expect(await code(other.pickRestoreFile())).toBe('other');
    // the database full while replacing: no_space (was "corrupt"), old data kept
    const inputs = memOutputs(0);
    inputs.store.set('file:///picked.starterbackup', file);
    const { actions } = env(dst, { pickFile: async () => ({ uri: 'file:///picked.starterbackup', size: file.length }), openInput: inputs.openInput });
    const opened = await actions.open((await actions.pickRestoreFile())!, null);
    const spy = jest.spyOn(dataRepo, 'replaceAllDataJson').mockRejectedValueOnce(new Error('SQLITE_FULL: database or disk is full'));
    expect(await code(actions.restore(opened))).toBe('no_space');
    spy.mockRestore();
    expect(JSON.stringify(dumpPhoneRows(dst.deps.db))).toBe(before);
  });

  it('a folder write that fails removes the cache file and records nothing', async () => {
    const p = await phoneWithSample();
    const failing: PickedFolder = { write: async () => Promise.reject(new Error('provider gone')) };
    const { actions, out } = env(p, { pickFolder: async () => failing });
    await expect(actions.backUpToFolder({ password: null })).rejects.toThrow('provider gone');
    expect(out.store.size).toBe(0);
    expect(getSettings(p.deps.db).lastBackupAt).toBe('2026-12-01T09:00:00.000+07:00');
  });
});

describe('"Last backup" with a clock that went back (A010 B-02)', () => {
  it('a future time shows as today, never a future day; bad values = Never', () => {
    const now = new Date('2026-12-08T10:00:00');
    expect(lastBackupDay('2026-12-03T09:00:00.000+07:00', now)).toBe('2026-12-03');
    expect(lastBackupDay('2027-06-01T09:00:00.000Z', now)).toBe('2026-12-08');
    expect(lastBackupDay(null, now)).toBeNull();
    expect(lastBackupDay('garbage', now)).toBeNull();
    expect(clampToNow('2030-01-01T00:00:00Z', now)).toBe(now.toISOString());
  });

  it('restoring a file "from the future" does not set Last backup in the future', async () => {
    const src = await phoneWithSample();
    src.deps.clock.set('2027-03-01T10:00:00');
    const { file } = await make(src, { password: null });
    const dst = emptyPhone('2026-12-16T08:00:00');
    await restoreBackup(dst.backup, await open(dst, file, null));
    expect(new Date(getSettings(dst.deps.db).lastBackupAt!).getTime()).toBeLessThanOrEqual(new Date('2026-12-16T08:00:00').getTime());
  });
});

describe('format basics', () => {
  it('magic, version 1, file name (date + hour-minute), app id, prune pattern', () => {
    expect(new TextDecoder().decode(MAGIC)).toBe('STRBAK');
    expect(FORMAT_VERSION).toBe(1);
    expect(backupFileName(new Date(2026, 11, 3, 23, 5))).toBe('Starter-backup-2026-12-03-2305.starterbackup');
    expect(APP_ID).toBe('starter');
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
    expect(estimateBackup({ size: () => 0, dirSize: () => 0 }).bytes).toBeGreaterThan(0);
    for (const ok of ['Starter-backup-2026-12-03-2305.starterbackup', 'Starter-backup-2026-12-03-2305 (2).starterbackup']) expect(BACKUP_NAME_PATTERN.test(ok)).toBe(true);
    for (const no of ['holiday.jpg', 'Starter-backup-2026-12-03.starterbackup', 'Other-backup-2026-12-03-2305.starterbackup', 'Starter-backup-2026-12-03-2305.starterbackup.txt']) expect(BACKUP_NAME_PATTERN.test(no)).toBe(false);
  });
});
