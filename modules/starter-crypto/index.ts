import { requireOptionalNativeModule } from 'expo';

/**
 * Backup crypto in native code, off the JS thread. src/backup/kdf.ts and src/backup/codec.ts check every function
 * against known answers before first use and fall back to JS (slow on the phone, always right) when one differs.
 */
export interface StarterCryptoNative {
  /**
   * PBKDF2-HMAC-SHA256. Bytes travel as lowercase hex (password = the UTF-8 bytes JS already normalised, so both
   * platforms hash exactly the same bytes). Resolves the derived key as hex.
   */
  pbkdf2Sha256(passwordHex: string, saltHex: string, iterations: number, keyLength: number): Promise<string>;
  /** CRC-32 (zip / IEEE) of the bytes, 0 … 2^32 − 1. */
  crc32(data: Uint8Array): Promise<number>;
  /** Raw DEFLATE (RFC 1951, no zlib header), as stored in a zip entry. `level` 0–9 (iOS uses its own level). */
  deflateRaw(data: Uint8Array, level: number): Promise<Uint8Array>;
  /** UTF-8 of `text`, deflated: [CRC-32 of the UTF-8 bytes, u32 BE][UTF-8 length, u32 BE][raw DEFLATE]. */
  deflateRawText(text: string, level: number): Promise<Uint8Array>;
  /** Raw DEFLATE → exactly `size` bytes (rejects otherwise). */
  inflateRaw(data: Uint8Array, size: number): Promise<Uint8Array>;
  /** Raw DEFLATE → exactly `size` bytes, decoded as UTF-8. */
  inflateRawText(data: Uint8Array, size: number): Promise<string>;
  /** AES-256-GCM, 12-byte nonce → ciphertext ‖ 16-byte tag. */
  aesGcmSeal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  /** Opens ciphertext ‖ tag; null when the tag doesn't match. */
  aesGcmOpen(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array | null>;
  /** SHA-256 as lowercase hex. */
  sha256Hex(data: Uint8Array): Promise<string>;
}

/** null in Jest, on web and in a build made before this module existed — the JS code is used then. */
export const StarterCrypto = requireOptionalNativeModule<StarterCryptoNative>('StarterCrypto');
