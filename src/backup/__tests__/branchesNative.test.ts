/** @jest-environment node */
/**
 * White-box branches of the phone glue src/backup/native.ts, over an in-memory expo-file-system 58
 * (src/db/services/testing/expoFsFake.ts), a scripted document picker, and the optional native modules switched on / off.
 * Each test names the branch it takes (native.ts:line, which side) and what the app must do there.
 * folderWrite.test.ts covers writeInto (the copy into a picked folder) on its own fake.
 */
import { BackupError } from '../format';
import {
  cacheOutput,
  documentNames,
  expoBackupFiles,
  folderPort,
  nativeRng,
  openInput,
  pickAutoFolder,
  pickBackupFile,
  pickBackupFolder,
  shareBackupFile,
} from '../native';
import { BACKUP_MIME } from '../service';
import { memSource } from '../testing/fakes';
import { CACHE, DOC, docUri, fsState, putDir, putFile, resetFs } from '../../db/services/testing/expoFsFake';

const mockPlatform = { OS: 'android' };
const mockMods: { android: { displayName: jest.Mock } | null; ios: { makeBookmark: jest.Mock; list: jest.Mock } | null } = { android: null, ios: null };
const mockPicker = jest.fn();
const mockShare = jest.fn();

jest.mock('expo-file-system', () => jest.requireActual('../../db/services/testing/expoFsFake').expoFsModule);
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...a: unknown[]) => mockPicker(...a) }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('../shareNative', () => ({ shareFile: (...a: unknown[]) => mockShare(...a) }));
jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatform.OS;
    },
  },
}));
jest.mock('../../../modules/android-folders', () => ({
  get AndroidFolders() {
    return mockMods.android;
  },
}));
jest.mock('../../../modules/ios-files', () => ({
  get IosFiles() {
    return mockMods.ios;
  },
}));

const PHONE = 'content://com.android.externalstorage.documents/tree/primary%3ABackups';
const DRIVE = 'content://com.google.android.apps.docs.storage/tree/acc%3D6%3Bdoc%3D1';
const bytesOf = (uri: string) => [...(fsState.files.get(uri) ?? [])];
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof BackupError ? e.code : String(e);
  }
  return 'resolved';
};

beforeEach(() => {
  resetFs();
  mockPlatform.OS = 'android';
  mockMods.android = null;
  mockMods.ios = null;
  mockPicker.mockReset();
  mockShare.mockReset();
});

describe('small wiring', () => {
  it('nativeRng: the OS generator (expo-crypto), n bytes', () => {
    expect([...nativeRng(3)]).toEqual([7, 7, 7]);
  });

  it('documentNames: one listing of the document folder, folders included', () => {
    putFile(docUri('app.db'));
    putDir(docUri('photos'));
    expect(documentNames().sort()).toEqual(['app.db', 'photos']);
  });

  it('shareBackupFile: the share sheet with the backup MIME type and the title', async () => {
    mockShare.mockResolvedValue(true);
    expect(await shareBackupFile('file:///x.starterbackup', 'Save backup')).toBe(true);
    expect(mockShare).toHaveBeenCalledWith('file:///x.starterbackup', { mimeType: BACKUP_MIME, dialogTitle: 'Save backup' });
  });

  it('list / dirSize / freeBytes come from the phone (dirs.ts, Paths.availableDiskSpace)', () => {
    putFile(docUri('photos/a.jpg'), [1, 2]);
    putDir(docUri('photos'));
    fsState.free = 1234;
    expect(expoBackupFiles.list('photos')).toEqual(['photos/a.jpg']);
    expect(expoBackupFiles.dirSize('photos')).toBe(2);
    expect(expoBackupFiles.freeBytes()).toBe(1234);
  });
});

