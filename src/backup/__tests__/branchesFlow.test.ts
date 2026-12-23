/** @jest-environment node */
/**
 * White-box branch tests for the backup flow: actions.ts (buttons), service.ts, recovery.ts, kdf.ts, pickedName.ts and the
 * phone binding index.ts (loaded in isolation with its native parts mocked). Each case checks the outcome the user would
 * see (BackupError code, "Last backup", the phone's data untouched), not only that a line ran.
 */
import { pbkdf2Sync } from 'crypto';

import * as dataRepo from '@/db/repos/data';
import { dumpAll } from '@/db/repos/data';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { makeTestDeps, type TestDeps } from '@/db/services/testing/fakes';

import { makeBackupActions, type BackupEnv } from '../actions';
import type { FolderPort } from '../auto';
import { DEVICE_KEYS, getDeviceValue, setDeviceValue } from '../deviceStore';
import { BACKUP_KDF, BackupError, writeHeader } from '../format';
import { SELF_CHECK_VECTORS, installPbkdf2, jsPbkdf2, kdfStatus, makePbkdf2, resetPbkdf2, type NativePbkdf2, type Pbkdf2 } from '../kdf';
import { shownFileName } from '../pickedName';
import { recoverInterruptedRestore } from '../recovery';
import { RESTORE_JOURNAL, RESTORE_OLD, RESTORE_STAGING, backupFilePaths, buildBackup, openBackup, restoreBackup, type BackupDeps } from '../service';
import { writeBackupStream } from '../stream';
import { backupFilesOf, bytes, memOutputs, memSource, testRng, type FakeBackupFiles } from '../testing/fakes';
import { nodeNativeCodec } from '../testing/nodeCodec';

const KDF = 1000;

afterEach(() => {
  resetPbkdf2();
  jest.restoreAllMocks();
});

type Phone = { deps: TestDeps; backup: BackupDeps & { files: FakeBackupFiles }; tables: string[][] };

function phone(now = '2026-12-23T10:00:00'): Phone {
  const deps = makeTestDeps({ now });
  deps.files.delayMs = 0;
  const tables: string[][] = [];
  return {
    deps,
    tables,
    backup: { db: deps.db, files: backupFilesOf(deps.files), rng: testRng, now: () => deps.clock.now(), kdfIterations: KDF, appVersion: '1.0.0', tablesChanged: (t) => tables.push([...t]) },
  };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof BackupError ? `${e.code}:${e.message}` : `other:${String((e as Error)?.message ?? e)}`;
  }
  return 'ok';
}

/** A weekly folder that keeps what is written into it. */
function fakePort(): FolderPort & { names: string[] } {
  const names: string[] = [];
  return {
    names,
    list: async () => [...names],
    write: async (name) => (names.push(name), name),
    remove: async (name) => void names.splice(names.indexOf(name), 1),
  };
}

function actionsFor(p: Phone, over: Partial<BackupEnv> = {}) {
  const out = memOutputs(0);
  const port = fakePort();
  const logs: string[] = [];
  const env: BackupEnv = {
    ...p.backup,
    pickFolder: async () => null,
    pickAutoFolder: async () => ({ uri: 'content://tree/weekly', label: 'Weekly (Drive)' }),
    folder: () => port,
    pickFile: async () => null,
    openInput: out.openInput,
    output: out.output,
    share: async () => true,
    log: (l) => logs.push(l),
    ...over,
  };
  return { actions: makeBackupActions(env), out, port, logs, env };
}

// ---------------------------------------------------------------- actions.ts

