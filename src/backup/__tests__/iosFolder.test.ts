/** @jest-environment node */
import { updateSettings, getSettings } from '@/db/repos/settings';
import { makeTestDeps } from '@/db/services/testing/fakes';

import { autoBackupFailedAt, runAutoBackup, type AutoEnv } from '../auto';
import { DEVICE_KEYS, setDeviceValue } from '../deviceStore';
import { BackupError } from '../format';
import { BOOKMARK_PREFIX, bookmarkFolderPort, folderSetting, isBookmarkUri, type BookmarkNative } from '../iosFolder';
import { backupFilesOf, memOutputs, testRng } from '../testing/fakes';

/**
 * iOS weekly backup folder (A010 G-06): settings keep a bookmark of the picked folder (its URL lapses on restart) and
 * every file operation reopens it. Any native failure = folder_gone ("Choose it again"). Every branch of
 * src/backup/iosFolder.ts runs both ways.
 */
function fakeNative(opts: { throwWith?: unknown } = {}) {
  const folders = new Map<string, Map<string, string>>();
  const calls: string[] = [];
  const folderOf = (bm: string) => {
    if (opts.throwWith !== undefined) throw opts.throwWith;
    const f = folders.get(bm);
    if (!f) throw new Error('bookmark does not resolve');
    return f;
  };
  const native: BookmarkNative = {
    makeBookmark(uri) {
      calls.push(`makeBookmark ${uri}`);
      const bm = `bm(${uri})`;
      folders.set(bm, new Map());
      return bm;
    },
    async copyInto(bm, src, name) {
      calls.push(`copyInto ${bm} ${src} ${name}`);
      folderOf(bm).set(name, src);
    },
    async list(bm) {
      return [...folderOf(bm).keys()];
    },
    async remove(bm, name) {
      calls.push(`remove ${bm} ${name}`);
      folderOf(bm).delete(name);
    },
  };
  return { native, folders, calls, opts };
}

describe('folderSetting / isBookmarkUri', () => {
  it('iOS with the module: a bookmark is stored', () => {
    const { native, calls } = fakeNative();
    const stored = folderSetting(native, 'file:///iCloud/Starter/');
    expect(stored).toBe(`${BOOKMARK_PREFIX}bm(file:///iCloud/Starter/)`);
    expect(isBookmarkUri(stored)).toBe(true);
    expect(calls).toEqual(['makeBookmark file:///iCloud/Starter/']);
  });

  it('no module (Android): the picked uri as it is', () => {
    expect(folderSetting(null, 'content://tree/x')).toBe('content://tree/x');
    expect(isBookmarkUri('content://tree/x')).toBe(false);
    expect(isBookmarkUri('')).toBe(false);
  });
});

