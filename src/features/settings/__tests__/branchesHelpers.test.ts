/**
 * Branch coverage of the small Settings helpers: afterModal (iOS waits for a closing modal), backupText (S-20 wording),
 * cacheNative (cache clean-up, real code on a fake expo-file-system), version (S-19 foot / S-23).
 */
const mockPlatform = { ios: false };
jest.mock('@/ui/platform', () => ({
  get IS_IOS() {
    return mockPlatform.ios;
  },
}));

/** A fake cache folder: paths → { lastModified, is a folder, refuses delete }. */
const mockFs = {
  entries: new Map<string, { lastModified?: number | null; dir?: boolean; fails?: boolean }>(),
  deleted: [] as string[],
  failDirs: false,
};
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class Entry {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFs.entries.has(this.uri);
    }
    get lastModified() {
      return mockFs.entries.get(this.uri)?.lastModified;
    }
    delete() {
      if (mockFs.entries.get(this.uri)?.fails) throw new Error('busy');
      mockFs.entries.delete(this.uri);
      mockFs.deleted.push(this.uri);
    }
  }
  class File extends Entry {}
  class Directory extends Entry {
    constructor(...parts: (string | { uri: string })[]) {
      super(...parts);
      if (mockFs.failDirs) throw new Error('no cache folder');
    }
    list() {
      return [...mockFs.entries.keys()]
        .filter((u) => u.startsWith(`${this.uri}/`) && !u.slice(this.uri.length + 1).includes('/'))
        .map((u) => (mockFs.entries.get(u)!.dir ? new Directory(u) : new File(u)));
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } };
});

const mockApp: { version: string | null; build: string | null } = { version: '2.1.0', build: '7' };
const mockConfig: { expoConfig: { version?: string } | null } = { expoConfig: { version: '1.5.0' } };
jest.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return mockApp.version;
  },
  get nativeBuildVersion() {
    return mockApp.build;
  },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConfig.expoConfig;
    },
  },
}));

/* eslint-disable import/first -- after the mocks */
import { BackupError } from '@/backup/format';

import { afterMenu, modalGone } from '../afterModal';
import { backupErrorText, isWrongPassword, shareOf } from '../backupText';
import { dropLeftPicks, dropPickedFile, emptyCache } from '../cacheNative';
import { appVersion } from '../version';
/* eslint-enable import/first */

