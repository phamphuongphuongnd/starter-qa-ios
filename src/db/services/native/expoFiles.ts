/**
 * The phone's FileStore / ImageTools: expo-file-system (document directory) + expo-image-manipulator. Jest never loads
 * this file (tests use ../testing/fakes.ts). Same calls as A009 src/files/native.ts (SDK 58).
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { adoptFile, type AdoptOps } from '../adoptFile';
import type { FileStore, ImageTools } from '../ports';

import { bytesUnder, filesUnder } from './dirs';

const fileAt = (path: string) => new File(Paths.document, path);
const dirAt = (path: string) => new Directory(Paths.document, path);

function ensureParent(path: string) {
  const parts = path.split('/');
  parts.pop();
  if (parts.length) new Directory(Paths.document, ...parts).create({ idempotent: true, intermediates: true });
}

/** files/ ← cache by copy, not move (a moved file stays "Cache" in Android's App info): ../adoptFile.ts. */
const adoptOps: AdoptOps = {
  async copy(fromUri, toPath) {
    ensureParent(toPath);
    await new File(fromUri).copy(fileAt(toPath), { overwrite: true });
  },
  async move(fromUri, toPath) {
    ensureParent(toPath);
    // move() is a Promise in expo-file-system 58: resolved = the file is at `toPath`.
    await new File(fromUri).move(fileAt(toPath), { overwrite: true });
  },
  uriOf: (path) => fileAt(path).uri,
  deletePath(path) {
    try {
      const f = fileAt(path);
      if (f.exists) f.delete();
    } catch {
      // Already gone.
    }
  },
  deleteUri(uri) {
    const f = new File(uri);
    if (f.exists) f.delete();
  },
};

/** Brings a file from anywhere (camera / manipulator output in the cache) to `path` in files/; resolves with "delete the original". */
export const adoptIntoFiles = (fromUri: string, path: string) => adoptFile(adoptOps, fromUri, path);

export const expoFileStore: FileStore = {
  exists(path) {
    try {
      return fileAt(path).exists;
    } catch {
      return false;
    }
  },
  size(path) {
    try {
      const f = fileAt(path);
      return f.exists ? (f.size ?? 0) : 0;
    } catch {
      return 0;
    }
  },
  list(dir) {
    try {
      return filesUnder(dir);
    } catch {
      return [];
    }
  },
  dirSize: bytesUnder,
  importFile: (fromUri, path) => adoptIntoFiles(fromUri, path),
  readText(path) {
    try {
      const f = fileAt(path);
      return f.exists ? f.textSync() : null;
    } catch {
      return null;
    }
  },
  writeText: (path, text) => fileAt(path).writeSync(text),
  deleteFile(path) {
    try {
      const f = fileAt(path);
      if (f.exists) f.delete();
    } catch {
      // Already gone.
    }
  },
  deleteDir(path) {
    try {
      const d = dirAt(path);
      if (d.exists) d.delete();
    } catch {
      // Already gone.
    }
  },
  uri: (path) => fileAt(path).uri,
  freeBytes: () => Paths.availableDiskSpace,
};

export const expoImageTools: ImageTools = {
  async makeThumb(fromPath, toPath, maxEdge) {
    try {
      // Downsampled while decoding: a 2,560 px photo is never loaded whole for a 512 px thumb.
      const ctx = ImageManipulator.manipulate(fileAt(fromPath).uri, { maxWidth: maxEdge, maxHeight: maxEdge });
      const ref = await ctx.renderAsync();
      // PNG keeps transparency (a JPEG thumbnail of a see-through PNG shows black — B-03).
      const png = toPath.toLowerCase().endsWith('.png');
      const out = await ref.saveAsync(png ? { format: SaveFormat.PNG } : { compress: 0.8, format: SaveFormat.JPEG });
      ref.release();
      ctx.release();
      (await adoptIntoFiles(out.uri, toPath))();
      return true;
    } catch {
      return false;
    }
  },
};