describe('bookmarkFolderPort', () => {
  it('writes, lists and removes through the bookmark', async () => {
    const { native, folders, calls } = fakeNative();
    const port = bookmarkFolderPort(native, folderSetting(native, 'file:///F/'));
    expect(await port.write('Starter-backup-2026-12-20-0900.starterbackup', 'file:///cache/1/a')).toBe('Starter-backup-2026-12-20-0900.starterbackup');
    expect(calls).toContain('copyInto bm(file:///F/) file:///cache/1/a Starter-backup-2026-12-20-0900.starterbackup');
    expect(await port.list()).toEqual(['Starter-backup-2026-12-20-0900.starterbackup']);
    await port.remove('Starter-backup-2026-12-20-0900.starterbackup');
    expect(await port.list()).toEqual([]);
    expect(folders.get('bm(file:///F/)')!.size).toBe(0);
  });

  it('never over a file already there (any letter case): the first free "name (2)"', async () => {
    const { native, folders } = fakeNative();
    const port = bookmarkFolderPort(native, folderSetting(native, 'file:///F/'));
    folders.get('bm(file:///F/)')!.set('starter-backup-2026-12-20-0900.STARTERBACKUP', 'mine');
    expect(await port.write('Starter-backup-2026-12-20-0900.starterbackup', 'u2')).toBe('Starter-backup-2026-12-20-0900 (2).starterbackup');
    expect(folders.get('bm(file:///F/)')!.get('starter-backup-2026-12-20-0900.STARTERBACKUP')).toBe('mine');
  });

  it('no module (settings restored from an iPhone onto a build without it) → folder_gone, every operation', async () => {
    const port = bookmarkFolderPort(null, `${BOOKMARK_PREFIX}x`);
    await expect(port.list()).rejects.toMatchObject({ code: 'folder_gone' });
    await expect(port.write('a', 'u')).rejects.toMatchObject({ code: 'folder_gone' });
    await expect(port.remove('a')).rejects.toMatchObject({ code: 'folder_gone' });
  });

  it('an empty bookmark → folder_gone without asking the module', async () => {
    const { native, calls } = fakeNative();
    await expect(bookmarkFolderPort(native, BOOKMARK_PREFIX).list()).rejects.toMatchObject({ code: 'folder_gone' });
    expect(calls).toEqual([]);
  });

  it('a native Error → folder_gone carrying its message', async () => {
    const { native } = fakeNative();
    const port = bookmarkFolderPort(native, `${BOOKMARK_PREFIX}deleted-in-files`);
    const e = await port.list().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BackupError);
    expect(e).toMatchObject({ code: 'folder_gone', message: 'bookmark does not resolve' });
    await expect(port.write('a', 'u')).rejects.toMatchObject({ code: 'folder_gone' });
    await expect(port.remove('a')).rejects.toMatchObject({ code: 'folder_gone' });
  });

  it('a thrown non-Error value → folder_gone with it as text', async () => {
    const { native } = fakeNative({ throwWith: 'NSFileReadNoPermissionError' });
    const port = bookmarkFolderPort(native, `${BOOKMARK_PREFIX}bm`);
    await expect(port.list()).rejects.toMatchObject({ code: 'folder_gone', message: 'NSFileReadNoPermissionError' });
  });

  it('a BackupError from below keeps its own code (e.g. no_space)', async () => {
    const { native } = fakeNative({ throwWith: new BackupError('no_space') });
    await expect(bookmarkFolderPort(native, `${BOOKMARK_PREFIX}bm`).list()).rejects.toMatchObject({ code: 'no_space' });
  });

  it('the copy itself failing (list fine) → folder_gone', async () => {
    const { native } = fakeNative();
    const stored = folderSetting(native, 'file:///F/');
    native.copyInto = async () => {
      throw new Error('iCloud quota');
    };
    await expect(bookmarkFolderPort(native, stored).write('a', 'u')).rejects.toMatchObject({ code: 'folder_gone', message: 'iCloud quota' });
  });
});

describe('weekly backup through the bookmark', () => {
  it('runs after a "restart" (only the stored setting is left); a deleted folder shows "Choose it again"', async () => {
    const deps = makeTestDeps({ now: '2026-12-20T15:00:00' });
    deps.files.delayMs = 0;
    const out = memOutputs(0);
    const { native, folders } = fakeNative();
    setDeviceValue(deps.db, DEVICE_KEYS.autoBackup, 'weekly');
    updateSettings(deps.db, { backupFolderUri: folderSetting(native, 'file:///F/') });
    const env: AutoEnv = {
      db: deps.db,
      files: backupFilesOf(deps.files),
      rng: testRng,
      now: () => deps.clock.now(),
      kdfIterations: 1000,
      folder: (uri) => bookmarkFolderPort(native, uri),
      output: out.output,
    };
    expect(await runAutoBackup(env, { force: true })).toBe('done');
    expect(folders.get('bm(file:///F/)')!.size).toBe(1);
    expect(getSettings(deps.db).lastBackupAt).not.toBeNull();

    folders.clear(); // the folder deleted in Files
    expect(await runAutoBackup(env, { force: true })).toBe('failed');
    expect(autoBackupFailedAt(deps.db)).not.toBeNull();
  });
});