describe('actions spaceAware (B4-44): which failures become no_space', () => {
  it('a BackupError goes through unchanged, whatever the free space', async () => {
    const p = phone();
    p.deps.files.free = 0;
    const { actions } = actionsFor(p, { pickFile: () => Promise.reject(new BackupError('corrupt', 'picker')) });
    expect(await codeOf(actions.pickRestoreFile())).toBe('corrupt:picker');
  });

  it('a plain Error saying ENOSPC → no_space with its message, even with plenty of room', async () => {
    const { actions } = actionsFor(phone(), { pickFile: () => Promise.reject(new Error('copy failed: ENOSPC')) });
    expect(await codeOf(actions.pickRestoreFile())).toBe('no_space:copy failed: ENOSPC');
  });

  it('a plain Error on a phone with room → thrown as it is (not no_space)', async () => {
    const { actions } = actionsFor(phone(), { pickFile: () => Promise.reject(new Error('picker crashed')) });
    expect(await codeOf(actions.pickRestoreFile())).toBe('other:picker crashed');
  });

  it('a non-Error (bare string) on a full phone → no_space whose message is the string itself (?? e side)', async () => {
    const p = phone();
    p.deps.files.free = 1;
    const { actions } = actionsFor(p, { pickFile: () => Promise.reject('picker said no') });
    expect(await codeOf(actions.pickRestoreFile())).toBe('no_space:picker said no');
  });

  it('a non-Error null on a full phone → no_space "null"', async () => {
    const p = phone();
    p.deps.files.free = 1;
    const { actions } = actionsFor(p, { pickFile: () => Promise.reject(null) });
    expect(await codeOf(actions.pickRestoreFile())).toBe('no_space:null');
  });

  it('freeBytes() itself throws → judged by the error alone: plain → thrown as is; "disk is full" → no_space', async () => {
    const p = phone();
    p.backup.files.freeBytes = () => {
      throw new Error('statfs failed');
    };
    const a = actionsFor(p, { pickFile: () => Promise.reject(new Error('picker crashed')) });
    expect(await codeOf(a.actions.pickRestoreFile())).toBe('other:picker crashed');
    const b = actionsFor(p, { pickFile: () => Promise.reject(new Error('database or disk is full')) });
    expect(await codeOf(b.actions.pickRestoreFile())).toBe('no_space:database or disk is full');
  });

  it('open: free space below the file size + margin turns a plain failure into no_space', async () => {
    const p = phone();
    p.deps.files.free = 10 * 1024 * 1024; // < 1 MB file + 20 MB margin
    const { actions } = actionsFor(p, {
      openInput: () => {
        throw new Error('cache copy vanished');
      },
    });
    expect(await codeOf(actions.open({ uri: 'x', size: 1024 * 1024 }, null))).toBe('no_space:cache copy vanished');
  });
});

