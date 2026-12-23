/**
 * The backup file (product.md §3.13, S-20), FORMAT VERSION 1: a fixed 64-byte header, then a stream of
 * frames of at most 1 MiB each, so a backup / restore of 500 MB never holds more than a few MiB in memory (a zip held
 * whole in memory ran out of memory restoring 130 MB — A002, whose format 2 this is). stream.ts writes / reads the frames.
 *
 * Header:
 *   0  magic "CHIBAK" (6)          28 base nonce (12)             — zeros without a password
 *   6  format version (1) = 1      40 key check (16)              — sha256("starter-key-check" ‖ key)[0..16]; zeros
 *   7  KDF id (1): 0 = no password, 1 = PBKDF2-SHA256              56 header checksum (8) = sha256(bytes 0..56)[0..8]
 *   8  KDF cost (u32 BE)
 *  12  salt (16)
 * Frame: [type u8][body length u32 BE][body]
 *   no password: body = payload ‖ sha256(index u32 ‖ type ‖ payload)[0..16]          (integrity)
 *   password:    body = AES-256-GCM(key, nonce_i, aad = header ‖ index u32 ‖ type, payload) = ciphertext ‖ tag(16)
 *                nonce_i = base nonce with its last 4 bytes XOR index (u32 BE)                  (STREAM construction)
 * The index in every check / AAD and a final END frame make reordered, dropped or truncated frames fail.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { codec } from './codec';
import { pbkdf2Sha256 } from './kdf';

/** STARTER: 6 letters of the app's own (a file of another app is refused before any password is asked). */
export const MAGIC = utf8ToBytes('STRBAK');
export const FORMAT_VERSION = 1;
export const KDF_NONE = 0;
export const KDF_PBKDF2_SHA256 = 1;
export const HEADER_LENGTH = 64;
const SALT_LEN = 16;
export const NONCE_LEN = 12;
const CHECK_LEN = 16;
/** Tag / check bytes at the end of every frame body. */
export const FRAME_TAG = 16;
/** Payload bytes per frame. */
export const CHUNK = 1024 * 1024;
/** Frame type + body length. */
export const FRAME_HEAD = 5;

/**
 * Password → key cost. PBKDF2 runs in native code on the phone (./kdf.ts; JS took 14 min on the A13 for 310 000 —
 * A008 B-101). TODO(A13): time native deriveKey on the A13 release build before raising it (OWASP 2023: 600 000).
 */
export const BACKUP_KDF = { id: KDF_PBKDF2_SHA256, iterations: 310_000 } as const;

export type BackupErrorCode =
  /** "This file isn't a backup of this app". */
  | 'not_backup'
  /** "This backup is from a newer version — update the app first". */
  | 'newer_version'
  /** Damaged / cut-off file. */
  | 'corrupt'
  /** "Wrong password". */
  | 'wrong_password'
  /** The file has a password and none was given (S-20 asks for it). */
  | 'password_needed'
  /** "Not enough storage to create the backup" / to restore it. */
  | 'no_space'
  /** The weekly backup's folder (or its permission) is gone: "Choose it again" (A010). */
  | 'folder_gone';

export class BackupError extends Error {
  constructor(
    readonly code: BackupErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'BackupError';
  }
}

/** An OS / SQLite error that means the phone is full (ENOSPC from a file copy, SQLITE_FULL from the database). */
export const looksLikeNoSpace = (e: unknown): boolean =>
  /ENOSPC|no space left|SQLITE_FULL|disk is full|not enough (storage|space)/i.test(String((e as Error | null)?.message ?? e));

export type Rng = (length: number) => Uint8Array;

export interface BackupKey {
  kdf: number;
  iterations: number;
  salt: Uint8Array;
  key: Uint8Array;
}

export async function deriveKey(password: string, salt: Uint8Array, iterations: number = BACKUP_KDF.iterations, kdf: number = BACKUP_KDF.id): Promise<BackupKey> {
  if (kdf !== KDF_PBKDF2_SHA256) throw new BackupError('newer_version', `unknown kdf ${kdf}`);
  const key = await pbkdf2Sha256(utf8ToBytes(password.normalize('NFC')), salt, iterations, 32);
  return { kdf, iterations, salt, key };
}

/** New random salt + key for this backup's password. */
export function newBackupKey(password: string, rng: Rng, iterations: number = BACKUP_KDF.iterations): Promise<BackupKey> {
  return deriveKey(password, rng(SALT_LEN), iterations);
}

const keyCheck = (key: Uint8Array) => sha256(concatBytes(utf8ToBytes('starter-key-check'), key)).slice(0, CHECK_LEN);

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

export interface BackupHeader {
  version: number;
  kdf: number;
  iterations: number;
  salt: Uint8Array;
  nonce: Uint8Array;
  check: Uint8Array;
  /** The 64 header bytes (AAD of every encrypted frame). */
  bytes: Uint8Array;
}

/** The header of a new file; `k` null = no password. */
export function writeHeader(k: BackupKey | null, rng: Rng): Uint8Array {
  const h = new Uint8Array(HEADER_LENGTH);
  h.set(MAGIC, 0);
  h[6] = FORMAT_VERSION;
  h[7] = k ? k.kdf : KDF_NONE;
  if (k) {
    new DataView(h.buffer).setUint32(8, k.iterations, false);
    h.set(k.salt, 12);
    h.set(rng(NONCE_LEN), 28);
    h.set(keyCheck(k.key), 40);
  }
  h.set(sha256(h.subarray(0, 56)).subarray(0, 8), 56);
  return h;
}

