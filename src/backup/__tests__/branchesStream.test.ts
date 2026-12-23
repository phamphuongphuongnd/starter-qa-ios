/** @jest-environment node */
/**
 * White-box branch tests for stream.ts. Damaged files are built frame by frame here (valid header, valid integrity
 * checks) so that ONE field is wrong at a time: the reader must refuse each with the right BackupError — and never
 * hand a byte of a later file to a sink — while a well-formed file of the same shape reads back.
 */
import { concatBytes } from '@noble/hashes/utils.js';

import { BackupError, CHUNK, FRAME_HEAD, FRAME_TAG, frameCrypto, newBackupKey, writeHeader, type BackupKey } from '../format';
import {
  APP_ID,
  F_DATA,
  F_END,
  F_FILE,
  F_MANIFEST,
  MAX_DATA_BYTES,
  SCHEMA_VERSION,
  STREAM_FORMAT,
  backupStreamSize,
  readBackupStream,
  readStreamHeader,
  uiBreather,
  writeBackupStream,
  type ByteSink,
  type ByteSource,
  type WriteInput,
} from '../stream';
import { bytes, memSource, testRng } from '../testing/fakes';

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
};

type Frame = [type: number, payload: Uint8Array] | { rawHead: Uint8Array; body: Uint8Array };

/** A file of these frames, each sealed for its index (no password), after a valid header. */
async function craft(frames: Frame[], tail: Uint8Array = new Uint8Array(0)): Promise<Uint8Array> {
  const header = writeHeader(null, testRng);
  const fc = frameCrypto(header, null);
  const parts: Uint8Array[] = [header];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    if (!Array.isArray(f)) {
      parts.push(f.rawHead, f.body);
      continue;
    }
    const [type, payload] = f;
    const body = await fc.seal(i, type, payload);
    const head = new Uint8Array(FRAME_HEAD);
    head[0] = type;
    new DataView(head.buffer).setUint32(1, body.length, false);
    parts.push(head, body);
  }
  parts.push(tail);
  return concatBytes(...parts);
}

const manifest = (over: Record<string, unknown> = {}) =>
  bytes(JSON.stringify({ app: APP_ID, format: STREAM_FORMAT, schema: SCHEMA_VERSION, createdAt: '2026-12-23T10:00:00', appVersion: '1.0.0', counts: { files: 0 }, files: [], dataSize: 0, ...over }));

/** Sinks that record what each path got and whether it was closed. */
function sinks() {
  const got = new Map<string, Uint8Array>();
  const closed: string[] = [];
  return {
    got,
    closed,
    sinkFor: (path: string): ByteSink => ({
      async write(b) {
        got.set(path, concatBytes(got.get(path) ?? new Uint8Array(0), b));
      },
      close: () => void closed.push(path),
    }),
  };
}

async function readCode(file: Uint8Array, password: string | null = null, s = sinks()): Promise<string> {
  try {
    await readBackupStream(memSource(file), password, { sinkFor: s.sinkFor });
  } catch (e) {
    return e instanceof BackupError ? `${e.code}:${e.message}` : `other:${(e as Error).message}`;
  }
  return 'ok';
}

describe('a crafted well-formed file reads back (the helper builds what writeBackupStream writes)', () => {
  it('manifest, 2 data frames, a file in 2 frames, end', async () => {
    const file = await craft([
      [F_MANIFEST, manifest({ dataSize: 5, files: [{ path: 'photos/a.jpg', size: 4 }] })],
      [F_DATA, bytes('ab')],
      [F_DATA, bytes('cde')],
      [F_FILE, bytes('wx')],
      [F_FILE, bytes('yz')],
      [F_END, u32(5)],
    ]);
    const s = sinks();
    const r = await readBackupStream(memSource(file), null, { sinkFor: s.sinkFor });
    expect(new TextDecoder().decode(r.data)).toBe('abcde');
    expect(new TextDecoder().decode(s.got.get('photos/a.jpg'))).toBe('wxyz');
    expect(s.closed).toEqual(['photos/a.jpg']);
  });
});