describe('afterModal.ts', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('afterModal.ts:7 #1, :11 false (Android): the menu item opens its dialog at once; modalGone waits 0 ms', async () => {
    mockPlatform.ios = false;
    const open = jest.fn();
    afterMenu(open);
    expect(open).toHaveBeenCalledTimes(1);
    const gone = jest.fn();
    void modalGone().then(gone);
    await jest.advanceTimersByTimeAsync(0);
    expect(gone).toHaveBeenCalled();
  });

  it('afterModal.ts:7 #0, :11 true (iOS): the dialog opens only once the menu has gone (450 ms) — else iOS drops it', async () => {
    mockPlatform.ios = true;
    const open = jest.fn();
    afterMenu(open);
    await jest.advanceTimersByTimeAsync(449);
    expect(open).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('backupText.ts', () => {
  it('backupText.ts:11 right side: a password-protected file opened without one counts as a wrong password', () => {
    expect(isWrongPassword(new BackupError('password_needed'))).toBe(true);
    expect(isWrongPassword(new BackupError('corrupt'))).toBe(false);
    expect(isWrongPassword(null)).toBe(false);
  });

  it.each([
    ['no_space', 'restore', 'Not enough storage to restore this backup'],
    ['folder_gone', 'backup', "Couldn't reach the backup folder. Choose it again."],
    [undefined, 'backup', "Couldn't create the backup"],
    [undefined, 'restore', "Couldn't restore this backup"],
  ] as const)('backupText.ts:18/25/27/28 — %s during %s: "%s", nothing changed', (code, during, title) => {
    const e = code ? new BackupError(code) : new Error('anything else');
    expect(backupErrorText(e, during)).toEqual({ title, body: 'Nothing on this phone was changed.' });
  });

  it('backupText.ts:28: a thrown non-error (string, null) is still the generic dialog', () => {
    expect(backupErrorText('boom', 'backup').title).toBe("Couldn't create the backup");
    expect(backupErrorText(null, 'restore').title).toBe("Couldn't restore this backup");
  });

  it('backupText.ts:69 false: an unknown total (0) gives no share — the bar stays at its step value', () => {
    expect(shareOf(5, 0)).toBeNull();
    expect(shareOf(5, -1)).toBeNull();
    expect(shareOf(5, 10)).toBe(0.5);
  });
});

describe('cacheNative.ts', () => {
  const C = 'file:///cache';
  beforeEach(() => {
    mockFs.entries.clear();
    mockFs.deleted.length = 0;
    mockFs.failDirs = false;
  });

  it('cacheNative.ts:13 both: Delete all empties the cache folders that exist, skips the missing ones, one refusal stops nothing', () => {
    mockFs.entries.set(`${C}/backup`, { dir: true, fails: true });
    mockFs.entries.set(`${C}/ImagePicker`, { dir: true });
    emptyCache();
    expect(mockFs.deleted).toEqual([`${C}/ImagePicker`]);
  });

  it('emptyCache never throws, even with no cache folder at all', () => {
    mockFs.failDirs = true;
    expect(() => emptyCache()).not.toThrow();
  });

  it('cacheNative.ts:29 true: no picker folder → nothing to drop', () => {
    expect(dropLeftPicks(1_000_000)).toBe(0);
  });

  it('cacheNative.ts:25 default `now`, :32 `?? 0` and a sub-folder: unknown age = old, a folder goes too, a fresh copy stays', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockFs.entries.set(`${C}/DocumentPicker`, { dir: true });
    mockFs.entries.set(`${C}/DocumentPicker/noage.starterbackup`, { lastModified: null });
    mockFs.entries.set(`${C}/DocumentPicker/sub`, { dir: true });
    mockFs.entries.set(`${C}/DocumentPicker/fresh.starterbackup`, { lastModified: 1_000_000 - 2_000 });
    expect(dropLeftPicks()).toBe(2);
    expect(mockFs.deleted.sort()).toEqual([`${C}/DocumentPicker/noage.starterbackup`, `${C}/DocumentPicker/sub`]);
    now.mockRestore();
  });

  it('dropLeftPicks never throws when the cache cannot be read', () => {
    mockFs.failDirs = true;
    expect(dropLeftPicks(1)).toBe(0);
  });

  it('cacheNative.ts:48 true: a picked file outside the cache (the user\'s own Downloads) is never deleted', () => {
    mockFs.entries.set('file:///storage/Download/mine.starterbackup', {});
    dropPickedFile('file:///storage/Download/mine.starterbackup');
    expect(mockFs.deleted).toEqual([]);
  });

  it('cacheNative.ts:48 false, :50 both: the picker\'s copy goes after the restore; already gone or refusing = nothing thrown', () => {
    mockFs.entries.set(`${C}/DocumentPicker/x.starterbackup`, {});
    dropPickedFile(`${C}/DocumentPicker/x.starterbackup`);
    expect(mockFs.deleted).toEqual([`${C}/DocumentPicker/x.starterbackup`]);
    expect(() => dropPickedFile(`${C}/DocumentPicker/x.starterbackup`)).not.toThrow();
    mockFs.entries.set(`${C}/DocumentPicker/y.starterbackup`, { fails: true });
    expect(() => dropPickedFile(`${C}/DocumentPicker/y.starterbackup`)).not.toThrow();
    expect(mockFs.deleted).toHaveLength(1);
  });
});

describe('version.ts', () => {
  afterEach(() => {
    Object.assign(mockApp, { version: '2.1.0', build: '7' });
    mockConfig.expoConfig = { version: '1.5.0' };
  });

  it('the installed app says its version and build', () => {
    expect(appVersion()).toEqual({ version: '2.1.0', build: '7' });
  });

  it('version.ts:6 #1, :7 #1: no native version (Expo Go / web) → app.json version, build "1"', () => {
    Object.assign(mockApp, { version: null, build: null });
    expect(appVersion()).toEqual({ version: '1.5.0', build: '1' });
  });

  it('version.ts:6 #2: neither native nor app.json → "1.0.0" (the foot never shows "undefined")', () => {
    Object.assign(mockApp, { version: null, build: null });
    mockConfig.expoConfig = null;
    expect(appVersion()).toEqual({ version: '1.0.0', build: '1' });
    mockConfig.expoConfig = {};
    expect(appVersion().version).toBe('1.0.0');
  });
});