describe('reading a file piece by piece (sourceOf)', () => {
  it('native.ts:43 size known (left side of ??): the real size; the pieces are the file', async () => {
    putFile(docUri('app.db'), [1, 2, 3]);
    const src = expoBackupFiles.openRead('app.db');
    expect(src.size).toBe(3);
    expect([...(await src.read(2))]).toEqual([1, 2]);
    expect([...(await src.read(2))]).toEqual([3]);
    expect((await src.read(2)).length).toBe(0);
  });

  it('native.ts:43 size unknown (?? 0): 0, the reads still give the bytes', async () => {
    const uri = putFile('file:///picked/b.starterbackup', [9]);
    fsState.unknownSize = true;
    const src = openInput(uri);
    expect(src.size).toBe(0);
    expect([...(await src.read(8))]).toEqual([9]);
  });

  it('native.ts:49 close twice (true, then false): the handle is closed once', () => {
    putFile(docUri('app.db'), [1]);
    const src = expoBackupFiles.openRead('app.db');
    src.close();
    src.close();
    expect(fsState.log.filter((l) => l === 'close app.db')).toHaveLength(1);
  });
});

describe('writing a new file piece by piece (sinkOf via openWrite)', () => {
  it('native.ts:37 no folder in the path (false): no folder made; :57 no file there (false): just created', async () => {
    const sink = expoBackupFiles.openWrite('app.db');
    await sink.write(new Uint8Array([1, 2]));
    sink.close();
    expect(bytesOf(docUri('app.db'))).toEqual([1, 2]);
    expect(fsState.log.some((l) => l.startsWith('create'))).toBe(false);
    expect(fsState.log).not.toContain('delete app.db');
  });

  it('native.ts:37 path with folders (true): parents made (intermediates); :57 a file already there (true): deleted first, never appended to', async () => {
    putFile(docUri('photos/2026/a.jpg'), [5, 5, 5]);
    const sink = expoBackupFiles.openWrite('photos/2026/a.jpg');
    await sink.write(new Uint8Array([1]));
    expect(bytesOf(docUri('photos/2026/a.jpg'))).toEqual([1]);
    expect(fsState.log).toContain('create /photos/2026 {"idempotent":true,"intermediates":true}');
    expect(fsState.log).toContain('delete a.jpg');
  });

  it('native.ts:63 phone full (true): no_space before writing the piece; room left (false): written', async () => {
    const sink = expoBackupFiles.openWrite('app.db');
    fsState.free = 5_000_000 + 1;
    await sink.write(new Uint8Array([1]));
    fsState.free = 5_000_000;
    await expect(sink.write(new Uint8Array([2]))).rejects.toEqual(new BackupError('no_space'));
    expect(bytesOf(docUri('app.db'))).toEqual([1]);
  });

  it('native.ts:67 close twice (true, then false): the handle is closed once', () => {
    const sink = expoBackupFiles.openWrite('app.db');
    sink.close();
    sink.close();
    expect(fsState.log.filter((l) => l === 'close app.db')).toHaveLength(1);
  });
});

describe('size / exists / delete', () => {
  it('native.ts:78 missing (false): 0; there (true, size known): bytes; there, size unknown (?? 0): 0', () => {
    expect(expoBackupFiles.size('a.jpg')).toBe(0);
    putFile(docUri('a.jpg'), [1, 2, 3, 4]);
    expect(expoBackupFiles.size('a.jpg')).toBe(4);
    expect(expoBackupFiles.exists('a.jpg')).toBe(true);
    fsState.unknownSize = true;
    expect(expoBackupFiles.size('a.jpg')).toBe(0);
  });

  it('native.ts:87 / :92 missing (false): nothing happens; there (true): deleted', () => {
    expoBackupFiles.deleteDir('photos');
    expoBackupFiles.deleteFile('a.jpg');
    expect(fsState.log).toEqual([]);
    putDir(docUri('photos'));
    putFile(docUri('photos/x.jpg'));
    putFile(docUri('a.jpg'));
    expoBackupFiles.deleteDir('photos');
    expoBackupFiles.deleteFile('a.jpg');
    expect([...fsState.files.keys()]).toEqual([]);
    expect(fsState.dirs.has(docUri('photos'))).toBe(false);
  });
});

