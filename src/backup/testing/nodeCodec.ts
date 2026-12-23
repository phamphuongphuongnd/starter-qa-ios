/**
 * Jest stand-in for modules/starter-crypto's codec functions, built on Node's zlib + crypto (the same libraries the
 * phone's java.util.zip / javax.crypto wrap): files made "natively" must open with the JS codec and the other way round.
 */
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { crc32 as zlibCrc32, deflateRawSync, inflateRawSync } from 'node:zlib';

import type { NativeCodec } from '../codec';

const u8 = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

function inflateExact(data: Uint8Array, size: number): Buffer {
  const out = inflateRawSync(data);
  if (out.length !== size) throw new Error(`inflated ${out.length} != ${size}`);
  return out;
}

export const nodeNativeCodec: NativeCodec = {
  crc32: async (data) => zlibCrc32(data) >>> 0,
  deflateRaw: async (data, level) => u8(deflateRawSync(data, { level })),
  deflateRawText: async (text, level) => {
    const bytes = Buffer.from(text, 'utf8');
    const packed = deflateRawSync(bytes, { level });
    const out = Buffer.alloc(8 + packed.length);
    out.writeUInt32BE(zlibCrc32(bytes) >>> 0, 0);
    out.writeUInt32BE(bytes.length, 4);
    packed.copy(out, 8);
    return u8(out);
  },
  inflateRaw: async (data, size) => u8(inflateExact(data, size)),
  inflateRawText: async (data, size) => inflateExact(data, size).toString('utf8'),
  aesGcmSeal: async (key, nonce, aad, plain) => {
    const c = createCipheriv('aes-256-gcm', key, nonce);
    c.setAAD(aad);
    return u8(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
  },
  aesGcmOpen: async (key, nonce, aad, sealed) => {
    if (sealed.length < 16) return null;
    const d = createDecipheriv('aes-256-gcm', key, nonce);
    d.setAAD(aad);
    d.setAuthTag(sealed.subarray(sealed.length - 16));
    try {
      return u8(Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]));
    } catch {
      return null;
    }
  },
  sha256Hex: async (data) => createHash('sha256').update(data).digest('hex'),
};
