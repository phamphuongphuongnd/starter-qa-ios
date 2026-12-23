/**
 * perf2 (from A010): the backup file's byte work through the codec (native modules/starter-crypto on the phone) —
 * known answers. Whole-file round trips: service.test.ts / stream.test.ts.
 */
import { createCipheriv, createHash } from 'node:crypto';
import { crc32 as zlibCrc32, deflateRawSync } from 'node:zlib';

import { gcm } from '@noble/ciphers/aes.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { inflateSync, strFromU8 } from 'fflate';

import { SELF_CHECK, crc32, jsCodec, makeCodec, nativeCodecMatches, resetCodec, type NativeCodec } from '../codec';
import { bytes } from '../testing/fakes';
import { nodeNativeCodec } from '../testing/nodeCodec';

afterEach(() => resetCodec());

describe('self-check answers', () => {
  it('match Node zlib / crypto and @noble', () => {
    const text = Buffer.from(SELF_CHECK.text, 'utf8');
    expect(text.length).toBe(SELF_CHECK.textSize);
    expect(zlibCrc32(text) >>> 0).toBe(SELF_CHECK.textCrc);
    expect(crc32(new Uint8Array(text))).toBe(SELF_CHECK.textCrc);
    expect(deflateRawSync(text, { level: 6 }).toString('hex')).toBe(SELF_CHECK.deflated);
    expect(strFromU8(inflateSync(hexToBytes(SELF_CHECK.deflated)))).toBe(SELF_CHECK.text);
    expect(createHash('sha256').update(text).digest('hex')).toBe(SELF_CHECK.textSha256);
    const g = SELF_CHECK.gcm;
    expect(Buffer.from(hexToBytes(g.aad)).toString()).toBe('terpbook-gcm-self-check');
    const c = createCipheriv('aes-256-gcm', hexToBytes(g.key), hexToBytes(g.nonce));
    c.setAAD(hexToBytes(g.aad));
    expect(Buffer.concat([c.update(hexToBytes(g.plain)), c.final(), c.getAuthTag()]).toString('hex')).toBe(g.sealed);
    expect(Buffer.from(gcm(hexToBytes(g.key), hexToBytes(g.nonce), hexToBytes(g.aad)).encrypt(hexToBytes(g.plain))).toString('hex')).toBe(g.sealed);
  });

  it('a correct native codec passes; a wrong, partial or throwing one fails and JS is used', async () => {
    expect(await nativeCodecMatches(nodeNativeCodec)).toBe(true);
    const wrongCrc: NativeCodec = { ...nodeNativeCodec, crc32: async () => 1 };
    const zlibHeader: NativeCodec = { ...nodeNativeCodec, deflateRaw: async (d) => new Uint8Array([0x78, 0x9c, ...deflateRawSync(d)]) };
    const openIgnoresTag: NativeCodec = { ...nodeNativeCodec, aesGcmOpen: async () => hexToBytes(SELF_CHECK.gcm.plain) };
    const oldBuild = { pbkdf2Sha256: async () => '' } as unknown as NativeCodec; // made before perf2
    for (const bad of [wrongCrc, zlibHeader, openIgnoresTag, oldBuild]) expect(await nativeCodecMatches(bad)).toBe(false);

    let calls = 0;
    const counting: NativeCodec = { ...wrongCrc, sha256Hex: async (d) => (calls++, nodeNativeCodec.sha256Hex(d)) };
    const c = makeCodec(counting);
    expect(await c.usesNative()).toBe(false);
    calls = 0;
    expect(await c.sha256Hex(bytes('abc'))).toBe(await jsCodec.sha256Hex(bytes('abc')));
    expect(calls).toBe(0); // the failed module is not used at all
  });

  it('a native call that throws later is redone in JS', async () => {
    let fail = false;
    const flaky: NativeCodec = {
      ...nodeNativeCodec,
      inflateRawText: async (d, n) => {
        if (fail) throw new Error('native broke');
        return nodeNativeCodec.inflateRawText(d, n);
      },
    };
    const c = makeCodec(flaky);
    expect(await c.usesNative()).toBe(true);
    fail = true;
    const packed = await c.deflateText('héllo', 6);
    expect(await c.inflateText(packed.data, packed.size)).toBe('héllo');
  });
});