describe('moveDir (restore swaps folders)', () => {
  it('native.ts:96 nothing to move (true): resolves, nothing touched', async () => {
    await expoBackupFiles.moveDir('photos', 'restore-old/photos');
    expect(fsState.log).toEqual([]);
  });

  it('native.ts:99 another folder name (true): refuses — move() into a parent keeps the name', async () => {
    putDir(docUri('photos'));
    await expect(expoBackupFiles.moveDir('photos', 'restore-old/pictures')).rejects.toThrow('moveDir keeps the folder name');
    expect(fsState.dirs.has(docUri('photos'))).toBe(true);
  });

  it('native.ts:101 target there (true) / :102–103 nested target (parts left): old target deleted, parent made, moved', async () => {
    putDir(docUri('restore-new/photos'));
    putFile(docUri('restore-new/photos/new.jpg'), [1]);
    putDir(docUri('photos'));
    putFile(docUri('photos/old.jpg'), [2]);
    await expoBackupFiles.moveDir('restore-new/photos', 'other/photos');
    putDir(docUri('restore-new/photos'));
    putFile(docUri('restore-new/photos/newer.jpg'), [3]);
    putDir(docUri('other/photos'));
    await expoBackupFiles.moveDir('restore-new/photos', 'other/photos');
    expect(bytesOf(docUri('other/photos/newer.jpg'))).toEqual([3]);
    expect(fsState.files.has(docUri('other/photos/new.jpg'))).toBe(false);
    expect(fsState.log).toContain('delete dir photos');
    expect(fsState.log).toContain('create /other {"idempotent":true,"intermediates":true}');
  });

  it('native.ts:101 target missing (false) / :102–103 into the document folder itself (no parts): no folder made, moved to the top', async () => {
    putDir(docUri('restore-new/photos'));
    putFile(docUri('restore-new/photos/a.jpg'), [4]);
    await expoBackupFiles.moveDir('restore-new/photos', 'photos');
    expect(bytesOf(docUri('photos/a.jpg'))).toEqual([4]);
    expect(fsState.log.some((l) => l.startsWith('create') || l.startsWith('delete'))).toBe(false);
    expect(fsState.log).toContain('move dir /restore-new/photos → /photos');
  });
});

describe('cacheOutput (the backup being made)', () => {
  it('native.ts:120 an older export there (true): removed first; :131 discard with the file there (true): deleted', async () => {
    putDir(`${CACHE}/backup`);
    putFile(`${CACHE}/backup/old.starterbackup`, [1]);
    const out = cacheOutput('new.starterbackup');
    expect(out.uri).toBe(`${CACHE}/backup/new.starterbackup`);
    expect(fsState.files.has(`${CACHE}/backup/old.starterbackup`)).toBe(false);
    await out.sink.write(new Uint8Array([1, 2]));
    out.sink.close();
    expect(bytesOf(out.uri)).toEqual([1, 2]);
    out.discard();
    expect(fsState.files.has(out.uri)).toBe(false);
  });

  it('native.ts:120 no folder yet (false): made; :131 discard when already gone (false): nothing to do', () => {
    const out = cacheOutput('new.starterbackup');
    expect(fsState.log).toContain(`create ${CACHE}/backup {"intermediates":true,"idempotent":true}`);
    fsState.files.delete(out.uri);
    fsState.log = [];
    out.discard();
    expect(fsState.log).toEqual([]);
  });

  it('native.ts:121 / :132 the cache refuses to delete (catch): the backup still starts; discard does not throw', () => {
    putDir(`${CACHE}/backup`);
    fsState.failing.add('dir.delete');
    const out = cacheOutput('new.starterbackup');
    fsState.failing.add('file.delete');
    expect(() => out.discard()).not.toThrow();
    expect(fsState.files.has(out.uri)).toBe(true);
  });
});

describe('pickBackupFile (Restore from file)', () => {
  it('native.ts:147 cancelled (left side true): null', async () => {
    mockPicker.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickBackupFile()).toBeNull();
    expect(mockPicker).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  });

  it.each([
    ['no assets at all (assets?. undefined)', undefined],
    ['an empty list', []],
  ])('native.ts:147 not cancelled but %s (right side true): null', async (_, assets) => {
    mockPicker.mockResolvedValue({ canceled: false, assets });
    expect(await pickBackupFile()).toBeNull();
  });

  it('native.ts:149 the picker gives the size (first operand): used as is', async () => {
    mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///c/a.starterbackup', size: 42, name: 'a.starterbackup' }] });
    expect(await pickBackupFile()).toEqual({ uri: 'file:///c/a.starterbackup', size: 42, name: 'a.starterbackup' });
  });

  it('native.ts:149 no size from the picker (second operand): the cache copy is asked', async () => {
    putFile('file:///c/a.starterbackup', [1, 2, 3]);
    mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///c/a.starterbackup', size: undefined, name: 'a' }] });
    expect((await pickBackupFile())!.size).toBe(3);
  });

  it('native.ts:149 neither knows the size (third operand): 0', async () => {
    fsState.unknownSize = true;
    mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///c/a.starterbackup', size: null }] });
    expect(await pickBackupFile()).toEqual({ uri: 'file:///c/a.starterbackup', size: 0, name: undefined });
  });
});