describe('actions: cancelled / declined sides', () => {
  it('pickRestoreFile cancelled → null; picked → shown name + needsPassword', async () => {
    const p = phone();
    const { actions, out } = actionsFor(p);
    expect(await actions.pickRestoreFile()).toBeNull();

    const made = await buildBackup(p.backup, out.output, { password: 'pw' });
    const withName = actionsFor(p, { pickFile: async () => ({ uri: made.uri, size: made.size, name: 'Download/\u202eStarter-backup.starterbackup' }), openInput: out.openInput });
    expect(await withName.actions.pickRestoreFile()).toEqual({ uri: made.uri, size: made.size, name: 'Starter-backup.starterbackup', needsPassword: true });
    const noName = actionsFor(p, { pickFile: async () => ({ uri: made.uri, size: made.size }), openInput: out.openInput });
    expect((await noName.actions.pickRestoreFile())!.name).toBeUndefined();
  });

  it('backUpToFolder cancelled → nothing made, "Last backup" unchanged', async () => {
    const p = phone();
    const { actions, out } = actionsFor(p);
    expect(await actions.backUpToFolder({ password: null })).toEqual({ where: 'cancelled' });
    expect(out.store.size).toBe(0);
    expect(getSettings(p.deps.db).lastBackupAt).toBeNull();
  });

  it('backUpAndShare: no share sheet → not_shared, cache file removed; title defaults to the file name, or the given one', async () => {
    const p = phone();
    const titles: string[] = [];
    const none = actionsFor(p, { share: async (_u, t) => (titles.push(t), false) });
    expect(await none.actions.backUpAndShare({ password: null })).toEqual({ where: 'not_shared' });
    expect(none.out.store.size).toBe(0);
    const yes = actionsFor(p, { share: async (_u, t) => (titles.push(t), true) });
    const r = await yes.actions.backUpAndShare({ password: null, dialogTitle: 'Save your backup' });
    expect(r.where).toBe('shared');
    expect(titles).toEqual(['Starter-backup-2026-12-23-1000.starterbackup', 'Save your backup']);
    expect(getSettings(p.deps.db).lastBackupAt).toBeNull(); // only confirmShared records it
  });

  it('the log line says "(password)" only for a password backup / read; no log function → no crash', async () => {
    const p = phone();
    const { actions, logs, out } = actionsFor(p, { share: async () => true });
    await actions.backUpAndShare({ password: 'pw' });
    await actions.backUpAndShare({ password: null });
    expect(logs[0]).toMatch(/^backup made \(password\): /);
    expect(logs[1]).toMatch(/^backup made: /);
    const [encUri, plainUri] = [...out.store.keys()];
    await actions.open({ uri: encUri!, size: out.store.get(encUri!)!.length }, 'pw');
    actions.cancelRestore();
    await actions.open({ uri: plainUri!, size: out.store.get(plainUri!)!.length }, null);
    actions.cancelRestore();
    expect(logs[2]).toMatch(/^backup read \(password\): /);
    expect(logs[3]).toMatch(/^backup read: /);

    const silent = actionsFor(p, { log: undefined, share: async () => true });
    expect((await silent.actions.backUpAndShare({ password: null })).where).toBe('shared');
  });
});

