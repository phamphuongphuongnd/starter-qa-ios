/**
 * The backup as a stream of frames (see format.ts): never more than one frame (≤ 1 MiB) of a photo / video in
 * memory, whatever the size of the backup. Frames, in order:
 *   MANIFEST  JSON: app, format, schema, time, counts, the files (path + size, in the order they follow), data size
 *   DATA      data.json (the rows; repos/data `dumpJson`), in ≤ 1 MiB pieces
 *   FILE      each listed file's bytes, in ≤ 1 MiB pieces, file after file (an empty file has no frame)
 *   END       u32 BE = number of frames before it
 * The reader checks every frame as it arrives (integrity / AES-GCM tag, index, expected type), refuses anything
 * oversized, missing, extra or cut off, and hands file bytes to sinks (the restore's staging folder) as it goes.
 */
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { assertAppPath } from '@/db/services/paths';

import journal from '../../drizzle/meta/_journal.json';
import { BackupError, CHUNK, FRAME_HEAD, FRAME_TAG, HEADER_LENGTH, KDF_NONE, frameCrypto, keyForHeader, readHeader, type BackupHeader, type BackupKey, type FrameCrypto } from './format';

/** Database schema version = number of migrations this app ships. A file from a newer schema can't be restored. */
export const SCHEMA_VERSION = journal.entries.length;
/** STARTER: the app's short name (a backup of another app is refused as not_backup). */
export const APP_ID = 'starter';
export const STREAM_FORMAT = 1;

export const F_MANIFEST = 1;
export const F_DATA = 2;
export const F_FILE = 3;
export const F_END = 4;

/** data.json larger than this is not a real backup of this app (a crafted file must not make us allocate GBs). */
export const MAX_DATA_BYTES = 64 * 1024 * 1024;
const MAX_BODY = CHUNK + FRAME_TAG;

/** Reads up to `max` bytes from the current position ([] at the end). */
export interface ByteSource {
  readonly size: number;
  read(max: number): Promise<Uint8Array>;
  close(): void;
}

/** Appends bytes; resolves once they are written. */
export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
  close(): void;
}

/** Rows per table (settings left out) — repos/data `DataJsonCounts`. */
export type BackupCounts = Partial<Record<string, number>>;

export interface Manifest {
  app: typeof APP_ID;
  format: number;
  schema: number;
  createdAt: string;
  appVersion: string | null;
  counts: BackupCounts & { files: number };
  /** Files in the order their frames follow. */
  files: { path: string; size: number }[];
  dataSize: number;
}

export type OnProgress = (done: number, total: number) => void;

/**
 * Lets the screen draw between frames. A native codec call already gives the JS thread back while it runs, but the JS
 * fallback (and SQLite / small awaits) resolve as microtasks only, so without this a long run would never repaint
 * the progress bar. One macrotask break at most every `everyMs`.
 */
export function uiBreather(everyMs = 50): () => Promise<void> {
  let last = Date.now();
  return async () => {
    if (Date.now() - last < everyMs) return;
    await new Promise<void>((r) => setTimeout(r, 0));
    last = Date.now();
  };
}

/**
 * Exact size of the file `writeBackupStream` writes: header, then every frame = 5-byte head + payload + 16-byte tag
 * (integrity check or GCM tag); data and each file in ceil(size / CHUNK) frames; END carries 4 bytes. Lets the backup
 * progress run on real bytes and end at exactly 100 %.
 */
export function backupStreamSize(manifestBytes: number, dataBytes: number, fileSizes: readonly number[]): number {
  const framed = (n: number) => Math.ceil(n / CHUNK) * (FRAME_HEAD + FRAME_TAG) + n;
  return HEADER_LENGTH + (FRAME_HEAD + manifestBytes + FRAME_TAG) + framed(dataBytes) + fileSizes.reduce((sum, n) => sum + framed(n), 0) + (FRAME_HEAD + 4 + FRAME_TAG);
}

// ---------------------------------------------------------------- write

