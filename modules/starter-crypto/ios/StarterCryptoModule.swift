import CommonCrypto
import Compression
import CryptoKit
import ExpoModulesCore
import Foundation

/**
 * Backup crypto + compression off the JS thread (AsyncFunction runs on the module's queue):
 * - PBKDF2-HMAC-SHA256 for the backup password (B-101) with CommonCrypto — same bytes in, same key out as
 *   @noble/hashes in JS (old files stay readable).
 * - Raw DEFLATE (RFC 1951, the zip "deflate" method; Compression's COMPRESSION_ZLIB is raw DEFLATE, its own level) +
 *   CRC-32, AES-256-GCM with CryptoKit (ciphertext ‖ 16-byte tag, like @noble/ciphers), SHA-256: the backup file's
 *   zip + envelope (src/backup/codec.ts). The JS side checks every function against known answers before first use
 *   and falls back to JS when one differs.
 */
public class StarterCryptoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("StarterCrypto")

    AsyncFunction("pbkdf2Sha256") { (passwordHex: String, saltHex: String, iterations: Int, keyLength: Int) throws -> String in
      guard iterations >= 1, iterations <= Int(UInt32.max), keyLength >= 1, keyLength <= 1024 else {
        throw Exception(name: "BadArgs", description: "bad iterations or key length")
      }
      guard let password = Self.bytes(passwordHex), let salt = Self.bytes(saltHex) else {
        throw Exception(name: "BadHex", description: "bad hex")
      }
      var out = [UInt8](repeating: 0, count: keyLength)
      let status = password.withUnsafeBytes { pw in
        salt.withUnsafeBufferPointer { s in
          CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2),
            pw.baseAddress?.assumingMemoryBound(to: CChar.self), password.count,
            s.baseAddress, salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(iterations),
            &out, keyLength)
        }
      }
      guard Int(status) == kCCSuccess else {
        throw Exception(name: "Pbkdf2Failed", description: "CCKeyDerivationPBKDF \(status)")
      }
      return out.map { String(format: "%02x", $0) }.joined()
    }

    AsyncFunction("crc32") { (data: Data) -> Double in
      return Double(Self.crc32(data))
    }

    AsyncFunction("deflateRaw") { (data: Data, level: Int) throws -> Data in
      return try Self.deflate(data)
    }

    // [CRC-32 of the UTF-8 bytes, u32 BE][UTF-8 length, u32 BE][raw deflate] — one call for data.json.
    AsyncFunction("deflateRawText") { (text: String, level: Int) throws -> Data in
      let bytes = Data(text.utf8)
      let packed = try Self.deflate(bytes)
      var out = Data(capacity: 8 + packed.count)
      Self.appendU32(&out, Self.crc32(bytes))
      Self.appendU32(&out, UInt32(truncatingIfNeeded: bytes.count))
      out.append(packed)
      return out
    }

    AsyncFunction("inflateRaw") { (data: Data, size: Int) throws -> Data in
      return try Self.inflate(data, size: size)
    }

    AsyncFunction("inflateRawText") { (data: Data, size: Int) throws -> String in
      let bytes = try Self.inflate(data, size: size)
      return String(decoding: bytes, as: UTF8.self)
    }

    AsyncFunction("aesGcmSeal") { (key: Data, nonce: Data, aad: Data, plain: Data) throws -> Data in
      guard key.count == 32, nonce.count == 12 else {
        throw Exception(name: "BadArgs", description: "key 32 / nonce 12 bytes")
      }
      let box = try AES.GCM.seal(plain, using: SymmetricKey(data: key), nonce: try AES.GCM.Nonce(data: nonce), authenticating: aad)
      var out = Data(box.ciphertext)
      out.append(box.tag)
      return out
    }

    // nil = the tag doesn't match (damaged file); other errors throw and the JS side retries in JS.
    AsyncFunction("aesGcmOpen") { (key: Data, nonce: Data, aad: Data, sealed: Data) throws -> Data? in
      guard key.count == 32, nonce.count == 12 else {
        throw Exception(name: "BadArgs", description: "key 32 / nonce 12 bytes")
      }
      guard sealed.count >= 16 else {
        return nil
      }
      let box = try AES.GCM.SealedBox(
        nonce: try AES.GCM.Nonce(data: nonce),
        ciphertext: Data(sealed.prefix(sealed.count - 16)),
        tag: Data(sealed.suffix(16)))
      do {
        return try AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: aad)
      } catch CryptoKitError.authenticationFailure {
        return nil
      }
    }

    AsyncFunction("sha256Hex") { (data: Data) -> String in
      return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
  }

  private static let crcTable: [UInt32] = (0..<256).map { i -> UInt32 in
    var c = UInt32(i)
    for _ in 0..<8 {
      c = (c & 1) != 0 ? (0xEDB8_8320 ^ (c >> 1)) : (c >> 1)
    }
    return c
  }

  static func crc32(_ data: Data) -> UInt32 {
    var c: UInt32 = 0xFFFF_FFFF
    crcTable.withUnsafeBufferPointer { table in
      data.withUnsafeBytes { (buf: UnsafeRawBufferPointer) in
        for b in buf {
          c = table[Int((c ^ UInt32(b)) & 0xFF)] ^ (c >> 8)
        }
      }
    }
    return c ^ 0xFFFF_FFFF
  }

  /** Raw DEFLATE of `data` (an empty input is the empty final block 03 00, as zlib writes it). */
  static func deflate(_ data: Data) throws -> Data {
    if data.isEmpty {
      return Data([0x03, 0x00])
    }
    let capacity = data.count + data.count / 8 + 1024
    var out = Data(count: capacity)
    let n = out.withUnsafeMutableBytes { (dst: UnsafeMutableRawBufferPointer) -> Int in
      data.withUnsafeBytes { (src: UnsafeRawBufferPointer) -> Int in
        guard let d = dst.bindMemory(to: UInt8.self).baseAddress, let s = src.bindMemory(to: UInt8.self).baseAddress else {
          return 0
        }
        return compression_encode_buffer(d, capacity, s, data.count, nil, COMPRESSION_ZLIB)
      }
    }
    guard n > 0 else {
      throw Exception(name: "DeflateFailed", description: "compression_encode_buffer")
    }
    out.count = n
    return out
  }

  /** Raw DEFLATE → exactly `size` bytes (the zip directory's size); anything shorter is a damaged entry. */
  static func inflate(_ data: Data, size: Int) throws -> Data {
    guard size >= 0 else {
      throw Exception(name: "BadArgs", description: "bad size")
    }
    if size == 0 {
      return Data()
    }
    guard !data.isEmpty else {
      throw Exception(name: "InflateFailed", description: "empty entry")
    }
    var out = Data(count: size)
    let n = out.withUnsafeMutableBytes { (dst: UnsafeMutableRawBufferPointer) -> Int in
      data.withUnsafeBytes { (src: UnsafeRawBufferPointer) -> Int in
        guard let d = dst.bindMemory(to: UInt8.self).baseAddress, let s = src.bindMemory(to: UInt8.self).baseAddress else {
          return 0
        }
        return compression_decode_buffer(d, size, s, data.count, nil, COMPRESSION_ZLIB)
      }
    }
    guard n == size else {
      throw Exception(name: "InflateFailed", description: "inflated \(n) of \(size) bytes")
    }
    return out
  }

  private static func appendU32(_ d: inout Data, _ v: UInt32) {
    d.append(contentsOf: [
      UInt8(truncatingIfNeeded: v >> 24), UInt8(truncatingIfNeeded: v >> 16),
      UInt8(truncatingIfNeeded: v >> 8), UInt8(truncatingIfNeeded: v),
    ])
  }

  private static func bytes(_ hex: String) -> [UInt8]? {
    let chars = Array(hex.utf8)
    guard chars.count % 2 == 0 else { return nil }
    var out = [UInt8]()
    out.reserveCapacity(chars.count / 2)
    var i = 0
    while i < chars.count {
      guard let v = UInt8(String(decoding: chars[i..<i + 2], as: UTF8.self), radix: 16) else { return nil }
      out.append(v)
      i += 2
    }
    return out
  }
}