describe('actions weekly backup (A010)', () => {
  it('turnOnWeekly cancelled → false, nothing stored', async () => {
    const p = phone();
    const { actions } = actionsFor(p, { pickAutoFolder: async () => null });
    expect(await actions.turnOnWeekly('pw')).toBe(false);
    expect(getDeviceValue(p.deps.db, DEVICE_KEYS.autoBackup)).toBeNull();
    expect(p.tables).toEqual([]);
  });

  it('turnOnWeekly with a password → key stored, one backup made at once; without → no key', async () => {
    const p = phone();
    const a = actionsFor(p);
    expect(await a.actions.turnOnWeekly('pw')).toBe(true);
    expect(getDeviceValue(p.deps.db, DEVICE_KEYS.backupKey)).toMatch(/"iterations":1000/);
    expect(a.port.names).toEqual(['Starter-backup-weekly-2026-12-23-1000.starterbackup']);
    expect(a.actions.weeklyStatus()).toEqual({ mode: 'weekly', folderLabel: 'Weekly (Drive)', failedAt: null, hasPassword: true });

    const q = phone();
    const b = actionsFor(q);
    expect(await b.actions.turnOnWeekly(null)).toBe(true);
    expect(getDeviceValue(q.deps.db, DEVICE_KEYS.backupKey)).toBeNull();
    expect(b.actions.weeklyStatus().hasPassword).toBe(false);
  });

  it('turnOnWeekly without kdfIterations uses the BACKUP_KDF cost', async () => {
    const p = phone();
    const seen: number[] = [];
    installPbkdf2(async (_pw, _s, it, len) => (seen.push(it), new Uint8Array(len)));
    const { actions } = actionsFor(p, { kdfIterations: undefined });
    await actions.turnOnWeekly('pw');
    expect(seen[0]).toBe(BACKUP_KDF.iterations);
  });

  it('chooseFolderAgain: cancelled → false, folder kept; picked → new folder, failure cleared', async () => {
    const p = phone();
    updateSettings(p.deps.db, { backupFolderUri: 'content://old' });
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-20T00:00:00.000Z');
    const cancel = actionsFor(p, { pickAutoFolder: async () => null });
    expect(await cancel.actions.chooseFolderAgain()).toBe(false);
    expect(getSettings(p.deps.db).backupFolderUri).toBe('content://old');
    expect(getDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt)).not.toBeNull();
    expect(p.tables).toEqual([]);

    const pick = actionsFor(p);
    expect(await pick.actions.chooseFolderAgain()).toBe(true);
    expect(getSettings(p.deps.db).backupFolderUri).toBe('content://tree/weekly');
    expect(getDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt)).toBeNull();
    expect(p.tables).toEqual([['settings']]);
  });

  it('runAutoIfDue: off / not_due → no change event; done → one; a throwing run → "failed" + event', async () => {
    const p = phone();
    const a = actionsFor(p);
    expect(await a.actions.runAutoIfDue()).toBe('off');
    expect(p.tables).toEqual([]);

    await a.actions.turnOnWeekly(null); // made a backup just now
    p.tables.length = 0;
    expect(await a.actions.runAutoIfDue()).toBe('not_due');
    expect(p.tables).toEqual([]);

    p.deps.clock.set('2026-12-31T10:00:00');
    expect(await a.actions.runAutoIfDue()).toBe('done');
    expect(p.tables).toEqual([['settings']]);

    const broken = actionsFor(p, {
      now: () => {
        throw new Error('clock broke'); // runAutoBackup rejects before its own try
      },
    });
    p.tables.length = 0;
    expect(await broken.actions.runAutoIfDue()).toBe('failed');
    expect(p.tables).toEqual([['settings']]);
  });

  it('B-07: runAutoIfDue at start-up and on return at the same time share ONE run (never two weekly backups)', async () => {
    const p = phone();
    const a = actionsFor(p);
    await a.actions.turnOnWeekly(null);
    p.deps.clock.set('2026-12-31T10:00:00');
    p.tables.length = 0;
    const first = a.actions.runAutoIfDue();
    const second = a.actions.runAutoIfDue();
    expect(second).toBe(first);
    expect(await Promise.all([first, second])).toEqual(['done', 'done']);
    expect(p.tables).toEqual([['settings']]);
    expect(await a.actions.runAutoIfDue()).toBe('not_due'); // a later call is a new run
  });

  it('B-08: the run on the LOST folder (app back from the folder picker) ends after "Choose it again": the new folder gets its own run, the red line goes', async () => {
    const p = phone();
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const good = fakePort();
    const a = actionsFor(p, {
      pickAutoFolder: async () => ({ uri: 'content://tree/new', label: 'New' }),
      folder: (uri) =>
        uri === 'content://tree/new'
          ? good
          : { list: async () => [], remove: async () => {}, write: async () => { await gate; throw new Error('folder gone'); } },
    });
    updateSettings(p.deps.db, { backupFolderUri: 'content://tree/lost' });
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackup, 'weekly');
    setDeviceValue(p.deps.db, DEVICE_KEYS.autoBackupFailedAt, '2026-12-20T00:00:00.000Z');
    const onLost = a.actions.runAutoIfDue(); // AppState → active on the way back from the picker
    await Promise.resolve();
    expect(await a.actions.chooseFolderAgain()).toBe(true);
    const onNew = a.actions.runAutoIfDue(); // the screen, right after
    expect(onNew).not.toBe(onLost);
    release();
    expect(await onLost).toBe('failed');
    expect(await onNew).toBe('done');
    expect(good.names).toHaveLength(1);
    expect(a.actions.weeklyStatus().failedAt).toBeNull();
  });

  it('B-20: turning on, and the app coming back from the folder picker at the same time → ONE backup, no red line', async () => {
    const p = phone();
    const a = actionsFor(p);
    const on = a.actions.turnOnWeekly(null);
    await Promise.resolve();
    const back = a.actions.runAutoIfDue(); // AppState → active while turnOnWeekly is under way
    expect(await on).toBe(true);
    await back;
    expect(a.port.names).toHaveLength(1);
    expect(a.actions.weeklyStatus().failedAt).toBeNull();
    expect(await a.actions.runAutoIfDue()).toBe('not_due');
    expect(a.port.names).toHaveLength(1);
  });

  it('B-20: a due run already under way for the same folder IS the turn-on backup (not a second file)', async () => {
    const p = phone();
    const a = actionsFor(p);
    await a.actions.turnOnWeekly(null);
    p.deps.clock.set('2026-12-31T10:00:00'); // due again
    const due = a.actions.runAutoIfDue();
    const again = await a.actions.turnOnWeekly(null); // same folder picked again meanwhile
    expect([await due, again]).toEqual(['done', true]);
    expect(a.port.names).toHaveLength(2); // the first week + this one, not three
  });

  it('turnOffWeekly forgets mode, key and failure', async () => {
    const p = phone();
    const a = actionsFor(p);
    await a.actions.turnOnWeekly('pw');
    a.actions.turnOffWeekly();
    expect(a.actions.weeklyStatus()).toMatchObject({ mode: 'off', failedAt: null, hasPassword: false });
  });
});

