/** @jest-environment node */
/**
 * White-box branch tests for format.ts: every if / ?: / && / || / ?? / default argument run both ways
 * (TESTCASES.md "Nhánh cần phủ"). Behaviour, not lines: each case checks the BackupError code or the value returned.
 */
import { sha256 } from '@noble/hashes/sha2.js';

import {
  BACKUP_KDF,
  BackupError,
  FRAME_TAG,
  HEADER_LENGTH,
  KDF_NONE,
  KDF_PBKDF2_SHA256,
  MAGIC,
  deriveKey,
  equalBytes,
  frameCrypto,
  keyForHeader,
  keyFromJson,
  keyToJson,
  looksLikeNoSpace,
  newBackupKey,
  readHeader,
  writeHeader,
  type BackupKey,
} from '../format';
import { installPbkdf2, resetPbkdf2, type Pbkdf2 } from '../kdf';
import { testRng } from '../testing/fakes';

afterEach(() => resetPbkdf2());

/** Records what PBKDF2 was asked for and answers at once (the real 310 000 rounds would take seconds). */
function spyPbkdf2() {
  const calls: { iterations: number; keyLength: number; salt: Uint8Array }[] = [];
  const impl: Pbkdf2 = async (_pw, salt, iterations, keyLength) => {
    calls.push({ iterations, keyLength, salt });
    return new Uint8Array(keyLength).fill(7);
  };
  installPbkdf2(impl);
  return calls;
}

/** A header whose bytes 0..56 are `edit`ed, then re-checksummed (so only the edited field is "wrong"). */
function headerWith(edit: (h: Uint8Array) => void, k: BackupKey | null = null): Uint8Array {
  const h = writeHeader(k, testRng);
  edit(h);
  h.set(sha256(h.subarray(0, 56)).subarray(0, 8), 56);
  return h;
}

async function codeOf(p: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    return e instanceof BackupError ? `${e.code}:${e.message}` : `other:${(e as Error).message}`;
  }
  return 'no error';
}

describe('looksLikeNoSpace: error with a message / without one (?? e)', () => {
  it('Error object: judged by its message', () => {
    expect(looksLikeNoSpace(new Error('write failed: ENOSPC'))).toBe(true);
    expect(looksLikeNoSpace(new Error('permission denied'))).toBe(false);
  });

  it('no .message (a plain string, null, a number): judged by the value itself', () => {
    expect(looksLikeNoSpace('database or disk is full')).toBe(true);
    expect(looksLikeNoSpace('SQLITE_FULL')).toBe(true);
    expect(looksLikeNoSpace('nope')).toBe(false);
    expect(looksLikeNoSpace(null)).toBe(false);
    expect(looksLikeNoSpace(undefined)).toBe(false);
    expect(looksLikeNoSpace(28)).toBe(false);
    expect(looksLikeNoSpace({})).toBe(false);
  });
});

describe('deriveKey / newBackupKey default arguments and the kdf guard', () => {
  it('deriveKey without iterations / kdf uses BACKUP_KDF (310 000, PBKDF2) and a 32-byte key', async () => {
    const calls = spyPbkdf2();
    const salt = new Uint8Array(16).fill(1);
    const k = await deriveKey('pw', salt);
    expect(calls).toEqual([{ iterations: BACKUP_KDF.iterations, keyLength: 32, salt }]);
    expect(k).toMatchObject({ kdf: KDF_PBKDF2_SHA256, iterations: BACKUP_KDF.iterations, salt });
    expect(k.key).toHaveLength(32);
  });

  it('deriveKey with explicit iterations passes them through', async () => {
    const calls = spyPbkdf2();
    await deriveKey('pw', new Uint8Array(16), 5, KDF_PBKDF2_SHA256);
    expect(calls[0]!.iterations).toBe(5);
  });

  it.each([KDF_NONE, 2, 255])('deriveKey with kdf %i (not PBKDF2) → newer_version, PBKDF2 never runs', async (kdf) => {
    const calls = spyPbkdf2();
    expect(await codeOf(deriveKey('pw', new Uint8Array(16), 1000, kdf))).toBe(`newer_version:unknown kdf ${kdf}`);
    expect(calls).toEqual([]);
  });

  it('newBackupKey without iterations: BACKUP_KDF cost and a fresh 16-byte salt from rng', async () => {
    const calls = spyPbkdf2();
    const rng = jest.fn((n: number) => new Uint8Array(n).fill(9));
    const k = await newBackupKey('pw', rng);
    expect(rng).toHaveBeenCalledWith(16);
    expect(calls[0]!.iterations).toBe(BACKUP_KDF.iterations);
    expect(Array.from(k.salt)).toEqual(new Array(16).fill(9));
  });

  it('newBackupKey with iterations: that cost', async () => {
    const calls = spyPbkdf2();
    await newBackupKey('pw', testRng, 3);
    expect(calls[0]!.iterations).toBe(3);
  });
});

