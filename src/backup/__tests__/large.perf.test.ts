/** @jest-environment node */
/**
 * Memory of a 500 MB backup + restore (streamed), on REAL files (the machine's temp folder): 500 notes with a photo
 * (≈ 400 KB photos + 512 px thumbs) + 10 notes with a 30 MB attachment (an app's videos / PDFs). Samples the process memory every 10 ms and
 * reports the peak growth over the start. Target (coordinator 2026-12-09): restore / backup of 500 MB with PSS under
 * ~250 MB on the A13 — here the JS side must stay a few MiB above the start, independent of the backup size.
 * Slow (writes ~1.5 GB to disk): runs only with PERF=1 — `PERF=1 npx jest large.perf`.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { insertNote, listNotes } from '@/db/repos/notes';
import { makeTestDb } from '@/db/testing/testDb';

import { buildBackup, openBackup, restoreBackup, type BackupFiles, type BackupOutput } from '../service';
import type { ByteSink, ByteSource } from '../stream';
import { testRng } from '../testing/fakes';

const RUN = process.env.PERF === '1';
const MB = 1024 * 1024;

function fileSource(abs: string): ByteSource {
  const fd = fs.openSync(abs, 'r');
  const size = fs.fstatSync(fd).size;
  let pos = 0;
  let closed = false;
  return {
    size,
    async read(max) {
      probe();
      const buf = new Uint8Array(Math.min(max, Math.max(0, size - pos)));
      const n = buf.length ? fs.readSync(fd, buf, 0, buf.length, pos) : 0;
      pos += n;
      return buf.subarray(0, n);
    },
    close() {
      if (!closed) fs.closeSync(fd);
      closed = true;
    },
  };
}

function fileSink(abs: string): ByteSink {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const fd = fs.openSync(abs, 'w');
  let closed = false;
  return {
    async write(b) {
      probe();
      fs.writeSync(fd, b);
    },
    close() {
      if (!closed) fs.closeSync(fd);
      closed = true;
    },
  };
}

function diskFiles(root: string): BackupFiles {
  const abs = (p: string) => path.join(root, ...p.split('/'));
  const walk = (dir: string, rel: string, out: string[]) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/${e.name}`, out);
      else out.push(`${rel}/${e.name}`);
    }
  };
  return {
    list(r) {
      const d = abs(r);
      if (!fs.existsSync(d)) return [];
      const out: string[] = [];
      walk(d, r, out);
      return out;
    },
    dirSize: () => 0,
    size: (p) => (fs.existsSync(abs(p)) ? fs.statSync(abs(p)).size : 0),
    openRead: (p) => fileSource(abs(p)),
    openWrite: (p) => fileSink(abs(p)),
    deleteDir: (p) => fs.rmSync(abs(p), { recursive: true, force: true }),
    exists: (p) => fs.existsSync(abs(p)),
    deleteFile: (p) => fs.rmSync(abs(p), { force: true }),
    async moveDir(from, to) {
      if (!fs.existsSync(abs(from))) return;
      fs.rmSync(abs(to), { recursive: true, force: true });
      fs.mkdirSync(path.dirname(abs(to)), { recursive: true });
      fs.renameSync(abs(from), abs(to));
    },
    freeBytes: () => 50_000 * MB,
  };
}

/** Writes `size` bytes of non-repeating-looking data without holding them in memory. */
function writeBig(abs: string, size: number, seed: number) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const fd = fs.openSync(abs, 'w');
  const block = new Uint8Array(MB);
  for (let left = size, k = 0; left > 0; k++) {
    for (let i = 0; i < block.length; i += 4096) block[i] = (seed + k + i) & 0xff;
    const n = Math.min(left, block.length);
    fs.writeSync(fd, block, 0, n);
    left -= n;
  }
  fs.closeSync(fd);
}

/**
 * Peak of (JS heap + array buffers) and RSS above the value when started. Sampled on every read / write of the
 * streams (a timer would never fire: the fake disk I/O is synchronous inside the awaits).
 */