// ---------------------------------------------------------------- service.ts

describe('service branches', () => {
  it('backupFilePaths: default (nothing deleted) lists every file; deleted ones left out', () => {
    const p = phone();
    p.deps.files.files.set('photos/a.jpg', bytes('a'));
    p.deps.files.files.set('photos/b.jpg', bytes('b'));
    expect(backupFilePaths(p.backup.files).sort()).toEqual(['photos/a.jpg', 'photos/b.jpg']);
    expect(backupFilePaths(p.backup.files, ['photos/a.jpg'])).toEqual(['photos/b.jpg']);
  });

  it('buildBackup: the stream fails mid-way → partial file discarded, error passed on', async () => {
    const p = phone();
    const out = memOutputs(0);
    const huge = { ...p.backup, appVersion: 'v'.repeat(1024 * 1024 + 1) }; // manifest over 1 MiB
    expect(await codeOf(buildBackup(huge, out.output, { password: null }))).toBe('other:backup manifest too large');
    expect(out.store.size).toBe(0);
  });

  it('buildBackup without now / appVersion / kdfIterations: today, appVersion null, BACKUP_KDF cost', async () => {
    const p = phone();
    const seen: number[] = [];
    installPbkdf2(async (_pw, _s, it, len) => (seen.push(it), new Uint8Array(len)));
    const out = memOutputs(0);
    const { now: _n, appVersion: _a, kdfIterations: _k, ...bare } = p.backup;
    const made = await buildBackup(bare, out.output, { password: 'pw' });
    expect(seen).toEqual([BACKUP_KDF.iterations]);
    expect(made.encrypted).toBe(true);
    expect(made.createdAt.slice(0, 4)).toBe(String(new Date().getFullYear()));
    const opened = await openBackup(p.backup, memSource(out.store.get(made.uri)!), 'pw');
    expect(opened.manifest.appVersion).toBeNull();
  });

  it('openBackup: a well-formed file whose data.json is not a dump → corrupt "dump", staging removed, phone untouched', async () => {
    const p = phone();
    p.deps.files.files.set('photos/mine.jpg', bytes('mine'));
    const before = dumpAll(p.deps.db);
    const chunks: Uint8Array[] = [];
    await writeBackupStream({
      sink: { write: async (b) => void chunks.push(b.slice()), close: () => {} },
      header: writeHeader(null, testRng),
      key: null,
      manifest: { createdAt: '2026-12-01T10:00:00', appVersion: null, counts: { files: 1 }, files: [{ path: 'photos/x.jpg', size: 3 }] },
      data: bytes('[1,2,3]'),
      openFile: () => memSource(bytes('xyz')),
    });
    const file = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    chunks.reduce((o, c) => (file.set(c, o), o + c.length), 0);
    expect(await codeOf(openBackup(p.backup, memSource(file), null))).toBe('corrupt:dump');
    expect(p.backup.files.list(RESTORE_STAGING)).toEqual([]);
    expect(dumpAll(p.deps.db)).toEqual(before);
    expect(p.deps.files.files.get('photos/mine.jpg')).toEqual(bytes('mine'));
  });

  it('restoreBackup: "Last backup" becomes the file date only when that is newer (kept when the phone backed up later)', async () => {
    const src = phone('2026-12-10T09:00:00');
    const out = memOutputs(0);
    const made = await buildBackup(src.backup, out.output, { password: null });
    const file = out.store.get(made.uri)!;

    const later = phone();
    updateSettings(later.deps.db, { lastBackupAt: '2026-12-20T08:00:00.000+07:00', lastBackupBytes: 999 });
    await restoreBackup(later.backup, await openBackup(later.backup, memSource(file), null));
    expect(getSettings(later.deps.db)).toMatchObject({ lastBackupAt: '2026-12-20T08:00:00.000+07:00', lastBackupBytes: 999 });

    const older = phone();
    updateSettings(older.deps.db, { lastBackupAt: '2026-12-01T08:00:00.000+07:00', lastBackupBytes: 1 });
    const { now: _n, ...noClock } = older.backup; // no clock: compared with the real now (the file is in the past)
    await restoreBackup(noClock, await openBackup(older.backup, memSource(file), null));
    expect(getSettings(older.deps.db)).toMatchObject({ lastBackupAt: made.createdAt, lastBackupBytes: file.length });
  });

  it.each([
    ['a bare string (no .message)', 'rows refused', 'corrupt:rows: rows refused'],
    ['a bare SQLITE_FULL string', 'SQLITE_FULL', 'no_space:rows: SQLITE_FULL'],
  ])('restoreBackup: the rows fail with %s → %s, old folders back', async (_, thrown, code) => {
    const src = phone();
    src.deps.files.files.set('photos/new.jpg', bytes('new'));
    const out = memOutputs(0);
    const made = await buildBackup(src.backup, out.output, { password: null });

    const dst = phone();
    dst.deps.files.files.set('photos/old.jpg', bytes('old'));
    const opened = await openBackup(dst.backup, memSource(out.store.get(made.uri)!), null);
    jest.spyOn(dataRepo, 'replaceAllDataJson').mockRejectedValueOnce(thrown);
    expect(await codeOf(restoreBackup(dst.backup, opened))).toBe(code);
    expect(dst.backup.files.list('photos')).toEqual(['photos/old.jpg']);
    expect(dst.tables).toEqual([[...dataRepo.TABLE_NAMES]]);
  });
});