describe('checkManifest: each guard', () => {
  it.each([
    ['JSON null', bytes('null'), 'not_backup:not_backup'],
    ['a number', bytes('5'), 'not_backup:not_backup'],
    ['a string', bytes('"starter"'), 'not_backup:not_backup'],
    ['another app', manifest({ app: 'otherapp' }), 'not_backup:not_backup'],
    ['format 2', manifest({ format: STREAM_FORMAT + 1 }), 'newer_version:newer_version'],
    ['newer schema', manifest({ schema: SCHEMA_VERSION + 1 }), 'newer_version:newer_version'],
    ['format 0', manifest({ format: 0 }), 'corrupt:manifest'],
    ['schema 0', manifest({ schema: 0 }), 'corrupt:manifest'],
    ['schema missing (NaN compare)', manifest({ schema: undefined }), 'corrupt:manifest'],
    ['dataSize 1.5', manifest({ dataSize: 1.5 }), 'corrupt:manifest'],
    ['dataSize -1', manifest({ dataSize: -1 }), 'corrupt:manifest'],
    ['dataSize over the 64 MiB cap', manifest({ dataSize: MAX_DATA_BYTES + 1 }), 'corrupt:manifest'],
    ['files not an array', manifest({ files: { path: 'photos/a.jpg' } }), 'corrupt:manifest'],
    ['a path outside the app (..)', manifest({ files: [{ path: 'photos/../secret', size: 1 }] }), 'corrupt:path'],
    ['an absolute path', manifest({ files: [{ path: '/data/x', size: 1 }] }), 'corrupt:path'],
    ['the same path twice', manifest({ files: [{ path: 'photos/a.jpg', size: 1 }, { path: 'photos/a.jpg', size: 1 }] }), 'corrupt:manifest file'],
    ['size 1.5', manifest({ files: [{ path: 'photos/a.jpg', size: 1.5 }] }), 'corrupt:manifest file'],
    ['size -1', manifest({ files: [{ path: 'photos/a.jpg', size: -1 }] }), 'corrupt:manifest file'],
    ['size beyond 2^53', manifest({ files: [{ path: 'photos/a.jpg', size: 2 ** 60 }] }), 'corrupt:manifest file'],
  ])('%s → %s, no sink ever opened', async (_, m, code) => {
    const s = sinks();
    expect(await readCode(await craft([[F_MANIFEST, m], [F_END, u32(1)]]), null, s)).toBe(code);
    expect(s.closed).toEqual([]);
  });

  it('dataSize exactly the cap and an empty file of size 0 pass the manifest check (then the data is missing → cut off)', async () => {
    const s = sinks();
    const m = manifest({ dataSize: MAX_DATA_BYTES, files: [{ path: 'photos/e.jpg', size: 0 }] });
    expect(await readCode(await craft([[F_MANIFEST, m]]), null, s)).toBe('corrupt:cut off');
  });
});

describe('manifest frame: JSON errors become corrupt, BackupErrors stay as they are', () => {
  it('not JSON → corrupt "manifest json"', async () => {
    expect(await readCode(await craft([[F_MANIFEST, bytes('{not json')]]))).toBe('corrupt:manifest json');
  });
  it('first frame of another type → the frame error itself (corrupt "frame 0")', async () => {
    expect(await readCode(await craft([[F_DATA, manifest()]]))).toBe('corrupt:frame 0');
  });
  it('a damaged manifest frame → corrupt "frame 0 check"', async () => {
    const file = await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]]);
    file[64 + FRAME_HEAD + 2]! ^= 1;
    expect(await readCode(file)).toBe('corrupt:frame 0 check');
  });
});

describe('frame head guards', () => {
  const head = (type: number, len: number) => {
    const h = new Uint8Array(FRAME_HEAD);
    h[0] = type;
    new DataView(h.buffer).setUint32(1, len, false);
    return h;
  };
  it('body length below the tag → corrupt "frame 1"', async () => {
    const file = await craft([[F_MANIFEST, manifest()], { rawHead: head(F_END, FRAME_TAG - 1), body: new Uint8Array(FRAME_TAG - 1) }]);
    expect(await readCode(file)).toBe('corrupt:frame 1');
  });
  it('body length above 1 MiB + tag → corrupt "frame 1" before reading it', async () => {
    const file = await craft([[F_MANIFEST, manifest()], { rawHead: head(F_END, CHUNK + FRAME_TAG + 1), body: new Uint8Array(0) }]);
    expect(await readCode(file)).toBe('corrupt:frame 1');
  });
});