let probe: () => void = () => {};
function sampler() {
  const now = () => {
    const m = process.memoryUsage();
    return { js: m.heapUsed + m.arrayBuffers, rss: m.rss };
  };
  const start = now();
  let peakJs = 0;
  let peakRss = 0;
  let n = 0;
  probe = () => {
    if (n++ % 8) return;
    // With --expose-gc: measure what is really held, not garbage the collector hasn't reached yet.
    if (process.env.PERF_GC === '1') global.gc?.();
    const m = now();
    peakJs = Math.max(peakJs, m.js - start.js);
    peakRss = Math.max(peakRss, m.rss - start.rss);
  };
  return () => {
    probe = () => {};
    return { peakJsMB: Math.round((peakJs / MB) * 10) / 10, peakRssMB: Math.round((peakRss / MB) * 10) / 10, samples: Math.ceil(n / 8) };
  };
}

(RUN ? describe : describe.skip)('500 MB backup + restore, streamed (PERF=1)', () => {
  jest.setTimeout(600_000);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-perf-'));
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  it.each([
    ['no password', null],
    ['password (AES-GCM per frame, JS codec)', 'manga night'],
  ])('%s: memory stays flat', async (_, password) => {
    const srcRoot = path.join(base, `src-${password ? 'enc' : 'plain'}`);
    const db = makeTestDb();
    let total = 0;
    for (let i = 0; i < 500; i++) {
      const p = `photos/n-${String(i).padStart(4, '0')}.jpg`;
      writeBig(path.join(srcRoot, p), 400 * 1024, i);
      writeBig(path.join(srcRoot, p.replace('.jpg', '.thumb.jpg')), 40 * 1024, i + 7);
      total += 440 * 1024;
      insertNote(db, { title: `P${i % 30}`, body: 'x'.repeat(100), amountCents: i, date: '2026-12-01', photoPath: p, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
    }
    for (let v = 0; v < 10; v++) {
      const p = `photos/n-big-${v}.jpg`;
      writeBig(path.join(srcRoot, p), 30 * MB, v);
      total += 30 * MB;
      insertNote(db, { title: `Big ${v}`, body: '', amountCents: null, date: '2026-12-02', photoPath: p, createdAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' });
    }
    const files = diskFiles(srcRoot);
    const outPath = path.join(base, `backup-${password ? 'enc' : 'plain'}.starterbackup`);
    const output = (): BackupOutput => ({ sink: fileSink(outPath), uri: outPath, discard: () => fs.rmSync(outPath, { force: true }) });

    global.gc?.();
    let stop = sampler();
    let t0 = Date.now();
    const made = await buildBackup({ db, files, rng: testRng, kdfIterations: 1000 }, output, { password });
    const backup = { ...stop(), seconds: (Date.now() - t0) / 1000, fileMB: Math.round(made.size / MB) };

    const dstRoot = path.join(base, `dst-${password ? 'enc' : 'plain'}`);
    const dstDb = makeTestDb();
    const dstFiles = diskFiles(dstRoot);
    global.gc?.();
    stop = sampler();
    t0 = Date.now();
    const opened = await openBackup({ db: dstDb, files: dstFiles }, fileSource(outPath), password);
    await restoreBackup({ db: dstDb, files: dstFiles, rng: testRng }, opened);
    const restore = { ...stop(), seconds: (Date.now() - t0) / 1000 };

    console.log(`[perf] ${_}: data ${Math.round(total / MB)} MB, file ${backup.fileMB} MB | backup peak JS +${backup.peakJsMB} MB, RSS +${backup.peakRssMB} MB, ${backup.seconds} s | restore peak JS +${restore.peakJsMB} MB, RSS +${restore.peakRssMB} MB, ${restore.seconds} s (samples ${backup.samples}/${restore.samples})`);
    expect(listNotes(dstDb)).toHaveLength(510);
    expect(fs.statSync(path.join(dstRoot, 'photos/n-big-9.jpg')).size).toBe(30 * MB);
    expect(backup.fileMB).toBeGreaterThanOrEqual(500);
    // Streaming: a few frames in flight, nowhere near the 500 MB of data.
    expect(backup.samples).toBeGreaterThan(100);
    expect(backup.peakJsMB).toBeLessThan(64);
    expect(restore.peakJsMB).toBeLessThan(64);
  });
});
