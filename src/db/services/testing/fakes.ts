/** Jest stand-ins for the phone: in-memory files, a fixed clock, a counter token. */
import { makeTestDb } from '@/db/testing/testDb';
import type { AppDb } from '@/db/types';

import type { AppDeps, Clock, FileStore, ImageTools } from '../ports';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface FakeFiles extends FileStore {
  /** Relative path → bytes (app files). */
  files: Map<string, Uint8Array>;
  /** Absolute uris outside the app (camera, picker, encoder output). */
  outside: Map<string, Uint8Array>;
  free: number;
  /**
   * Like expo-file-system 58, `importFile` is a Promise that lands the file only after a delay (ms, real timer): a
   * caller that does not await it sees the file missing. It copies: the returned function deletes the original. `failImports` = the next N imports reject (nothing lands).
   */
  delayMs: number;
  failImports: number;
  /** Put a temp file outside the app; returns its uri. */
  temp(name: string, bytes?: Uint8Array): string;
}

export function makeFakeFiles(initial: Record<string, Uint8Array> = {}): FakeFiles {
  const files = new Map(Object.entries(initial));
  const outside = new Map<string, Uint8Array>();
  const under = (dir: string) => [...files.keys()].filter((p) => p.startsWith(`${dir}/`));
  const fs: FakeFiles = {
    files,
    outside,
    free: 10_000_000_000,
    delayMs: 2,
    failImports: 0,
    temp(name, bytes = new Uint8Array([1, 2, 3])) {
      const uri = `file:///cache/${name}`;
      outside.set(uri, bytes);
      return uri;
    },
    exists: (p) => files.has(p),
    size: (p) => files.get(p)?.length ?? 0,
    list: (dir) => under(dir).sort(),
    dirSize: (dir) => under(dir).reduce((n, p) => n + files.get(p)!.length, 0),
    async importFile(from, to) {
      if (fs.delayMs) await sleep(fs.delayMs);
      if (fs.failImports > 0) {
        fs.failImports--;
        throw new Error('move failed (killed)');
      }
      const b = outside.get(from);
      if (!b) throw new Error(`missing ${from}`);
      files.set(to, b);
      return () => void outside.delete(from);
    },
    readText: (p) => (files.has(p) ? new TextDecoder().decode(files.get(p)) : null),
    writeText: (p, text) => void files.set(p, new TextEncoder().encode(text)),
    deleteFile: (p) => void files.delete(p),
    deleteDir: (d) => under(d).forEach((p) => files.delete(p)),
    uri: (p) => `file:///doc/${p}`,
    freeBytes: () => fs.free,
  };
  return fs;
}

export function fixedClock(iso: string): Clock & { set(iso: string): void } {
  let t = new Date(iso);
  return {
    now: () => new Date(t.getTime()),
    set(next) {
      t = new Date(next);
    },
  };
}

export const fakeImages = (ok = true): ImageTools & { made: string[] } => {
  const made: string[] = [];
  return {
    made,
    async makeThumb(_from, to) {
      made.push(to);
      return ok;
    },
  };
};

export interface TestDeps extends AppDeps {
  files: FakeFiles;
  clock: ReturnType<typeof fixedClock>;
}

export function makeTestDeps(opts: { now?: string; db?: AppDb; images?: ImageTools } = {}): TestDeps {
  let n = 0;
  const files = makeFakeFiles();
  // Images write their thumb into the fake files.
  const images: ImageTools = opts.images ?? {
    async makeThumb(_from, to) {
      files.files.set(to, new Uint8Array([9]));
      return true;
    },
  };
  return {
    db: opts.db ?? makeTestDb(),
    files,
    images,
    clock: fixedClock(opts.now ?? '2026-12-15T10:00:00'),
    token: () => `t${++n}`,
    region: () => 'VN',
  };
}