describe('equalBytes', () => {
  it('different lengths → false (no byte compared)', () => {
    expect(equalBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
  });
  it('same length: equal → true, one byte differs → false', () => {
    expect(equalBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(equalBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(equalBytes(new Uint8Array(0), new Uint8Array(0))).toBe(true);
  });
});

describe('readHeader: each guard true / false', () => {
  const key: BackupKey = { kdf: KDF_PBKDF2_SHA256, iterations: 1000, salt: new Uint8Array(16).fill(3), key: new Uint8Array(32).fill(4) };

  it('shorter than the magic → not_backup; right magic but shorter than 64 bytes → corrupt "too short"', async () => {
    expect(await codeOf(() => readHeader(MAGIC.slice(0, 3)))).toBe('not_backup:not_backup');
    expect(await codeOf(() => readHeader(writeHeader(null, testRng).slice(0, 40)))).toBe('corrupt:too short');
    expect(await codeOf(() => readHeader(writeHeader(null, testRng).slice(0, HEADER_LENGTH - 1)))).toBe('corrupt:too short');
  });

  it('a longer buffer (header + frames) is fine: only the first 64 bytes are the header', () => {
    const h = writeHeader(null, testRng);
    const more = new Uint8Array(HEADER_LENGTH + 10);
    more.set(h);
    expect(readHeader(more).bytes).toEqual(h);
  });

  it('one byte of the first 56 changed without re-checksumming → corrupt "header"', async () => {
    const h = writeHeader(null, testRng);
    h[20]! ^= 1;
    expect(await codeOf(() => readHeader(h))).toBe('corrupt:header');
  });

  it.each([2, 7, 255])('unknown KDF id %i (checksum valid) → newer_version "kdf"', async (kdf) => {
    expect(await codeOf(() => readHeader(headerWith((h) => (h[7] = kdf))))).toBe('newer_version:kdf');
  });

  it('PBKDF2 with 0 iterations → corrupt "iterations"', async () => {
    const h = headerWith((b) => new DataView(b.buffer).setUint32(8, 0, false), key);
    expect(await codeOf(() => readHeader(h))).toBe('corrupt:iterations');
  });

  it('no password with 0 iterations is fine (the cost only matters with a KDF)', () => {
    const r = readHeader(writeHeader(null, testRng));
    expect(r.kdf).toBe(KDF_NONE);
    expect(r.iterations).toBe(0);
  });

  it('PBKDF2 with ≥ 1 iteration reads back its cost and salt', () => {
    const r = readHeader(writeHeader(key, testRng));
    expect(r.kdf).toBe(KDF_PBKDF2_SHA256);
    expect(r.iterations).toBe(1000);
    expect(r.salt).toEqual(key.salt);
  });

  it('version 0 with a valid checksum → corrupt "version"; version 2 → newer_version', async () => {
    expect(await codeOf(() => readHeader(headerWith((h) => (h[6] = 0))))).toBe('corrupt:version');
    expect(await codeOf(() => readHeader(headerWith((h) => (h[6] = 2))))).toBe('newer_version:newer_version');
  });
});

describe('keyForHeader', () => {
  it('a file without a password → corrupt "no password on this file" (PBKDF2 never runs)', async () => {
    const calls = spyPbkdf2();
    expect(await codeOf(keyForHeader(readHeader(writeHeader(null, testRng)), 'pw'))).toBe('corrupt:no password on this file');
    expect(calls).toEqual([]);
  });

  it('right password → the key; wrong one → wrong_password', async () => {
    const k = await newBackupKey('right', testRng, 10);
    const h = readHeader(writeHeader(k, testRng));
    expect((await keyForHeader(h, 'right')).key).toEqual(k.key);
    expect(await codeOf(keyForHeader(h, 'wrong'))).toBe('wrong_password:wrong_password');
  });
});

describe('frameCrypto.open: body shorter than the tag → null without touching the codec (both modes)', () => {
  it.each([
    ['no password', null],
    ['password', { kdf: 1, iterations: 1, salt: new Uint8Array(16), key: new Uint8Array(32).fill(5) } as BackupKey],
  ])('%s', async (_, key) => {
    const header = writeHeader(key, testRng);
    const fc = frameCrypto(header, key);
    for (const n of [0, 1, FRAME_TAG - 1]) expect(await fc.open(0, 1, new Uint8Array(n))).toBeNull();
    // A full-length body still goes through the check: a sealed frame opens, a flipped byte does not.
    const sealed = await fc.seal(3, 2, new Uint8Array([1, 2, 3]));
    expect(sealed.length).toBe(3 + FRAME_TAG);
    expect(await fc.open(3, 2, sealed)).toEqual(new Uint8Array([1, 2, 3]));
    const bad = sealed.slice();
    bad[0]! ^= 1;
    expect(await fc.open(3, 2, bad)).toBeNull();
    // Exactly FRAME_TAG bytes = an empty payload, checked too.
    const empty = await fc.seal(0, 4, new Uint8Array(0));
    expect(empty.length).toBe(FRAME_TAG);
    expect(await fc.open(0, 4, empty)).toEqual(new Uint8Array(0));
  });
});

describe('keyFromJson: every rejection and the accepted shape', () => {
  const good = { kdf: 1, iterations: 1000, salt: '00'.repeat(16), key: 'ab'.repeat(32) };
  const json = (o: object) => JSON.stringify(o);

  it('round trip with keyToJson', () => {
    const k: BackupKey = { kdf: 1, iterations: 7, salt: new Uint8Array(16).fill(0xfe), key: new Uint8Array(32).fill(0x0a) };
    expect(keyFromJson(keyToJson(k))).toEqual(k);
    expect(keyFromJson(json(good))).toMatchObject({ kdf: 1, iterations: 1000 });
  });

  it('null / undefined / "" → null', () => {
    expect(keyFromJson(null)).toBeNull();
    expect(keyFromJson(undefined)).toBeNull();
    expect(keyFromJson('')).toBeNull();
  });

  it('not JSON → null (caught)', () => {
    expect(keyFromJson('{oops')).toBeNull();
  });

  it('key not a string / not hex / odd length → null (the hex guard throws, caught)', () => {
    expect(keyFromJson(json({ ...good, key: 42 }))).toBeNull();
    expect(keyFromJson(json({ ...good, key: 'zz'.repeat(32) }))).toBeNull();
    expect(keyFromJson(json({ ...good, key: 'a'.repeat(63) }))).toBeNull();
  });

  it('empty hex string → no bytes (the ?? [] side): empty key / empty salt → null', () => {
    expect(keyFromJson(json({ ...good, key: '' }))).toBeNull();
    expect(keyFromJson(json({ ...good, salt: '' }))).toBeNull();
  });

  it('key of 31 bytes → null; salt present → ok', () => {
    expect(keyFromJson(json({ ...good, key: 'ab'.repeat(31) }))).toBeNull();
    expect(keyFromJson(json({ ...good, salt: '01' }))).not.toBeNull();
  });

  it('iterations / kdf not integers → null', () => {
    expect(keyFromJson(json({ ...good, iterations: 1.5 }))).toBeNull();
    expect(keyFromJson(json({ ...good, iterations: '1000' }))).toBeNull();
    expect(keyFromJson(json({ ...good, kdf: 'pbkdf2' }))).toBeNull();
    expect(keyFromJson(json({ ...good, kdf: null }))).toBeNull();
  });

  it('JSON null → null (caught: reading .key of null throws)', () => {
    expect(keyFromJson('null')).toBeNull();
  });
});
