/** @jest-environment node */
/**
 * 3D (2026-12-09): the backup progress stopped at ~98.7 % (its total was an estimate), and a 43 MB restore with a
 * password took ~50 s on the emulator against ~20 s without (the JS AES path?). Here: the progress runs on the
 * file's exact size and ends at 100 % (also "Save to a folder", whose copy is part of it); the reader lets timers
 * run between frames (the screen can draw); the codec / PBKDF2 say which path they use and why.
 */
import { concatBytes } from '@noble/hashes/utils.js';

import { makeTestDeps } from '@/db/services/testing/fakes';
import { loadTestSample } from '@/sample/testing';
import { SAMPLE_NOW } from '@/sample/sampleData';

import { makeBackupActions } from '../actions';
import { codecStatus, installCodec, jsCodec, makeCodec, nativeCodecProblem, resetCodec, type NativeCodec } from '../codec';
import { CHUNK, newBackupKey, writeHeader } from '../format';
import { installPbkdf2, kdfStatus, makePbkdf2, resetPbkdf2 } from '../kdf';
import { buildBackup, openBackup, type BackupDeps } from '../service';
import { backupStreamSize, readBackupStream, uiBreather, writeBackupStream, type ByteSink, type ByteSource } from '../stream';
import { backupFilesOf, makeFakeFolder, memOutputs, memSource, noWeekly, testRng } from '../testing/fakes';
import { nodeNativeCodec } from '../testing/nodeCodec';

afterEach(() => {
  resetCodec();
  resetPbkdf2();
});

const KDF = 1000;

function fill(n: number, seed: number): Uint8Array {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
}

/** A source that returns at most `step` bytes per read (a real handle may return short reads). */
function choppy(data: Uint8Array, step: number): ByteSource {
  let at = 0;
  return {
    size: data.length,
    async read(max) {
      const out = data.subarray(at, at + Math.min(max, step));
      at += out.length;
      return out;
    },
    close() {},
  };
}

function collect(): ByteSink & { bytes: () => Uint8Array } {
  const parts: Uint8Array[] = [];
  return { write: async (b) => void parts.push(b.slice()), close() {}, bytes: () => concatBytes(...parts) };
}

/** Progress calls as fractions; checks they only go up and stay within 0…1. */
function progressLog() {
  const calls: [number, number][] = [];
  return {
    calls,
    on: (done: number, total: number) => void calls.push([done, total]),
    check() {
      expect(calls.length).toBeGreaterThan(0);
      let last = -1;
      for (const [d, t] of calls) {
        expect(t).toBeGreaterThan(0);
        expect(d).toBeLessThanOrEqual(t);
        expect(d / t).toBeGreaterThanOrEqual(last);
        last = d / t;
      }
      const [d, t] = calls[calls.length - 1]!;
      expect(d).toBe(t);
    },
  };
}

