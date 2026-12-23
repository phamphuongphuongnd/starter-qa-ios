/**
 * iOS weekly backup folder (A010 G-06). The URL from the folder picker is security-scoped and lapses when the app
 * restarts, so settings keep a bookmark instead (`ios-bookmark:<base64>` in `backupFolderUri`) and every file operation
 * reopens the folder through it (modules/ios-files). Android keeps the SAF tree uri (its permission survives restarts).
 * Pure (no Expo import) so it is unit-tested with a fake native module.
 */
import type { FolderPort } from './auto';
import { freeName } from './folderName';
import { BackupError } from './format';

export const BOOKMARK_PREFIX = 'ios-bookmark:';

/** The part of modules/ios-files the backup folder uses. */
export interface BookmarkNative {
  makeBookmark(folderUri: string): string;
  copyInto(bookmark: string, sourceUri: string, name: string): Promise<void>;
  list(bookmark: string): Promise<string[]>;
  remove(bookmark: string, name: string): Promise<void>;
}

export const isBookmarkUri = (uri: string): boolean => uri.startsWith(BOOKMARK_PREFIX);

/** What settings store for a picked folder: the bookmark (iOS with the module), else the picked uri as is. */
export function folderSetting(native: BookmarkNative | null, pickedUri: string): string {
  if (!native) return pickedUri;
  return BOOKMARK_PREFIX + native.makeBookmark(pickedUri);
}

/** The folder behind a stored bookmark. Any native failure = the folder is gone for us (the screen asks to choose it again). */
export function bookmarkFolderPort(native: BookmarkNative | null, uri: string): FolderPort {
  const bookmark = uri.slice(BOOKMARK_PREFIX.length);
  const call = async <T>(op: (n: BookmarkNative) => Promise<T>): Promise<T> => {
    if (!native || !bookmark) throw new BackupError('folder_gone');
    try {
      return await op(native);
    } catch (e) {
      if (e instanceof BackupError) throw e;
      throw new BackupError('folder_gone', e instanceof Error ? e.message : String(e));
    }
  };
  return {
    list: () => call((n) => n.list(bookmark)),
    async write(name, fileUri) {
      // Never over a file already there (Phương 16/12): the first free "name (2)".
      const free = freeName(name, await call((n) => n.list(bookmark)));
      await call((n) => n.copyInto(bookmark, fileUri, free));
      return free;
    },
    remove: (name) => call((n) => n.remove(bookmark, name)),
  };
}
