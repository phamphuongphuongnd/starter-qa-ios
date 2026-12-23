/** @jest-environment node */
/**
 * White-box branch tests for codec.ts: the native self-check must stop at EVERY step when the native module answers
 * wrongly there (each `return step`), the codec built by makeCodec must use native when it passed and fall back to JS
 * per call when a native answer is unusable, and codecStatus must name the path in each case.
 */
import { deflateSync } from 'fflate';
import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { SELF_CHECK, codec, codecStatus, installCodec, jsCodec, makeCodec, nativeCodecMatches, nativeCodecProblem, resetCodec, type Codec, type NativeCodec } from '../codec';
import { nodeNativeCodec } from '../testing/nodeCodec';

afterEach(() => resetCodec());

const textBytes = utf8ToBytes(SELF_CHECK.text);
const other = utf8ToBytes('not the self-check text at all');

/** The Node stand-in with some functions replaced. */
const native = (over: Partial<NativeCodec>): NativeCodec => ({ ...nodeNativeCodec, ...over });

/** deflateRawText's packed result: crc u32 BE ‖ size u32 BE ‖ raw DEFLATE. */
function packed(crc: number, size: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, crc, false);
  v.setUint32(4, size, false);
  out.set(data, 8);
  return out;
}

describe('nativeCodecProblem: a wrong answer at each step stops there', () => {
  it('the Node stand-in passes every step (null); upper-case sha256 hex is accepted', async () => {
    expect(await nativeCodecProblem(nodeNativeCodec)).toBeNull();
    expect(await nativeCodecMatches(nodeNativeCodec)).toBe(true);
    const upper = native({ sha256Hex: async (d) => (await nodeNativeCodec.sha256Hex(d)).toUpperCase() });
    expect(await nativeCodecProblem(upper)).toBeNull();
  });

  const cases: [string, Partial<NativeCodec>][] = [
    ['crc32', { crc32: async () => 1 }],
    ['sha256Hex', { sha256Hex: async () => '00'.repeat(32) }],
    ['inflateRawText', { inflateRawText: async () => 'something else' }],
    ['inflateRaw', { inflateRaw: async () => other }],
    // same length, one byte off: eqBytes compares every byte, not only the length
    ['inflateRaw', { inflateRaw: async () => Uint8Array.from(textBytes, (b, i) => (i === 100 ? b ^ 1 : b)) }],
    // the bridge answered nothing: eqBytes' `!!a` side
    ['inflateRaw', { inflateRaw: async () => null as unknown as Uint8Array }],
    ['deflateRawText', { deflateRawText: async () => packed(SELF_CHECK.textCrc ^ 1, SELF_CHECK.textSize, deflateSync(textBytes)) }],
    ['deflateRawText', { deflateRawText: async () => packed(SELF_CHECK.textCrc, SELF_CHECK.textSize + 1, deflateSync(textBytes)) }],
    // right CRC + size, but the DEFLATE stream is of other bytes (fflate inflates it to something else)
    ['deflateRawText', { deflateRawText: async () => packed(SELF_CHECK.textCrc, SELF_CHECK.textSize, deflateSync(other)) }],
    ['deflateRaw', { deflateRaw: async (d) => (d.length ? deflateSync(other) : deflateSync(d)) }],
    ['deflateRaw(empty)', { deflateRaw: async (d, level) => (d.length ? nodeNativeCodec.deflateRaw(d, level) : deflateSync(other)) }],
    ['aesGcmSeal', { aesGcmSeal: async () => new Uint8Array(48) }],
    ['aesGcmOpen', { aesGcmOpen: async () => new Uint8Array(32) }],
    ['aesGcmOpen', { aesGcmOpen: async () => null }],
    // a damaged ciphertext that still "opens" = no authentication: must never be used
    ['aesGcmOpen(damaged)', { aesGcmOpen: async () => hexToBytes(SELF_CHECK.gcm.plain) }],
  ];
  it.each(cases.map(([step, over], i) => [`${i}: ${step}`, step, over] as const))('%s', async (_, step, over) => {
    expect(await nativeCodecProblem(native(over))).toBe(step);
    expect(await nativeCodecMatches(native(over))).toBe(false);
  });

  it('deflateRawText answers something that is not bytes / shorter than 8 → throw:deflateRawText (splitDeflatedText)', async () => {
    expect(await nativeCodecProblem(native({ deflateRawText: async () => [1, 2, 3, 4, 5, 6, 7, 8, 9] as unknown as Uint8Array }))).toBe(
      'throw:deflateRawText: bad deflateRawText result',
    );
    expect(await nativeCodecProblem(native({ deflateRawText: async () => new Uint8Array(7) }))).toBe('throw:deflateRawText: bad deflateRawText result');
  });

  it('a native function that throws: an Error → its message; anything else → String(it)', async () => {
    expect(
      await nativeCodecProblem(
        native({
          crc32: async () => {
            throw new Error('module gone');
          },
        }),
      ),
    ).toBe('throw:crc32: module gone');
    expect(
      await nativeCodecProblem(
        native({
          sha256Hex: () => Promise.reject('bridge said no'), // a bare string, not an Error
        }),
      ),
    ).toBe('throw:sha256Hex: bridge said no');
    expect(await nativeCodecProblem(native({ aesGcmSeal: () => Promise.reject(42) }))).toBe('throw:aesGcmSeal: 42');
  });

  it('a missing function (an old build) → throw at that step, no crash', async () => {
    const { inflateRawText: _gone, ...rest } = nodeNativeCodec;
    expect(await nativeCodecProblem(rest as NativeCodec)).toMatch(/^throw:inflateRawText: /);
  });
});