// ---------------------------------------------------------------- recovery.ts

describe('recovery: journal missing / unreadable shape', () => {
  it('old folder left but NO journal (killed before it was written? swept by hand?) → rolled back from disk', async () => {
    const p = phone();
    p.deps.files.files.set(`${RESTORE_OLD}/photos/old.jpg`, bytes('old'));
    p.deps.files.files.set('photos/half.jpg', bytes('half'));
    expect(await recoverInterruptedRestore({ db: p.deps.db, files: p.backup.files })).toBe('rolled_back');
    expect(p.backup.files.list('photos')).toEqual(['photos/old.jpg']);
    expect(p.backup.files.list(RESTORE_OLD)).toEqual([]);
    expect(getSettings(p.deps.db).restoreId).toBeFalsy(); // no journal → no token to write
  });

  it.each([
    ['v 2', { v: 2, token: 't', roots: [] }],
    ['token not a string', { v: 1, token: 5, roots: [] }],
    ['roots not an array', { v: 1, token: 't', roots: {} }],
    ['JSON null', null],
  ])('journal of the wrong shape (%s) → treated as unreadable: roll back from disk', async (_, j) => {
    const p = phone();
    p.deps.files.files.set(RESTORE_JOURNAL, bytes(JSON.stringify(j)));
    p.deps.files.files.set(`${RESTORE_OLD}/photos/old.jpg`, bytes('old'));
    p.deps.files.files.set('photos/new.jpg', bytes('new'));
    updateSettings(p.deps.db, { restoreId: 't' }); // even a matching token is ignored: the journal is not trusted
    expect(await recoverInterruptedRestore({ db: p.deps.db, files: p.backup.files })).toBe('rolled_back');
    expect(p.backup.files.list('photos')).toEqual(['photos/old.jpg']);
    expect(p.backup.files.exists(RESTORE_JOURNAL)).toBe(false);
  });
});