export interface WriteInput {
  sink: ByteSink;
  /** From format.ts `writeHeader`. */
  header: Uint8Array;
  key: BackupKey | null;
  manifest: Omit<Manifest, 'app' | 'format' | 'schema' | 'dataSize' | 'files'> & { files: { path: string; size: number }[] };
  data: Uint8Array;
  openFile: (path: string) => ByteSource;
  onProgress?: OnProgress;
  /** Tests only: a file as another app / a newer version of this app would write it. */
  as?: { app?: string; schema?: number };
}

/**
 * Writes the whole file to `sink`, one frame at a time. Returns the number of bytes written (= `backupStreamSize`).
 * Progress = bytes written of that exact size, after every frame; the last call is (size, size).
 */
export async function writeBackupStream(input: WriteInput): Promise<number> {
  const crypto = frameCrypto(input.header, input.key);
  const breathe = uiBreather();
  let index = 0;
  let written = 0;
  let total = 0;
  const out = async (b: Uint8Array) => {
    await input.sink.write(b);
    written += b.length;
  };
  const frame = async (type: number, payload: Uint8Array) => {
    const body = await crypto.seal(index, type, payload);
    const head = new Uint8Array(FRAME_HEAD);
    head[0] = type;
    new DataView(head.buffer).setUint32(1, body.length, false);
    await out(head);
    await out(body);
    index++;
    input.onProgress?.(written, Math.max(total, written));
    await breathe();
  };

  const manifest: Manifest = {
    ...input.manifest,
    app: (input.as?.app ?? APP_ID) as typeof APP_ID,
    format: STREAM_FORMAT,
    schema: input.as?.schema ?? SCHEMA_VERSION,
    dataSize: input.data.length,
  };
  for (const f of manifest.files) assertAppPath(f.path);
  const mbytes = utf8ToBytes(JSON.stringify(manifest));
  if (mbytes.length > CHUNK) throw new Error('backup manifest too large');
  total = backupStreamSize(mbytes.length, input.data.length, manifest.files.map((f) => f.size));
  await out(input.header);
  input.onProgress?.(written, total);
  await frame(F_MANIFEST, mbytes);
  for (let at = 0; at < input.data.length; at += CHUNK) await frame(F_DATA, input.data.subarray(at, at + CHUNK));

  for (const f of manifest.files) {
    const src = input.openFile(f.path);
    try {
      for (let left = f.size; left > 0; ) {
        // Always full CHUNK pieces (a short read is topped up) so the frame count — and the size — are exact.
        const want = Math.min(CHUNK, left);
        let piece = await src.read(want);
        while (piece.length < want) {
          const more = await src.read(want - piece.length);
          if (more.length === 0) throw new Error(`file changed while backing up: ${f.path}`);
          piece = concatBytes(piece, more);
        }
        await frame(F_FILE, piece.length > want ? piece.subarray(0, want) : piece);
        left -= want;
      }
    } finally {
      src.close();
    }
  }
  const end = new Uint8Array(4);
  new DataView(end.buffer).setUint32(0, index, false);
  await frame(F_END, end);
  // Equal unless this function and backupStreamSize disagree (a test checks they don't); 100 % either way.
  input.onProgress?.(written, written);
  return written;
}

// ---------------------------------------------------------------- read

/** Exactly `n` bytes (fewer = the file was cut off). */
async function readExact(src: ByteSource, n: number): Promise<Uint8Array> {
  const first = await src.read(n);
  if (first.length === n) return first;
  const parts = [first];
  let got = first.length;
  while (got < n) {
    const more = await src.read(n - got);
    if (more.length === 0) throw new BackupError('corrupt', 'cut off');
    parts.push(more);
    got += more.length;
  }
  return concatBytes(...parts);
}

/** Header only (64 bytes): is it a backup, can this app open it, does it need a password? */
export async function readStreamHeader(src: ByteSource): Promise<BackupHeader> {
  // A source may give fewer bytes than asked (ByteSource.read): read on until 64 bytes or the end. A shorter file is
  // left to readHeader to refuse (corrupt / not a backup). B-STR-1: one top-up only refused a good file read in ≤ 31-byte pieces.
  const parts: Uint8Array[] = [];
  let got = 0;
  while (got < HEADER_LENGTH) {
    const more = await src.read(HEADER_LENGTH - got);
    if (more.length === 0) break;
    parts.push(more);
    got += more.length;
  }
  return readHeader(parts.length === 1 ? parts[0]! : concatBytes(...parts));
}