describe('pickBackupFolder (one backup into a picked folder)', () => {
  it('native.ts:222 the picker throws (cancelled): null', async () => {
    fsState.pick = () => Promise.reject(new Error('cancelled'));
    expect(await pickBackupFolder()).toBeNull();
  });

  it('native.ts:225 the picker gives nothing (true): null', async () => {
    fsState.pick = async () => null;
    expect(await pickBackupFolder()).toBeNull();
  });

  it('native.ts:166 a provider whose folder info has no names (true): the copy fails, nothing made', async () => {
    const { Directory } = jest.requireMock('expo-file-system');
    putDir(DRIVE);
    fsState.pick = async () => new Directory(DRIVE);
    fsState.infoFiles = () => undefined;
    const src = memSource(new Uint8Array([1]));
    await expect((await pickBackupFolder())!.write('a.starterbackup', src)).rejects.toThrow('the picked folder cannot be read');
    expect(src.closed).toBe(true);
    expect([...fsState.files.keys()]).toEqual([]);
  });

  it('native.ts:166 a provider with names in its info (false): written under a free name', async () => {
    const { Directory } = jest.requireMock('expo-file-system');
    putDir(DRIVE);
    putFile(`${DRIVE}/acc%3D6%3Bdoc%3D9`, [0]);
    fsState.pick = async () => new Directory(DRIVE);
    fsState.infoFiles = () => ['a.starterbackup'];
    expect(await (await pickBackupFolder())!.write('a.starterbackup', memSource(new Uint8Array([1])))).toBe('a (2).starterbackup');
  });
});

describe('pickAutoFolder (the weekly backup folder)', () => {
  const pickAt = (uri: string) => {
    const { Directory } = jest.requireMock('expo-file-system');
    fsState.pick = async () => new Directory(uri);
  };

  it('native.ts:238 cancelled (throws): null; :241 nothing picked (true): null', async () => {
    fsState.pick = () => Promise.reject(new Error('cancelled'));
    expect(await pickAutoFolder()).toBeNull();
    fsState.pick = async () => null;
    expect(await pickAutoFolder()).toBeNull();
  });

  it('native.ts:243 Android (true) / :255 module gives the display name (left of ??) / :244 not iOS (true): tree uri + the provider name', async () => {
    mockMods.android = { displayName: jest.fn(() => 'StarterQA') };
    pickAt(DRIVE);
    expect(await pickAutoFolder()).toEqual({ uri: `${DRIVE}/`, label: 'StarterQA' });
    expect(mockMods.android.displayName).toHaveBeenCalledWith(`${DRIVE}/`);
  });

  it('native.ts:255 module missing (AndroidFolders?. → ?? null): the label comes from the uri ("Google Drive folder", never an id)', async () => {
    pickAt(DRIVE);
    expect(await pickAutoFolder()).toEqual({ uri: `${DRIVE}/`, label: 'Google Drive folder' });
  });

  it('native.ts:255 module answers null (?? null) / :256 module throws (catch → null): the SAF id gives the name', async () => {
    mockMods.android = { displayName: jest.fn(() => null) };
    pickAt(PHONE);
    expect((await pickAutoFolder())!.label).toBe('Backups');
    mockMods.android.displayName.mockImplementation(() => {
      throw new Error('no provider');
    });
    expect((await pickAutoFolder())!.label).toBe('Backups');
  });

  it('native.ts:243 iOS (false: no SAF question) / :244 iOS (false) / :246 bookmark made: the bookmark is stored', async () => {
    mockPlatform.OS = 'ios';
    mockMods.android = { displayName: jest.fn(() => 'never asked') };
    mockMods.ios = { makeBookmark: jest.fn(() => 'BOOK'), list: jest.fn() };
    pickAt('file:///private/var/mobile/Backups');
    expect(await pickAutoFolder()).toEqual({ uri: 'ios-bookmark:BOOK', label: 'Backups' });
    expect(mockMods.android.displayName).not.toHaveBeenCalled();
  });

  it('native.ts:247 iOS, the bookmark fails (catch): the plain URL (works until the app restarts)', async () => {
    mockPlatform.OS = 'ios';
    mockMods.ios = {
      makeBookmark: jest.fn(() => {
        throw new Error('no bookmark');
      }),
      list: jest.fn(),
    };
    pickAt('file:///private/var/mobile/Backups');
    expect(await pickAutoFolder()).toEqual({ uri: 'file:///private/var/mobile/Backups/', label: 'Backups' });
  });

  it('native.ts:246 iOS without the module (folderSetting: no native): the plain URL', async () => {
    mockPlatform.OS = 'ios';
    pickAt('file:///private/var/mobile/Backups');
    expect((await pickAutoFolder())!.uri).toBe('file:///private/var/mobile/Backups/');
  });
});