// ---------------------------------------------------------------- kdf.ts

const nodePbkdf2 = (wrong?: (c: number) => string | undefined): NativePbkdf2 => ({
  async pbkdf2Sha256(pw, salt, c, len) {
    return wrong?.(c) ?? pbkdf2Sync(Buffer.from(pw, 'hex'), Buffer.from(salt, 'hex'), c, len, 'sha256').toString('hex');
  },
});

describe('kdf branches', () => {
  it('native throws a non-Error → status "throw:vector 0: <value>"', async () => {
    const k = makePbkdf2({ pbkdf2Sha256: () => Promise.reject('no bridge') });
    expect(await k.status()).toEqual({ engine: 'js', why: 'throw:vector 0: no bridge' });
    const e = makePbkdf2({ pbkdf2Sha256: () => Promise.reject(new Error('boom')) });
    expect(await e.status()).toEqual({ engine: 'js', why: 'throw:vector 0: boom' });
  });

  it('native passed, then answers a key of the wrong length → JS key for that call', async () => {
    const k = makePbkdf2(nodePbkdf2((c) => (c === 7 ? 'abcd' : undefined)));
    expect(await k.usesNative()).toBe(true);
    const pw = bytes('pw');
    const salt = bytes('salt-salt-salt-1');
    expect(await k(pw, salt, 7, 32)).toEqual(await jsPbkdf2(pw, salt, 7, 32));
  });

  it('native passed, right length → the native key (upper-case hex accepted)', async () => {
    const k = makePbkdf2(nodePbkdf2((c) => (c === 9 ? 'AB'.repeat(32) : undefined)));
    expect(await k(bytes('pw'), bytes('s'), 9, 32)).toEqual(new Uint8Array(32).fill(0xab));
  });

  it('a self-check vector answered wrongly / not as a string → JS, status names the vector', async () => {
    const wrong = makePbkdf2(nodePbkdf2((c) => (c === SELF_CHECK_VECTORS[1]!.iterations ? '00' : undefined)));
    expect(await wrong.status()).toEqual({ engine: 'js', why: 'vector 1' });
    const notString = makePbkdf2({ pbkdf2Sha256: async () => 42 as unknown as string });
    expect(await notString.status()).toEqual({ engine: 'js', why: 'vector 0' });
  });

  it('kdfStatus: JS → "not installed"; custom function → "custom pbkdf2"; makePbkdf2 → its own', async () => {
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'not installed' });
    const custom: Pbkdf2 = (p, s, c, l) => jsPbkdf2(p, s, c, l);
    installPbkdf2(custom);
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'custom pbkdf2' });
    installPbkdf2(makePbkdf2(nodePbkdf2()));
    expect(await kdfStatus()).toEqual({ engine: 'native' });
    installPbkdf2(makePbkdf2(null));
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'no module' });
  });
});

// ---------------------------------------------------------------- pickedName.ts