function checkManifest(m: Manifest): Manifest {
  if (!m || typeof m !== 'object' || m.app !== APP_ID) throw new BackupError('not_backup');
  if (m.format > STREAM_FORMAT || m.schema > SCHEMA_VERSION) throw new BackupError('newer_version');
  if (m.format !== STREAM_FORMAT || !(m.schema >= 1)) throw new BackupError('corrupt', 'manifest');
  if (!Number.isInteger(m.dataSize) || m.dataSize < 0 || m.dataSize > MAX_DATA_BYTES || !Array.isArray(m.files)) throw new BackupError('corrupt', 'manifest');
  const seen = new Set<string>();
  for (const f of m.files) {
    try {
      assertAppPath(f.path);
    } catch {
      throw new BackupError('corrupt', 'path');
    }
    if (seen.has(f.path) || !Number.isSafeInteger(f.size) || f.size < 0) throw new BackupError('corrupt', 'manifest file');
    seen.add(f.path);
  }
  return m;
}

export interface ReadOutput {
  header: BackupHeader;
  manifest: Manifest;
  /** data.json bytes (small: rows only). */
  data: Uint8Array;
}

export interface ReadHooks {
  /** After the manifest, before any file byte: space check etc. (throw to stop). */
  onManifest?: (m: Manifest) => void;
  /** Where a listed file's bytes go (the staging folder). */
  sinkFor: (path: string) => ByteSink;
  onProgress?: OnProgress;
}

/**
 * Reads and checks the whole file, streaming file bytes into `hooks.sinkFor(path)`. Throws BackupError not_backup /
 * newer_version / password_needed / wrong_password / corrupt; the caller removes what its sinks wrote on failure.
 */
export async function readBackupStream(src: ByteSource, password: string | null, hooks: ReadHooks): Promise<ReadOutput> {
  const header = await readStreamHeader(src);
  let key: BackupKey | null = null;
  if (header.kdf !== KDF_NONE) {
    if (!password) throw new BackupError('password_needed');
    key = await keyForHeader(header, password);
  }
  const crypto: FrameCrypto = frameCrypto(header.bytes, key);
  const breathe = uiBreather();
  let index = 0;
  let done = HEADER_LENGTH;

  const next = async (expect: number): Promise<Uint8Array> => {
    const head = await readExact(src, FRAME_HEAD);
    const type = head[0]!;
    const len = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(1, false);
    if (type !== expect || len > MAX_BODY || len < FRAME_TAG) throw new BackupError('corrupt', `frame ${index}`);
    const body = await readExact(src, len);
    const payload = await crypto.open(index, type, body);
    if (!payload) throw new BackupError('corrupt', `frame ${index} check`);
    index++;
    done += FRAME_HEAD + len;
    hooks.onProgress?.(done, src.size);
    await breathe();
    return payload;
  };

  let manifest: Manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(await next(F_MANIFEST))) as Manifest;
  } catch (e) {
    throw e instanceof BackupError ? e : new BackupError('corrupt', 'manifest json');
  }
  checkManifest(manifest);
  hooks.onManifest?.(manifest);

  const data = new Uint8Array(manifest.dataSize);
  for (let at = 0; at < manifest.dataSize; ) {
    const piece = await next(F_DATA);
    if (piece.length === 0 || at + piece.length > manifest.dataSize) throw new BackupError('corrupt', 'data size');
    data.set(piece, at);
    at += piece.length;
  }

  for (const f of manifest.files) {
    const sink = hooks.sinkFor(f.path);
    try {
      for (let left = f.size; left > 0; ) {
        const piece = await next(F_FILE);
        if (piece.length === 0 || piece.length > left) throw new BackupError('corrupt', 'file size');
        await sink.write(piece);
        left -= piece.length;
      }
    } finally {
      sink.close();
    }
  }

  const endAt = index;
  const end = await next(F_END);
  if (end.length !== 4 || new DataView(end.buffer, end.byteOffset, 4).getUint32(0, false) !== endAt) throw new BackupError('corrupt', 'end');
  if ((await src.read(1)).length !== 0) throw new BackupError('corrupt', 'bytes after the end');
  return { header, manifest, data };
}