/** Reads and checks the 64 header bytes (S-20 then knows whether to ask for the password). */
export function readHeader(head: Uint8Array): BackupHeader {
  if (head.length < MAGIC.length || !equalBytes(head.subarray(0, MAGIC.length), MAGIC)) throw new BackupError('not_backup');
  if (head.length < HEADER_LENGTH) throw new BackupError('corrupt', 'too short');
  const version = head[6]!;
  if (!equalBytes(head.subarray(56, 64), sha256(head.subarray(0, 56)).subarray(0, 8))) throw new BackupError('corrupt', 'header');
  if (version > FORMAT_VERSION) throw new BackupError('newer_version');
  if (version < 1) throw new BackupError('corrupt', 'version');
  const kdf = head[7]!;
  if (kdf !== KDF_NONE && kdf !== KDF_PBKDF2_SHA256) throw new BackupError('newer_version', 'kdf');
  const iterations = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(8, false);
  if (kdf !== KDF_NONE && iterations < 1) throw new BackupError('corrupt', 'iterations');
  return {
    version,
    kdf,
    iterations,
    salt: head.slice(12, 12 + SALT_LEN),
    nonce: head.slice(28, 28 + NONCE_LEN),
    check: head.slice(40, 40 + CHECK_LEN),
    bytes: head.slice(0, HEADER_LENGTH),
  };
}

/** The password's key for this file; 'wrong_password' when it doesn't match the file's key check. */
export async function keyForHeader(h: BackupHeader, password: string): Promise<BackupKey> {
  if (h.kdf === KDF_NONE) throw new BackupError('corrupt', 'no password on this file');
  const k = await deriveKey(password, h.salt, h.iterations, h.kdf);
  if (!equalBytes(keyCheck(k.key), h.check)) throw new BackupError('wrong_password');
  return k;
}

// ---------------------------------------------------------------- frame protection

/** index u32 BE ‖ type. */
function frameId(index: number, type: number): Uint8Array {
  const b = new Uint8Array(5);
  new DataView(b.buffer).setUint32(0, index >>> 0, false);
  b[4] = type;
  return b;
}

function nonceFor(base: Uint8Array, index: number): Uint8Array {
  const n = base.slice();
  const v = new DataView(n.buffer);
  v.setUint32(8, (v.getUint32(8, false) ^ index) >>> 0, false);
  return n;
}

async function plainCheck(index: number, type: number, payload: Uint8Array): Promise<Uint8Array> {
  const hex = await codec().sha256Hex(concatBytes(frameId(index, type), payload));
  const out = new Uint8Array(FRAME_TAG);
  for (let i = 0; i < FRAME_TAG; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** How one file's frames are sealed / opened: no password (integrity check) or a key (AES-GCM). */
export interface FrameCrypto {
  seal(index: number, type: number, payload: Uint8Array): Promise<Uint8Array>;
  /** The payload, or null when the frame was changed (or the key is wrong). */
  open(index: number, type: number, body: Uint8Array): Promise<Uint8Array | null>;
}

export function frameCrypto(header: Uint8Array, key: BackupKey | null): FrameCrypto {
  if (!key) {
    return {
      async seal(index, type, payload) {
        return concatBytes(payload, await plainCheck(index, type, payload));
      },
      async open(index, type, body) {
        if (body.length < FRAME_TAG) return null;
        const payload = body.subarray(0, body.length - FRAME_TAG);
        return equalBytes(await plainCheck(index, type, payload), body.subarray(body.length - FRAME_TAG)) ? payload : null;
      },
    };
  }
  const base = header.subarray(28, 28 + NONCE_LEN);
  const aad = (index: number, type: number) => concatBytes(header, frameId(index, type));
  return {
    seal: (index, type, payload) => codec().gcmSeal(key.key, nonceFor(base, index), aad(index, type), payload),
    open: (index, type, body) => (body.length < FRAME_TAG ? Promise.resolve(null) : codec().gcmOpen(key.key, nonceFor(base, index), aad(index, type), body)),
  };
}

/**
 * The derived key as stored on this phone only (settings `device.backupKey`, never in a backup): lets the weekly
 * automatic backup encrypt without asking for the password (A010 auto.ts).
 */
export function keyToJson(k: BackupKey): string {
  const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return JSON.stringify({ kdf: k.kdf, iterations: k.iterations, salt: hex(k.salt), key: hex(k.key) });
}

export function keyFromJson(json: string | null | undefined): BackupKey | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json) as { kdf: number; iterations: number; salt: string; key: string };
    const bytes = (h: string) => {
      if (typeof h !== 'string' || !/^([0-9a-f]{2})*$/i.test(h)) throw new Error('hex');
      return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
    };
    const key = bytes(o.key);
    const salt = bytes(o.salt);
    if (key.length !== 32 || !salt.length || !Number.isInteger(o.iterations) || !Number.isInteger(o.kdf)) return null;
    return { kdf: o.kdf, iterations: o.iterations, salt, key };
  } catch {
    return null;
  }
}