describe('shownFileName edges', () => {
  it('only separators / only hidden characters → undefined; a path → its last part', () => {
    expect(shownFileName('a/b/')).toBeUndefined();
    expect(shownFileName('\u200b\u202e')).toBeUndefined();
    expect(shownFileName('')).toBeUndefined();
    expect(shownFileName('C:\\Users\\x\\file.starterbackup')).toBe('file.starterbackup');
    expect(shownFileName(42)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- index.ts (the phone binding)

type IndexMod = typeof import('../index');

/** Loads index.ts in a fresh module registry with `crypto` as the native module and `expoConfig` as the app config. */
async function loadIndex(crypto: unknown, expoConfig: unknown) {
  const devLog = jest.fn();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  let env: Record<string, unknown> | undefined;
  let mod: IndexMod | undefined;
  jest.isolateModules(() => {
    jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig } }));
    jest.doMock('@/diag/devLog', () => ({ devLog }));
    jest.doMock('@/db', () => ({ db: { fake: true }, markTablesChanged: jest.fn(), suspendLiveUpdates: jest.fn(), useLive: (fn: () => unknown) => fn() }));
    jest.doMock('@/db/repos/settings', () => ({ getSetting: () => ({ files: ['photos/gone.jpg'] }), getSettings: () => ({ lastBackupAt: null, lastBackupBytes: null }) }));
    jest.doMock('@/db/services/native/expoFiles', () => ({ expoFileStore: { name: 'expoFileStore' } }));
    jest.doMock('../../../modules/starter-crypto', () => ({ StarterCrypto: crypto }));
    jest.doMock('../native', () => ({}));
    jest.doMock('../deviceStore', () => ({ autoBackupMode: () => 'weekly' }));
    jest.doMock('../service', () => ({ estimateBackup: (_f: unknown, deleted: unknown) => ({ bytes: 1, deleted }) }));
    jest.doMock('../actions', () => ({
      makeBackupActions: (e: Record<string, unknown>) => {
        env = e;
        return { weeklyStatus: () => ({ mode: 'weekly' }) };
      },
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh copy of index.ts per scenario
    mod = require('../index') as IndexMod;
  });
  const status = await mod!.backupEngineStatus();
  await new Promise((r) => setImmediate(r)); // the module's own .then(log) has run
  return { mod: mod!, env: env!, devLog, warn, status };
}

describe('index.ts: engine log line and app version', () => {
  const nativeAll = (): unknown => ({ ...nodeNativeCodec, ...nodePbkdf2() });

  it('native codec + native PBKDF2 → one devLog line "native · native", no warning; appVersion from the config', async () => {
    const { devLog, warn, status, env } = await loadIndex(nativeAll(), { version: '2.3.4' });
    expect(status).toEqual({ codec: { engine: 'native' }, pbkdf2: { engine: 'native' } });
    expect(devLog).toHaveBeenCalledWith('[backup] codec native · pbkdf2 native');
    expect(warn).not.toHaveBeenCalled();
    expect(env.appVersion).toBe('2.3.4');
  });

  it('no native module → a warning naming both JS paths; no version in the config → appVersion null', async () => {
    const { devLog, warn, env } = await loadIndex(null, undefined);
    expect(warn).toHaveBeenCalledWith('[backup] codec JS (no module) · pbkdf2 JS (no module) — backups will be slow');
    expect(devLog).not.toHaveBeenCalledWith(expect.stringContaining('[backup] codec'));
    expect(env.appVersion).toBeNull();
    const { env: env2 } = await loadIndex(null, { name: 'no version' });
    expect(env2.appVersion).toBeNull();
  });

  it('native codec but a PBKDF2 that fails its self-check → warning (the && second side)', async () => {
    const crypto = { ...nodeNativeCodec, pbkdf2Sha256: async () => '00' };
    const { warn } = await loadIndex(crypto, { version: '1' });
    expect(warn).toHaveBeenCalledWith('[backup] codec native · pbkdf2 JS (vector 0) — backups will be slow');
  });

  it('screen helpers: useBackupStatus, backupEstimate, useWeeklyStatus read through the bound db', async () => {
    const { mod, env } = await loadIndex(null, { version: '1' });
    expect(mod.useBackupStatus()).toEqual({ lastBackupDay: null, lastBackupBytes: null, weekly: true });
    expect(mod.backupEstimate()).toEqual({ bytes: 1, deleted: ['photos/gone.jpg'] });
    expect(mod.useWeeklyStatus()).toEqual({ mode: 'weekly' });
    expect(env.log).toEqual(expect.any(Function));
    (env.log as (l: string) => void)('x');
  });
});