describe('backup progress: exact size, ends at 100 %', () => {
  const sizes = [0, 1, 1000, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK + 5];

  it.each([
    ['no password', false],
    ['with a password', true],
  ])('%s: bytes written = backupStreamSize, last progress = (size, size), short reads topped up', async (_, withPassword) => {
    const key = withPassword ? await newBackupKey('pw', testRng, KDF) : null;
    const files = new Map(sizes.map((n, i) => [`photos/f${i}.jpg`, fill(n, i)]));
    const data = fill(CHUNK + 300, 7); // two DATA frames
    const sink = collect();
    const p = progressLog();
    const written = await writeBackupStream({
      sink,
      header: writeHeader(key, testRng),
      key,
      manifest: { createdAt: '2026-12-09T10:00:00.000+07:00', appVersion: '1.0.0', counts: { notes: 0, files: 7 }, files: [...files].map(([path, b]) => ({ path, size: b.length })) },
      data,
      openFile: (path) => choppy(files.get(path)!, 100_000),
      onProgress: p.on,
    });
    const file = sink.bytes();
    expect(written).toBe(file.length);
    p.check();
    expect(p.calls[p.calls.length - 1]).toEqual([file.length, file.length]);
    // The total was exact from the first call on (not an estimate corrected at the end).
    expect(new Set(p.calls.slice(0, -1).map(([, t]) => t))).toEqual(new Set([file.length]));

    // …and the file reads back, every file intact.
    const got = new Map<string, Uint8Array[]>();
    const read = await readBackupStream(memSource(file), withPassword ? 'pw' : null, {
      sinkFor: (path) => {
        got.set(path, []);
        return { write: async (b) => void got.get(path)!.push(b.slice()), close() {} };
      },
    });
    expect(read.data).toEqual(data);
    for (const [path, b] of files) expect(concatBytes(...(got.get(path) ?? []))).toEqual(b);
  });

  it('backupStreamSize: header + frames (5 + payload + 16), END = 25', () => {
    expect(backupStreamSize(10, 0, [])).toBe(64 + (5 + 10 + 16) + 25);
    expect(backupStreamSize(10, CHUNK + 1, [0, CHUNK])).toBe(64 + 31 + (2 * 21 + CHUNK + 1) + 0 + (21 + CHUNK) + 25);
  });

  async function phone() {
    const deps = makeTestDeps({ now: SAMPLE_NOW });
    await loadTestSample(deps);
    const backup: BackupDeps = { db: deps.db, files: backupFilesOf(deps.files), rng: testRng, now: () => deps.clock.now(), kdfIterations: KDF };
    return { deps, backup };
  }

  it.each([
    ['no password', null],
    ['with a password', 'manga'],
  ])('buildBackup (%s): progress ends at made.size / made.size', async (_, password) => {
    const { backup } = await phone();
    const out = memOutputs();
    const p = progressLog();
    const made = await buildBackup(backup, out.output, { password }, undefined, p.on);
    p.check();
    expect(p.calls[p.calls.length - 1]).toEqual([made.size, made.size]);
    expect(out.store.get(made.uri)!.length).toBe(made.size);
  });

  it('"Save to a folder": one progress over making + copying, ends at 100 % after the copy', async () => {
    const { backup } = await phone();
    const out = memOutputs();
    const folder = makeFakeFolder();
    const p = progressLog();
    let copiedWhenDone = -1;
    const actions = makeBackupActions({
      ...backup,
      ...noWeekly,
      pickFolder: async () => ({
        write: async (name, from) => {
          const savedAs = await folder.write(name, from);
          copiedWhenDone = p.calls.length;
          return savedAs;
        },
      }),
      pickFile: async () => null,
      openInput: out.openInput,
      output: out.output,
      share: async () => true,
    });
    const r = await actions.backUpToFolder({ password: null }, undefined, p.on);
    if (r.where !== 'folder') throw new Error(r.where);
    p.check();
    const size = r.made.size;
    // Making the file ends at half; the copy fills the second half.
    expect(p.calls.some(([d, t]) => d === size && t === 2 * size)).toBe(true);
    expect(p.calls.slice(copiedWhenDone - 1).every(([d]) => d >= size)).toBe(true);
    expect(p.calls[p.calls.length - 1]).toEqual([2 * size, 2 * size]);
  });

  it('restore read: progress counts the file\'s bytes and ends at (size, size)', async () => {
    const { backup } = await phone();
    const out = memOutputs();
    const made = await buildBackup(backup, out.output, { password: 'pw' });
    const other = makeTestDeps();
    const p = progressLog();
    await openBackup({ db: other.db, files: backupFilesOf(other.files) }, memSource(out.store.get(made.uri)!), 'pw', undefined, p.on);
    p.check();
    expect(p.calls[p.calls.length - 1]).toEqual([made.size, made.size]);
  });

  it('the log line says size, time and MB/s', async () => {
    const { backup } = await phone();
    const out = memOutputs();
    const lines: string[] = [];
    const actions = makeBackupActions({ ...backup, ...noWeekly, pickFolder: async () => null, pickFile: async () => null, openInput: out.openInput, output: out.output, share: async () => false, log: (l) => lines.push(l) });
    await actions.backUpAndShare({ password: 'pw' });
    expect(lines).toEqual([expect.stringMatching(/^backup made \(password\): \d+\.\d MB in \d+\.\d s \(\d+\.\d MB\/s\)$/)]);
  });
});