describe('data frames', () => {
  it('an empty data frame → corrupt "data size"', async () => {
    const file = await craft([[F_MANIFEST, manifest({ dataSize: 3 })], [F_DATA, new Uint8Array(0)], [F_END, u32(2)]]);
    expect(await readCode(file)).toBe('corrupt:data size');
  });
  it('more data than the manifest said → corrupt "data size"', async () => {
    const file = await craft([[F_MANIFEST, manifest({ dataSize: 3 })], [F_DATA, bytes('abcd')], [F_END, u32(2)]]);
    expect(await readCode(file)).toBe('corrupt:data size');
  });
  it('second piece overflows → corrupt "data size"', async () => {
    const file = await craft([[F_MANIFEST, manifest({ dataSize: 3 })], [F_DATA, bytes('ab')], [F_DATA, bytes('cd')], [F_END, u32(3)]]);
    expect(await readCode(file)).toBe('corrupt:data size');
  });
});

describe('file frames', () => {
  const m = manifest({ files: [{ path: 'photos/a.jpg', size: 3 }, { path: 'photos/b.jpg', size: 2 }] });
  it('an empty file frame → corrupt "file size"; the sink is closed; the next file never opened', async () => {
    const s = sinks();
    const file = await craft([[F_MANIFEST, m], [F_FILE, new Uint8Array(0)], [F_END, u32(2)]]);
    expect(await readCode(file, null, s)).toBe('corrupt:file size');
    expect(s.closed).toEqual(['photos/a.jpg']);
    expect(s.got.size).toBe(0);
  });
  it('a piece longer than what is left of the file → corrupt "file size"', async () => {
    const s = sinks();
    const file = await craft([[F_MANIFEST, m], [F_FILE, bytes('ab')], [F_FILE, bytes('cd')], [F_END, u32(3)]]);
    expect(await readCode(file, null, s)).toBe('corrupt:file size');
    expect(new TextDecoder().decode(s.got.get('photos/a.jpg'))).toBe('ab'); // the caller removes staging (service.ts)
    expect(s.got.has('photos/b.jpg')).toBe(false);
  });
});

describe('end frame and what follows it', () => {
  it('END of 3 bytes → corrupt "end"', async () => {
    expect(await readCode(await craft([[F_MANIFEST, manifest()], [F_END, new Uint8Array(3)]]))).toBe('corrupt:end');
  });
  it('END with the wrong frame count → corrupt "end"', async () => {
    expect(await readCode(await craft([[F_MANIFEST, manifest()], [F_END, u32(7)]]))).toBe('corrupt:end');
  });
  it('right END → ok; a byte after it → corrupt "bytes after the end"', async () => {
    expect(await readCode(await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]]))).toBe('ok');
    expect(await readCode(await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]], new Uint8Array([0])))).toBe('corrupt:bytes after the end');
  });
  it('no END at all (file stops after the manifest) → corrupt "cut off"', async () => {
    expect(await readCode(await craft([[F_MANIFEST, manifest()]]))).toBe('corrupt:cut off');
  });
});

/**
 * A source that hands out at most `step` bytes per read (a slow pipe / SAF stream) — allowed by ByteSource ("up to
 * `max` bytes"). `firstWhole`: the first read (the header) is answered in full.
 */
function dribble(data: Uint8Array, step: number, firstWhole = false): ByteSource {
  const inner = memSource(data);
  let first = firstWhole;
  return {
    size: data.length,
    read: (max) => {
      const n = first ? max : Math.min(max, step);
      first = false;
      return inner.read(n);
    },
    close: () => inner.close(),
  };
}