describe('folderPort (the stored weekly folder)', () => {
  it('native.ts:263 a bookmark (true): the iOS bookmark port answers', async () => {
    mockMods.ios = { makeBookmark: jest.fn(), list: jest.fn(async () => ['x.starterbackup']) };
    expect(await folderPort('ios-bookmark:BOOK').list()).toEqual(['x.starterbackup']);
    expect(mockMods.ios.list).toHaveBeenCalledWith('BOOK');
  });

  it('native.ts:268 the folder is gone (true): folder_gone; the uri cannot even be opened (catch): folder_gone', async () => {
    expect(await code(folderPort(PHONE).list())).toBe('folder_gone');
    fsState.failing.add('new Directory');
    expect(await code(folderPort(PHONE).list())).toBe('folder_gone');
  });

  it('native.ts:277 phone storage, names in the uris (true) / :279 files only (instanceof false skips folders), same count: the names', async () => {
    putDir(PHONE);
    putDir(`${PHONE}/sub`);
    putFile(`${PHONE}/Starter-auto-2026-12-01-0900.starterbackup`, [1]);
    putFile(`${PHONE}/holiday.jpg`, [2]);
    const port = folderPort(PHONE);
    expect((await port.list()).sort()).toEqual(['Starter-auto-2026-12-01-0900.starterbackup', 'holiday.jpg']);
    await port.remove('holiday.jpg');
    await port.remove('not-there.jpg');
    expect(fsState.files.has(`${PHONE}/holiday.jpg`)).toBe(false);
    expect(fsState.files.has(`${PHONE}/Starter-auto-2026-12-01-0900.starterbackup`)).toBe(true);
  });

  it('native.ts:277 Drive (false: info().files) / :279 same count (true): the real names, not document ids', async () => {
    putDir(DRIVE);
    putFile(`${DRIVE}/acc%3D6%3Bdoc%3D101`, [1]);
    fsState.infoFiles = () => ['Starter-auto-2026-12-01-0900.starterbackup'];
    expect(await folderPort(DRIVE).list()).toEqual(['Starter-auto-2026-12-01-0900.starterbackup']);
  });

  it('native.ts:277 Drive info without names (?? []) / :279 counts differ (false): each file by its own name', async () => {
    putDir(DRIVE);
    putFile(`${DRIVE}/acc%3D6%3Bdoc%3D101`, [1]);
    fsState.infoFiles = () => undefined;
    expect(await folderPort(DRIVE).list()).toEqual(['acc=6;doc=101']);
  });

  it('write: copies the made file into the folder under a free name', async () => {
    putDir(PHONE);
    putFile(`${PHONE}/a.starterbackup`, [0]);
    const made = putFile(`${CACHE}/backup/a.starterbackup`, [1, 2, 3]);
    expect(await folderPort(PHONE).write('a.starterbackup', made)).toBe('a (2).starterbackup');
    expect(bytesOf(`${PHONE}/a (2).starterbackup`)).toEqual([1, 2, 3]);
    expect(bytesOf(made)).toEqual([1, 2, 3]);
  });
});

it('the fake is the one native.ts uses (sanity)', () => {
  expect(docUri('x')).toBe(`${DOC}/x`);
});