describe('jsCodec.inflate: the size guard', () => {
  it('right size → the bytes; a size larger than the data → "inflated size"', async () => {
    const z = deflateSync(textBytes);
    expect(await jsCodec.inflate(z, textBytes.length)).toEqual(textBytes);
    expect(await jsCodec.inflateText(z, textBytes.length)).toBe(SELF_CHECK.text);
    await expect(jsCodec.inflate(z, textBytes.length + 5)).rejects.toThrow('inflated size');
    await expect(jsCodec.inflateText(z, textBytes.length + 1)).rejects.toThrow('inflated size');
  });
});

/** A native codec that passes the self-check, then answers `after` (armed once the check is over). */
function armedNative(after: Partial<NativeCodec>) {
  const calls: string[] = [];
  let armed = false;
  const n = {} as NativeCodec;
  for (const name of Object.keys(nodeNativeCodec) as (keyof NativeCodec)[]) {
    (n as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => {
      if (armed) calls.push(name);
      const f = (armed && after[name]) || nodeNativeCodec[name];
      return (f as (...x: unknown[]) => unknown)(...a);
    };
  }
  return { n, calls, arm: () => (armed = true) };
}

describe('makeCodec: native when it passed, JS per call when its answer is unusable', () => {
  it('no module → JS, status js "no module"', async () => {
    for (const none of [null, undefined]) {
      const c = makeCodec(none);
      expect(await c.status()).toEqual({ engine: 'js', why: 'no module' });
      expect(await c.usesNative()).toBe(false);
      expect(await c.crc32(textBytes)).toBe(SELF_CHECK.textCrc);
    }
  });

  it('a failing self-check → JS for every call, status says which step', async () => {
    let nativeCalls = 0;
    const bad = native({
      crc32: async () => {
        nativeCalls++;
        return 0;
      },
    });
    const c = makeCodec(bad);
    expect(await c.status()).toEqual({ engine: 'js', why: 'crc32' });
    expect(await c.crc32(textBytes)).toBe(SELF_CHECK.textCrc);
    expect(nativeCalls).toBe(1); // the self-check only, never again
  });

  it('inflate: native result of the right size is used; a wrong-size one is thrown away and JS inflates', async () => {
    const z = deflateSync(textBytes);
    const ok = armedNative({});
    const c = makeCodec(ok.n);
    expect(await c.status()).toEqual({ engine: 'native' });
    ok.arm();
    expect(await c.inflate(z, textBytes.length)).toEqual(textBytes);
    expect(ok.calls).toEqual(['inflateRaw']);

    const short = armedNative({ inflateRaw: async () => new Uint8Array(3) });
    const c2 = makeCodec(short.n);
    expect(await c2.usesNative()).toBe(true);
    short.arm();
    expect(await c2.inflate(z, textBytes.length)).toEqual(textBytes); // JS answer, not the 3 bytes
    expect(short.calls).toEqual(['inflateRaw']);
  });

  it('deflateText: native packed result split; a bad one (too short) → JS result', async () => {
    const ok = armedNative({});
    const c = makeCodec(ok.n);
    await c.status();
    ok.arm();
    const d = await c.deflateText(SELF_CHECK.text, 6);
    expect({ crc: d.crc, size: d.size }).toEqual({ crc: SELF_CHECK.textCrc, size: SELF_CHECK.textSize });

    const bad = armedNative({ deflateRawText: async () => new Uint8Array(4) });
    const c2 = makeCodec(bad.n);
    await c2.status();
    bad.arm();
    expect(await c2.deflateText(SELF_CHECK.text, 6)).toEqual(await jsCodec.deflateText(SELF_CHECK.text, 6));
    expect(bad.calls).toEqual(['deflateRawText']);
  });

  it('a native call that throws later → JS answer for that call', async () => {
    const t = armedNative({ sha256Hex: () => Promise.reject(new Error('later failure')) });
    const c = makeCodec(t.n);
    await c.status();
    t.arm();
    expect(await c.sha256Hex(textBytes)).toBe(SELF_CHECK.textSha256);
  });

  it('native sha256 in upper case → lower case out', async () => {
    const t = armedNative({ sha256Hex: async (d) => (await nodeNativeCodec.sha256Hex(d)).toUpperCase() });
    const c = makeCodec(t.n);
    await c.status();
    t.arm();
    expect(await c.sha256Hex(textBytes)).toBe(SELF_CHECK.textSha256);
  });

  it('a view into a bigger buffer goes to native as its own copy; a whole buffer as is', async () => {
    const seen: Uint8Array[] = [];
    const t = armedNative({
      crc32: async (d) => {
        seen.push(d);
        return nodeNativeCodec.crc32(d);
      },
    });
    const c = makeCodec(t.n);
    await c.status();
    t.arm();
    const big = new Uint8Array(100).map((_, i) => i);
    const view = big.subarray(10, 20);
    await c.crc32(view);
    await c.crc32(big);
    expect(seen[0]!.buffer.byteLength).toBe(10);
    expect(seen[0]).toEqual(view);
    expect(seen[1]).toBe(big);
  });

  it('every function goes to native once it passed (gcm, deflate, inflateText)', async () => {
    const t = armedNative({});
    const c = makeCodec(t.n);
    await c.status();
    t.arm();
    const g = SELF_CHECK.gcm;
    const [key, nonce, aad, plain] = [g.key, g.nonce, g.aad, g.plain].map(hexToBytes) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    const sealed = await c.gcmSeal(key, nonce, aad, plain);
    expect(await c.gcmOpen(key, nonce, aad, sealed)).toEqual(plain);
    const z = await c.deflate(textBytes, 6);
    expect(await c.inflateText(z, textBytes.length)).toBe(SELF_CHECK.text);
    expect(t.calls).toEqual(['aesGcmSeal', 'aesGcmOpen', 'deflateRaw', 'inflateRawText']);
  });
});

describe('codecStatus: installed JS / custom codec without status / makeCodec', () => {
  it('JS codec → "not installed"', async () => {
    expect(codec()).toBe(jsCodec);
    expect(await codecStatus()).toEqual({ engine: 'js', why: 'not installed' });
  });

  it('a custom codec without status() → "custom codec"', async () => {
    const custom: Codec = { ...jsCodec };
    installCodec(custom);
    expect(codec()).toBe(custom);
    expect(await codecStatus()).toEqual({ engine: 'js', why: 'custom codec' });
  });

  it('makeCodec codec → its own status (native / js why)', async () => {
    installCodec(makeCodec(nodeNativeCodec));
    expect(await codecStatus()).toEqual({ engine: 'native' });
    installCodec(makeCodec(null));
    expect(await codecStatus()).toEqual({ engine: 'js', why: 'no module' });
  });
});
