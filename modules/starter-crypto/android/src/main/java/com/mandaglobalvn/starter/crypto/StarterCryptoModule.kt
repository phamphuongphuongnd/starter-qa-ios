package com.mandaglobalvn.starter.crypto

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.Deflater
import java.util.zip.Inflater
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Backup crypto + compression off the JS thread (AsyncFunction runs on a background queue):
 * - PBKDF2-HMAC-SHA256 (RFC 8018) for the backup password (B-101). The loop is written out over HMAC on the password's
 *   BYTES: PBEKeySpec takes a char[] whose encoding into bytes has differed between Android versions, and the key must
 *   match what @noble/hashes derives in JS (old files, other phones).
 * - Raw DEFLATE (RFC 1951, the zip "deflate" method) + CRC-32, AES-256-GCM (ciphertext ‖ 16-byte tag, like
 *   @noble/ciphers), SHA-256: the backup file's zip + envelope (src/backup/codec.ts). The JS side checks every function
 *   against known answers before first use and falls back to JS when one differs.
 */
class StarterCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StarterCrypto")

    AsyncFunction("pbkdf2Sha256") { passwordHex: String, saltHex: String, iterations: Int, keyLength: Int ->
      require(iterations >= 1) { "iterations must be >= 1" }
      require(keyLength in 1..1024) { "bad key length" }
      toHex(pbkdf2(fromHex(passwordHex), fromHex(saltHex), iterations, keyLength))
    }

    AsyncFunction("crc32") { data: ByteArray ->
      crc32(data).toDouble()
    }

    AsyncFunction("deflateRaw") { data: ByteArray, level: Int ->
      deflate(data, level)
    }

    // [CRC-32 of the UTF-8 bytes, u32 BE][UTF-8 length, u32 BE][raw deflate] — one call for data.json.
    AsyncFunction("deflateRawText") { text: String, level: Int ->
      val bytes = text.toByteArray(Charsets.UTF_8)
      val packed = deflate(bytes, level)
      val out = ByteArray(8 + packed.size)
      putU32(out, 0, crc32(bytes))
      putU32(out, 4, bytes.size.toLong())
      System.arraycopy(packed, 0, out, 8, packed.size)
      out
    }

    AsyncFunction("inflateRaw") { data: ByteArray, size: Int ->
      inflate(data, size)
    }

    AsyncFunction("inflateRawText") { data: ByteArray, size: Int ->
      String(inflate(data, size), Charsets.UTF_8)
    }

    AsyncFunction("aesGcmSeal") { key: ByteArray, nonce: ByteArray, aad: ByteArray, plain: ByteArray ->
      gcm(Cipher.ENCRYPT_MODE, key, nonce, aad).doFinal(plain)
    }

    // null = the tag doesn't match (damaged file); other errors throw and the JS side retries in JS.
    AsyncFunction("aesGcmOpen") { key: ByteArray, nonce: ByteArray, aad: ByteArray, sealed: ByteArray ->
      try {
        gcm(Cipher.DECRYPT_MODE, key, nonce, aad).doFinal(sealed)
      } catch (e: AEADBadTagException) {
        null
      }
    }

    AsyncFunction("sha256Hex") { data: ByteArray ->
      toHex(MessageDigest.getInstance("SHA-256").digest(data))
    }
  }

  companion object {
    private const val H_LEN = 32

    fun pbkdf2(password: ByteArray, salt: ByteArray, iterations: Int, keyLength: Int): ByteArray {
      val mac = Mac.getInstance("HmacSHA256")
      // SecretKeySpec refuses an empty key; HMAC pads a short key with zeros, so one zero byte is the same key.
      mac.init(SecretKeySpec(if (password.isEmpty()) ByteArray(1) else password, "HmacSHA256"))
      val blocks = (keyLength + H_LEN - 1) / H_LEN
      val out = ByteArray(blocks * H_LEN)
      for (i in 1..blocks) {
        mac.update(salt)
        mac.update(byteArrayOf((i ushr 24).toByte(), (i ushr 16).toByte(), (i ushr 8).toByte(), i.toByte()))
        var u = mac.doFinal()
        val t = u.copyOf()
        for (j in 1 until iterations) {
          u = mac.doFinal(u)
          for (k in 0 until H_LEN) t[k] = (t[k].toInt() xor u[k].toInt()).toByte()
        }
        System.arraycopy(t, 0, out, (i - 1) * H_LEN, H_LEN)
      }
      return out.copyOf(keyLength)
    }

    fun crc32(data: ByteArray): Long {
      val c = CRC32()
      c.update(data, 0, data.size)
      return c.value
    }

    /** Raw DEFLATE (nowrap: no zlib header / trailer), as in a zip entry. */
    fun deflate(data: ByteArray, level: Int): ByteArray {
      require(level in 0..9) { "bad level" }
      val d = Deflater(level, true)
      try {
        d.setInput(data)
        d.finish()
        val out = ByteArrayOutputStream(maxOf(64, data.size / 4))
        val buf = ByteArray(64 * 1024)
        while (!d.finished()) {
          val n = d.deflate(buf)
          out.write(buf, 0, n)
        }
        return out.toByteArray()
      } finally {
        d.end()
      }
    }

    /** Raw DEFLATE → exactly `size` bytes (the zip directory's size); anything else is a damaged entry. */
    fun inflate(data: ByteArray, size: Int): ByteArray {
      require(size >= 0) { "bad size" }
      val inf = Inflater(true)
      try {
        // nowrap needs one extra byte after the stream (java.util.zip.Inflater docs).
        val input = data.copyOf(data.size + 1)
        inf.setInput(input)
        val out = ByteArray(size)
        var n = 0
        while (n < size) {
          val k = inf.inflate(out, n, size - n)
          if (k == 0) break // finished, out of input or wants a dictionary: short entry
          n += k
        }
        if (n != size) throw IllegalStateException("inflated size $n != $size")
        if (!inf.finished()) {
          // The stream must end exactly here (a longer entry than its directory says is damaged).
          val extra = ByteArray(1)
          if (inf.inflate(extra) != 0 || !inf.finished()) throw IllegalStateException("entry longer than its size")
        }
        return out
      } finally {
        inf.end()
      }
    }

    private fun gcm(mode: Int, key: ByteArray, nonce: ByteArray, aad: ByteArray): Cipher {
      require(key.size == 32) { "key must be 32 bytes" }
      require(nonce.size == 12) { "nonce must be 12 bytes" }
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
      c.updateAAD(aad)
      return c
    }

    private fun putU32(b: ByteArray, at: Int, v: Long) {
      b[at] = (v ushr 24).toByte()
      b[at + 1] = (v ushr 16).toByte()
      b[at + 2] = (v ushr 8).toByte()
      b[at + 3] = v.toByte()
    }

    private fun fromHex(s: String): ByteArray {
      require(s.length % 2 == 0) { "odd hex length" }
      return ByteArray(s.length / 2) { i -> s.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
    }

    private val HEX = "0123456789abcdef".toCharArray()

    private fun toHex(b: ByteArray): String {
      val out = CharArray(b.size * 2)
      for (i in b.indices) {
        val v = b[i].toInt() and 0xff
        out[i * 2] = HEX[v ushr 4]
        out[i * 2 + 1] = HEX[v and 0x0f]
      }
      return String(out)
    }
  }
}
