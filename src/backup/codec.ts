/**
 * The byte work of a backup file — raw DEFLATE + CRC-32 for the zip, AES-256-GCM for the envelope, SHA-256 for the
 * manifest — in one replaceable object (perf2). JS (fflate, @noble) took ~24 s of blocked JS thread for a 3-year
 * backup on a Galaxy A13 (zip 17 s, GCM 3.5 s); the phone uses modules/starter-crypto (java.util.zip + javax.crypto /
 * Compression + CryptoKit, off the JS thread) once it proves itself: before its first use in each app run every
 * function must reproduce known answers (SELF_CHECK, checked against Node + @noble in the tests), and what it deflates
 * must inflate back with fflate. Any mismatch, error or missing module (Jest, web, old build) → JS for the whole run;
 * a native call that fails later falls back to JS for that call. Both produce the same file format (same zip layout
 * rules, same envelope), so files made either way open either way.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { deflateSync, inflateSync, strFromU8 } from 'fflate';

/** What modules/starter-crypto provides (a subset is enough to fail the self-check, not to crash). */
export interface NativeCodec {
  crc32(data: Uint8Array): Promise<number>;
  deflateRaw(data: Uint8Array, level: number): Promise<Uint8Array>;
  deflateRawText(text: string, level: number): Promise<Uint8Array>;
  inflateRaw(data: Uint8Array, size: number): Promise<Uint8Array>;
  inflateRawText(data: Uint8Array, size: number): Promise<string>;
  aesGcmSeal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  aesGcmOpen(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array | null>;
  sha256Hex(data: Uint8Array): Promise<string>;
}

/** A text deflated for a zip entry: CRC-32 + length of its UTF-8 bytes, and the raw DEFLATE stream. */
export interface DeflatedText {
  crc: number;
  size: number;
  data: Uint8Array;
}

export interface Codec {
  crc32(data: Uint8Array): Promise<number>;
  deflate(data: Uint8Array, level: number): Promise<Uint8Array>;
  deflateText(text: string, level: number): Promise<DeflatedText>;
  inflate(data: Uint8Array, size: number): Promise<Uint8Array>;
  inflateText(data: Uint8Array, size: number): Promise<string>;
  gcmSeal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  /** null = the tag doesn't match (damaged data or wrong key). */
  gcmOpen(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array | null>;
  sha256Hex(data: Uint8Array): Promise<string>;
}

// ---------------------------------------------------------------- JS (the reference)

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function jsInflate(data: Uint8Array, size: number): Uint8Array {
  const out = inflateSync(data, { out: new Uint8Array(size) });
  if (out.length !== size) throw new Error('inflated size');
  return out;
}

export const jsCodec: Codec = {
  crc32: async (data) => crc32(data),
  deflate: async (data, level) => deflateSync(data, { level: level as 0 }),
  deflateText: async (text, level) => {
    const bytes = utf8ToBytes(text);
    return { crc: crc32(bytes), size: bytes.length, data: deflateSync(bytes, { level: level as 0 }) };
  },
  inflate: async (data, size) => jsInflate(data, size),
  inflateText: async (data, size) => strFromU8(jsInflate(data, size)),
  gcmSeal: async (key, nonce, aad, plain) => gcm(key, nonce, aad).encrypt(plain),
  gcmOpen: async (key, nonce, aad, sealed) => {
    try {
      return gcm(key, nonce, aad).decrypt(sealed);
    } catch {
      return null;
    }
  },
  sha256Hex: async (data) => bytesToHex(sha256(data)),
};

// ---------------------------------------------------------------- self-check

/** Known answers the native code must reproduce (hex). Checked against Node's zlib / crypto and @noble in the tests. */
export const SELF_CHECK = {
  text: '{"agencies":[{"id":1,"name":"Lakeside Interpretación — 日本","note":"a\\"b"}],"jobs":[]}'.repeat(3),
  textCrc: 1985537313,
  textSize: 276,
  // Node zlib.deflateRawSync(text, { level: 6 }).
  deflated:
    'ab564a4c4fcd4bce4c2d56b28aae56ca4c51b232d451ca4bcc4d55b252f249cc4e2dce4c4955f0cc2b492d2a284a2d494cce3cbc394fe151c3148567d3973e9bb3464947292fbf04a43831462949a9365647292b3f0964586c6df510351b00',
  textSha256: 'f27af8e6b299d6b3d5c2ae65cc7ce11e7b5ac2d5f7b67871a05bcee8eaf53977',
  gcm: {
    key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    nonce: 'a0a1a2a3a4a5a6a7a8a9aaab',
    aad: '74657270626f6f6b2d67636d2d73656c662d636865636b', // "terpbook-gcm-self-check" — a FIXED test vector (copied with A010's engine): renaming it would change `sealed`, which must then be computed again; it never reaches a file or the screen
    plain: '6261636b757020706c61696e20627974657320e29c932030313233343536373839', // "backup plain bytes ✓ 0123456789"
    sealed: '84791f4630bb22cf0e04eebd2718b9aa15df79f20e24625cad3c15b24a9d4239eb612c1f8c13994ee9dad5c723bbffe390',
  },
} as const;

const eqBytes = (a: Uint8Array | null | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

function u32(b: Uint8Array, at: number): number {
  return ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
}

function splitDeflatedText(packed: Uint8Array): DeflatedText {
  if (!(packed instanceof Uint8Array) || packed.length < 8) throw new Error('bad deflateRawText result');
  return { crc: u32(packed, 0), size: u32(packed, 4), data: packed.subarray(8) };
}

/**
 * null when every native function gives the known answers (and its DEFLATE inflates back with fflate), else the
 * first step that didn't ("aesGcmSeal", "throw:crc32: …"): logged in development builds (./index.ts) so a build
 * that silently runs the slow JS path shows why.
 */
export async function nativeCodecProblem(n: NativeCodec): Promise<string | null> {
  let step = 'setup';
  try {
    const v = SELF_CHECK;
    const textBytes = utf8ToBytes(v.text);
    const g = v.gcm;
    const [key, nonce, aad, plain, sealed] = [g.key, g.nonce, g.aad, g.plain, g.sealed].map(hexToBytes) as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ];
    step = 'crc32';
    if ((await n.crc32(textBytes)) !== v.textCrc) return step;
    step = 'sha256Hex';
    if ((await n.sha256Hex(textBytes)).toLowerCase() !== v.textSha256) return step;
    step = 'inflateRawText';
    if ((await n.inflateRawText(hexToBytes(v.deflated), v.textSize)) !== v.text) return step;
    step = 'inflateRaw';
    if (!eqBytes(await n.inflateRaw(hexToBytes(v.deflated), v.textSize), textBytes)) return step;
    step = 'deflateRawText';
    const packed = splitDeflatedText(await n.deflateRawText(v.text, 6));
    if (packed.crc !== v.textCrc || packed.size !== v.textSize) return step;
    if (!eqBytes(inflateSync(packed.data), textBytes)) return step;
    step = 'deflateRaw';
    if (!eqBytes(inflateSync(await n.deflateRaw(textBytes, 6)), textBytes)) return step;
    step = 'deflateRaw(empty)';
    if (!eqBytes(inflateSync(await n.deflateRaw(new Uint8Array(0), 6)), new Uint8Array(0))) return step;
    step = 'aesGcmSeal';
    if (!eqBytes(await n.aesGcmSeal(key, nonce, aad, plain), sealed)) return step;
    step = 'aesGcmOpen';
    if (!eqBytes(await n.aesGcmOpen(key, nonce, aad, sealed), plain)) return step;
    step = 'aesGcmOpen(damaged)';
    const damaged = sealed.slice();
    damaged[0]! ^= 1;
    if ((await n.aesGcmOpen(key, nonce, aad, damaged)) !== null) return step;
    return null;
  } catch (e) {
    return `throw:${step}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** true when every native function gives the known answers (and its DEFLATE inflates back with fflate). */
export async function nativeCodecMatches(n: NativeCodec): Promise<boolean> {
  return (await nativeCodecProblem(n)) === null;
}

/** Which byte path a run uses: 'native', or 'js' with why ('no module' = Jest, web, a build without the module). */
export type EngineStatus = { engine: 'native' } | { engine: 'js'; why: string };

/**
 * The codec to use: native once it passed the self-check (run once, on first use), else JS. A native call that
 * fails later is retried in JS.
 */
export function makeCodec(native: NativeCodec | null | undefined): Codec & { usesNative: () => Promise<boolean>; status: () => Promise<EngineStatus> } {
  let problem: Promise<string | null> | null = null;
  const check = () => (problem ??= native ? nativeCodecProblem(native) : Promise.resolve('no module'));
  const usesNative = async () => (await check()) === null;
  const status = async (): Promise<EngineStatus> => {
    const why = await check();
    return why === null ? { engine: 'native' } : { engine: 'js', why };
  };
  const pick =
    <A extends unknown[], R>(nat: (n: NativeCodec, ...a: A) => Promise<R>, js: (...a: A) => R | Promise<R>) =>
    async (...a: A): Promise<R> => {
      if (native && (await usesNative())) {
        try {
          return await nat(native, ...a);
        } catch {
          // fall through to JS
        }
      }
      return js(...a);
    };
  // A view into a bigger buffer (subarray) goes to native as its own copy: the bridge gets exactly these bytes.
  const own = (d: Uint8Array) => (d.byteOffset === 0 && d.byteLength === d.buffer.byteLength ? d : d.slice());
  return {
    usesNative,
    status,
    crc32: pick((n, d: Uint8Array) => n.crc32(own(d)), jsCodec.crc32),
    deflate: pick((n, d: Uint8Array, level: number) => n.deflateRaw(own(d), level), jsCodec.deflate),
    deflateText: pick(async (n, text: string, level: number) => splitDeflatedText(await n.deflateRawText(text, level)), jsCodec.deflateText),
    inflate: pick(async (n, d: Uint8Array, size: number) => {
      const out = await n.inflateRaw(own(d), size);
      if (out.length !== size) throw new Error('inflated size');
      return out;
    }, jsCodec.inflate),
    inflateText: pick((n, d: Uint8Array, size: number) => n.inflateRawText(own(d), size), jsCodec.inflateText),
    gcmSeal: pick((n, k: Uint8Array, nonce: Uint8Array, aad: Uint8Array, p: Uint8Array) => n.aesGcmSeal(own(k), own(nonce), own(aad), own(p)), jsCodec.gcmSeal),
    gcmOpen: pick((n, k: Uint8Array, nonce: Uint8Array, aad: Uint8Array, s: Uint8Array) => n.aesGcmOpen(own(k), own(nonce), own(aad), own(s)), jsCodec.gcmOpen),
    sha256Hex: pick(async (n, d: Uint8Array) => (await n.sha256Hex(own(d))).toLowerCase(), jsCodec.sha256Hex),
  };
}

let current: Codec = jsCodec;

/** The phone binds the native module at start (./index.ts); Jest and web keep the JS one. */
export function installCodec(impl: Codec): void {
  current = impl;
}

/** Back to JS (tests). */
export function resetCodec(): void {
  current = jsCodec;
}

export const codec = (): Codec => current;

/** The installed codec's path (runs its self-check once if it hasn't run yet). */
export function codecStatus(): Promise<EngineStatus> {
  const own = (current as Partial<{ status: () => Promise<EngineStatus> }>).status;
  return own ? own() : Promise.resolve({ engine: 'js', why: current === jsCodec ? 'not installed' : 'custom codec' });
}