describe('readExact / readStreamHeader: short reads are topped up, a real end is "cut off"', () => {
  it('frames read 3 bytes at a time (readExact tops every short read up): the whole file still reads back', async () => {
    const file = await craft([[F_MANIFEST, manifest({ dataSize: 2 })], [F_DATA, bytes('hi')], [F_END, u32(2)]]);
    const r = await readBackupStream(dribble(file, 3, true), null, sinks());
    expect(new TextDecoder().decode(r.data)).toBe('hi');
  });

  it('header read in two parts (40 + 24 bytes) → same header', async () => {
    const file = await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]]);
    const h = await readStreamHeader(dribble(file, 40));
    expect(h.bytes).toEqual(file.subarray(0, 64));
  });

  // B-STR-1 (fixed 23/12): the header used to be topped up only once, so ≤ 31-byte reads refused a good file.
  it('header from a source giving 20 bytes per read (20+20+20+4) → still the same header (B-STR-1)', async () => {
    const file = await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]]);
    const h = await readStreamHeader(dribble(file, 20));
    expect(h.bytes).toEqual(file.subarray(0, 64));
    expect((await readBackupStream(dribble(file, 3), null, sinks())).manifest.app).toBe(APP_ID);
  });

  it('a real 10-byte file read 3 bytes at a time → still corrupt "too short" (the loop stops at the end)', async () => {
    const file = await craft([[F_MANIFEST, manifest()]]);
    expect(await readCode(file.slice(0, 10))).toBe('corrupt:too short');
    await expect(readStreamHeader(dribble(file.slice(0, 10), 3))).rejects.toMatchObject({ code: 'corrupt', message: 'too short' });
  });

  it('an empty file (no piece at all) → not_backup', async () => {
    await expect(readStreamHeader(dribble(new Uint8Array(0), 3))).rejects.toMatchObject({ code: 'not_backup' });
  });

  it('cut inside a frame body after a partial read → corrupt "cut off"', async () => {
    const file = await craft([[F_MANIFEST, manifest({ dataSize: 40 })], [F_DATA, new Uint8Array(40)], [F_END, u32(2)]]);
    const cutAt = file.length - (FRAME_HEAD + 4 + FRAME_TAG) - 10; // 10 bytes short of the end of the data frame
    expect(await readCode(file.slice(0, cutAt))).toBe('corrupt:cut off');
  });

  it('cut inside the header → not a full header: corrupt "too short"', async () => {
    const file = await craft([[F_MANIFEST, manifest()], [F_END, u32(1)]]);
    expect(await readCode(file.slice(0, 50))).toBe('corrupt:too short');
  });
});

describe('password_needed / a password given for a plain file', () => {
  it('encrypted file, no password → password_needed; plain file with a password → ignored, ok', async () => {
    const key = await newBackupKey('pw', testRng, 10);
    const enc = await writeTo({ key });
    expect(await readCode(enc, null)).toBe('password_needed:password_needed');
    expect(await readCode(enc, '')).toBe('password_needed:password_needed');
    expect(await readCode(enc, 'pw')).toBe('ok');
    expect(await readCode(await writeTo({}), 'pw')).toBe('ok');
  });
});

// ---------------------------------------------------------------- write side

function memSinkOf() {
  const parts: Uint8Array[] = [];
  let closed = false;
  return {
    sink: {
      async write(b: Uint8Array) {
        parts.push(b.slice());
      },
      close: () => void (closed = true),
    } as ByteSink,
    all: () => concatBytes(...parts),
    writes: () => parts.length,
    closed: () => closed,
  };
}

async function writeTo(over: Partial<WriteInput> & { key?: BackupKey | null }): Promise<Uint8Array> {
  const out = memSinkOf();
  const key = over.key ?? null;
  await writeBackupStream({
    sink: out.sink,
    header: writeHeader(key, testRng),
    key,
    manifest: { createdAt: '2026-12-23T10:00:00', appVersion: null, counts: { files: 0 }, files: [] },
    data: bytes('{}'),
    openFile: () => {
      throw new Error('no files');
    },
    ...over,
  });
  return out.all();
}

