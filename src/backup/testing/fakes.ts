import { randomBytes } from 'crypto';

import { concatBytes } from '@noble/hashes/utils.js';

import { dumpAll } from '@/db/repos/data';
import type { AppDb } from '@/db/types';
import { sleep, type FakeFiles } from '@/db/services/testing/fakes';

import type { PickedFolder } from '../actions';
import { freeName } from '../folderName';
import type { Rng } from '../format';
import type { BackupFiles, BackupOutput } from '../service';
import type { ByteSink, ByteSource } from '../stream';

export const testRng: Rng = (n) => new Uint8Array(randomBytes(n));

export const bytes = (s: string) => new TextEncoder().encode(s);

/** Largest single read asked of any source made here (streaming = never a whole big file). */
export const readStats = { maxRead: 0, reset() { this.maxRead = 0; } };

/** Reads `data` piece by piece (no copies: subarrays), after `delayMs` like a real file handle. */
export function memSource(data: Uint8Array, delayMs = 0): ByteSource & { closed: boolean } {
  let at = 0;
  const s = {
    size: data.length,
    closed: false,
    async read(max: number) {
      if (s.closed) throw new Error('read after close');
      readStats.maxRead = Math.max(readStats.maxRead, max);
      if (delayMs) await sleep(delayMs);
      const out = data.subarray(at, at + max);
      at += out.length;
      return out;
    },
    close() {
      s.closed = true;
    },
  };
  return s;
}

/** Collects written pieces; `onWrite` sees the bytes so far after each piece lands. */
function memSink(onBytes: (all: Uint8Array) => void, step: () => Promise<void>): ByteSink {
  const parts: Uint8Array[] = [];
  onBytes(new Uint8Array(0));
  return {
    async write(b) {
      await step();
      parts.push(b.slice());
      onBytes(concatBytes(...parts));
    },
    close() {},
  };
}

export interface FakeBackupFiles extends BackupFiles {
  /** Every write rejects. */
  failWrites?: boolean;
  /** The write / move with this 1-based number rejects (the app killed half-way); counted from creation. */
  failAtCall?: number;
  calls: number;
  /** Moves still running (a deleteDir meanwhile = the 3D data-loss bug). */
  movesInFlight: number;
  /** deleteDir calls made while a move was still running. */
  deletesDuringMove: string[];
  /**
   * The app is KILLED at this 1-based operation (writes, moves, deletes counted): that operation and every later one
   * does nothing and throws — no clean-up runs, as after a real crash. Then make a new BackupFiles = the next start.
   */
  crashAtOp?: number;
  ops: number;
}

/**
 * BackupFiles over the services' in-memory FakeFiles (same map: what services saved is what a backup reads). Writes and
 * moves are Promises that complete after `fake.delayMs` (like expo-file-system 58): not awaiting them shows.
 */
export function backupFilesOf(fake: FakeFiles): FakeBackupFiles {
  const under = (dir: string) => [...fake.files.keys()].filter((p) => p.startsWith(`${dir}/`));
  /** Counts an operation; true = the app is dead (do nothing). */
  const dead = () => {
    io.ops++;
    if (io.crashAtOp && io.ops >= io.crashAtOp) return true;
    return false;
  };
  const step = async () => {
    if (dead()) throw new Error('crash');
    io.calls++;
    const n = io.calls;
    if (fake.delayMs) await sleep(fake.delayMs);
    if (io.failAtCall === n) throw new Error('killed');
    if (io.failWrites) throw new Error('disk');
  };
  const io: FakeBackupFiles = {
    calls: 0,
    ops: 0,
    movesInFlight: 0,
    deletesDuringMove: [],
    list: (root) => fake.list(root),
    size: (p) => fake.size(p),
    dirSize: (root) => fake.dirSize(root),
    openRead(p) {
      const b = fake.files.get(p);
      if (!b) throw new Error(`missing ${p}`);
      return memSource(b);
    },
    openWrite: (p) => memSink((all) => fake.files.set(p, all), step),
    deleteDir(d) {
      if (dead()) throw new Error('crash');
      if (io.movesInFlight) io.deletesDuringMove.push(d);
      fake.deleteDir(d);
    },
    exists: (p) => fake.files.has(p),
    deleteFile(p) {
      if (dead()) throw new Error('crash');
      fake.files.delete(p);
    },
    async moveDir(from, to) {
      io.movesInFlight++;
      try {
        await step();
        for (const p of under(to)) fake.files.delete(p);
        for (const p of under(from)) {
          fake.files.set(`${to}${p.slice(from.length)}`, fake.files.get(p)!);
          fake.files.delete(p);
        }
      } finally {
        io.movesInFlight--;
      }
    },
    freeBytes: () => fake.free,
  };
  return io;
}

/** The made backups (uri → bytes) and the output / input functions over them; every read / write takes `delayMs`. */
export function memOutputs(delayMs = 1) {
  const store = new Map<string, Uint8Array>();
  let n = 0;
  const output = (fileName: string): BackupOutput => {
    const uri = `file:///cache/backup/${++n}/${fileName}`;
    return {
      uri,
      sink: memSink((all) => store.set(uri, all), async () => void (delayMs && (await sleep(delayMs)))),
      discard: () => void store.delete(uri),
    };
  };
  const openInput = (uri: string) => {
    const b = store.get(uri);
    if (!b) throw new Error(`missing ${uri}`);
    return memSource(b, delayMs);
  };
  return { store, output, openInput };
}

export function makeFakeFolder(): PickedFolder & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async write(name, from) {
      const parts: Uint8Array[] = [];
      for (;;) {
        const p = await from.read(1024 * 1024);
        if (!p.length) break;
        parts.push(p.slice());
      }
      from.close();
      const savedAs = freeName(name, files.keys()); // like native.ts: nothing in the folder is replaced
      files.set(savedAs, concatBytes(...parts));
      return savedAs;
    },
  };
}

/**
 * Every row, but the phone's `restoreId` (the "swap is over" token a failed restore leaves behind): "as before" in the
 * restore tests means the data, not that bookkeeping row.
 */
export function dumpPhoneRows(db: AppDb) {
  const d = dumpAll(db);
  return { ...d, settings: d.settings.filter((s) => s.key !== 'restoreId') };
}

/** For makeBackupActions in tests that do not touch the weekly backup. */
export const noWeekly = {
  pickAutoFolder: async () => null,
  folder: (): never => {
    throw new Error('no weekly folder in this test');
  },
};