describe('the screen can draw while a backup is read', () => {
  it('uiBreather gives timers a turn once its interval passed', async () => {
    const breathe = uiBreather(0);
    let fired = false;
    setTimeout(() => (fired = true), 0);
    await breathe();
    expect(fired).toBe(true);
  });

  it('a JS-codec read of 24 MB with a password lets a 10 ms timer tick while it runs', async () => {
    installCodec(jsCodec);
    const key = await newBackupKey('pw', testRng, KDF);
    const big = fill(24 * 1024 * 1024, 3);
    const sink = collect();
    await writeBackupStream({
      sink,
      header: writeHeader(key, testRng),
      key,
      manifest: { createdAt: '2026-12-09T10:00:00.000+07:00', appVersion: null, counts: { notes: 0, files: 1 }, files: [{ path: 'photos/v.jpg', size: big.length }] },
      data: new Uint8Array(0),
      openFile: () => memSource(big),
    });
    const file = sink.bytes();
    let ticks = 0;
    const timer = setInterval(() => ticks++, 10);
    const t0 = Date.now();
    try {
      // memSource / the sink resolve as microtasks only: without the breather no timer could run until the end.
      await readBackupStream(memSource(file), 'pw', { sinkFor: () => ({ write: async () => {}, close() {} }) });
    } finally {
      clearInterval(timer);
    }
    const ms = Date.now() - t0;
    if (ms > 200) expect(ticks).toBeGreaterThan(0);
  }, 60_000);
});

describe('which path the byte work takes (logged on the phone)', () => {
  it('codec: native when the self-check passes; JS with the reason otherwise', async () => {
    expect(await codecStatus()).toEqual({ engine: 'js', why: 'not installed' });
    installCodec(makeCodec(null));
    expect(await codecStatus()).toEqual({ engine: 'js', why: 'no module' });
    installCodec(makeCodec(nodeNativeCodec));
    expect(await codecStatus()).toEqual({ engine: 'native' });
  });

  it.each([
    ['crc32', { crc32: async () => 1 }],
    ['sha256Hex', { sha256Hex: async () => '00' }],
    ['aesGcmSeal', { aesGcmSeal: async (_k: Uint8Array, _n: Uint8Array, _a: Uint8Array, p: Uint8Array) => p }],
    ['aesGcmOpen', { aesGcmOpen: async () => new Uint8Array(0) }],
  ] as [string, Partial<NativeCodec>][])('a wrong %s is named', async (step, broken) => {
    const n = { ...nodeNativeCodec, ...broken };
    expect(await nativeCodecProblem(n)).toBe(step);
    installCodec(makeCodec(n));
    expect(await codecStatus()).toEqual({ engine: 'js', why: step });
  });

  it('a native function that throws is named with its message', async () => {
    const n: NativeCodec = { ...nodeNativeCodec, inflateRaw: async () => Promise.reject(new Error('no such function')) };
    expect(await nativeCodecProblem(n)).toBe('throw:inflateRaw: no such function');
    expect(await nativeCodecProblem(nodeNativeCodec)).toBeNull();
  });

  it('pbkdf2: native / JS with the reason', async () => {
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'not installed' });
    installPbkdf2(makePbkdf2(null));
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'no module' });
    installPbkdf2(makePbkdf2({ pbkdf2Sha256: async () => 'ab' }));
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'vector 0' });
    installPbkdf2(makePbkdf2({ pbkdf2Sha256: async () => Promise.reject(new Error('boom')) }));
    expect(await kdfStatus()).toEqual({ engine: 'js', why: 'throw:vector 0: boom' });
  });
});