describe('writeBackupStream branches', () => {
  it('a manifest over 1 MiB → error before a single byte is written', async () => {
    const out = memSinkOf();
    await expect(
      writeBackupStream({
        sink: out.sink,
        header: writeHeader(null, testRng),
        key: null,
        manifest: { createdAt: 'x', appVersion: 'v'.repeat(CHUNK + 1), counts: { files: 0 }, files: [] },
        data: new Uint8Array(0),
        openFile: () => memSource(new Uint8Array(0)),
      }),
    ).rejects.toThrow('backup manifest too large');
    expect(out.writes()).toBe(0);
  });

  it('a file that shrank while backing up → "file changed while backing up", its source closed', async () => {
    let closed = false;
    const shrunk: ByteSource = {
      size: 10,
      read: (() => {
        let n = 0;
        return async () => (n++ === 0 ? new Uint8Array(4) : new Uint8Array(0));
      })(),
      close: () => void (closed = true),
    };
    await expect(
      writeTo({ manifest: { createdAt: 'x', appVersion: null, counts: { files: 1 }, files: [{ path: 'photos/a.jpg', size: 10 }] }, openFile: () => shrunk }),
    ).rejects.toThrow('file changed while backing up: photos/a.jpg');
    expect(closed).toBe(true);
  });

  it('short reads are topped up; a source that returns MORE than asked is cut to the frame size; the file reads back exact', async () => {
    const content = new Uint8Array(10).map((_, i) => 65 + i);
    // first read: 3 bytes (short), then a read that hands 20 bytes (more than the 7 asked: a grown file)
    const reads = [content.subarray(0, 3), concatBytes(content.subarray(3), new Uint8Array(13).fill(0x5a))];
    const greedy: ByteSource = { size: 10, read: async () => reads.shift() ?? new Uint8Array(0), close: () => {} };
    const file = await writeTo({ manifest: { createdAt: 'x', appVersion: null, counts: { files: 1 }, files: [{ path: 'photos/a.jpg', size: 10 }] }, openFile: () => greedy });
    const plain = await writeTo({ manifest: { createdAt: 'x', appVersion: null, counts: { files: 1 }, files: [{ path: 'photos/a.jpg', size: 10 }] }, openFile: () => memSource(content) });
    expect(file.length).toBe(plain.length); // same exact size as a well-behaved source (backupStreamSize holds)
    expect(file.length).toBe(backupStreamSize(plain.length - backupStreamSize(0, 2, [10]), 2, [10]));
    const s = sinks();
    await readBackupStream(memSource(file), null, { sinkFor: s.sinkFor });
    expect(s.got.get('photos/a.jpg')).toEqual(content);
  });

  it('a whole-chunk read that is longer than asked (piece > want on the first read) is cut too', async () => {
    const content = new Uint8Array(5).fill(1);
    const greedy: ByteSource = { size: 5, read: async () => new Uint8Array(9).fill(1), close: () => {} };
    const file = await writeTo({ manifest: { createdAt: 'x', appVersion: null, counts: { files: 1 }, files: [{ path: 'photos/b.jpg', size: 5 }] }, openFile: () => greedy });
    const s = sinks();
    await readBackupStream(memSource(file), null, { sinkFor: s.sinkFor });
    expect(s.got.get('photos/b.jpg')).toEqual(content);
  });

  it('`as` absent → this app + current schema; `as` given → that app / schema (refused on read)', async () => {
    expect(await readCode(await writeTo({}))).toBe('ok');
    expect(await readCode(await writeTo({ as: { app: 'other' } }))).toBe('not_backup:not_backup');
    expect(await readCode(await writeTo({ as: { schema: SCHEMA_VERSION + 1 } }))).toBe('newer_version:newer_version');
    expect(await readCode(await writeTo({ as: {} }))).toBe('ok');
  });

  it('progress: with onProgress every frame reports and the last call is (size, size); without it nothing breaks', async () => {
    const calls: [number, number][] = [];
    const file = await writeTo({ onProgress: (d, t) => calls.push([d, t]) });
    expect(calls.at(-1)).toEqual([file.length, file.length]);
    expect(calls[0]).toEqual([64, file.length]);
  });

  it('a path outside the app in the manifest → refused before writing', async () => {
    const out = memSinkOf();
    await expect(
      writeBackupStream({
        sink: out.sink,
        header: writeHeader(null, testRng),
        key: null,
        manifest: { createdAt: 'x', appVersion: null, counts: { files: 1 }, files: [{ path: '../etc/passwd', size: 1 }] },
        data: new Uint8Array(0),
        openFile: () => memSource(new Uint8Array(1)),
      }),
    ).rejects.toThrow();
    expect(out.writes()).toBe(0);
  });
});

describe('uiBreather: gives the thread back only when everyMs has passed', () => {
  afterEach(() => jest.restoreAllMocks());

  it('within everyMs → no macrotask; after it → one setTimeout(0)', async () => {
    let now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const timeouts = jest.spyOn(global, 'setTimeout');
    const breathe = uiBreather(50);
    now = 1020;
    await breathe();
    expect(timeouts).not.toHaveBeenCalled();
    now = 1060;
    await breathe();
    expect(timeouts).toHaveBeenCalledTimes(1);
    now = 1070; // counted from the last break
    await breathe();
    expect(timeouts).toHaveBeenCalledTimes(1);
  });

  it('default everyMs is 50', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const timeouts = jest.spyOn(global, 'setTimeout');
    const breathe = uiBreather();
    now = 49;
    await breathe();
    expect(timeouts).not.toHaveBeenCalled();
    now = 50;
    await breathe();
    expect(timeouts).toHaveBeenCalledTimes(1);
  });
});
