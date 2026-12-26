package expo.modules.voicetext

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import okhttp3.HttpUrl
import okio.ByteString.Companion.toByteString
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

private const val HOST = "iat.cn-huabei-1.xf-yun.com"
private const val PATH = "/v1"
private const val KEY_ALIAS = "voice-input.xfyun-iat.v1"
private const val VERSION: Byte = 1
private const val IV_SIZE = 12
private const val MAX_RECORD_BYTES = 1024
private const val KEYSTORE = "AndroidKeyStore"
private const val AES_GCM = "AES/GCM/NoPadding"
private val AAD = "voice-input.xfyun-iat.record.v1".toByteArray()
private val CREDENTIAL = Regex("[A-Za-z0-9_.~+/=-]{1,256}")
internal val XFYUN_REVISION = Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

// Never give this record a generated toString() that includes credentials.
internal class XfyunCredentials(val revision: String, val appId: String, val apiKey: String, val apiSecret: String) {
  init {
    require(XFYUN_REVISION.matches(revision))
    require(listOf(appId, apiKey, apiSecret).all { it.length <= 256 && CREDENTIAL.matches(it) })
  }

  companion object {
    fun create(appId: String, apiKey: String, apiSecret: String) =
      XfyunCredentials(UUID.randomUUID().toString(), appId, apiKey, apiSecret)
  }

  // Keep this canonical request and authorization format in sync with gateway.py.
  fun signedEndpoint(now: Date = Date()): HttpUrl {
    val date = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US).apply {
      timeZone = TimeZone.getTimeZone("GMT")
    }.format(now)
    val canonical = "host: $HOST\ndate: $date\nGET $PATH HTTP/1.1"
    val secret = apiSecret.toByteArray()
    val digest = try {
      Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(secret, "HmacSHA256")) }
        .doFinal(canonical.toByteArray())
    } finally {
      secret.fill(0)
    }
    val signature = digest.toByteString().base64()
    val authorization = "api_key=\"$apiKey\", algorithm=\"hmac-sha256\", " +
      "headers=\"host date request-line\", signature=\"$signature\""
    // HttpUrl represents WSS as HTTPS. newWebSocket performs the TLS upgrade.
    return HttpUrl.Builder().scheme("https").host(HOST).encodedPath(PATH)
      .addQueryParameter("host", HOST)
      .addQueryParameter("date", date)
      .addQueryParameter("authorization", authorization.toByteArray().toByteString().base64())
      .build()
  }
}

// Call under the module's vault lock, including reads (AtomicFile may recover its backup).
internal class XfyunCredentialVault(directory: File) {
  private val file = AtomicFile(File(directory, "xfyun-iat-v1.enc"))
  private fun keyStore() = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  private fun key(create: Boolean): SecretKey {
    (keyStore().getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    check(create)
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply {
      init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setRandomizedEncryptionRequired(true).build())
    }.generateKey()
  }

  private fun readBounded(): ByteArray? {
    val input = try {
      file.openRead()
    } catch (e: FileNotFoundException) {
      if (!file.baseFile.exists() && !sibling(".bak").exists()) return null
      throw e
    }
    return input.use { stream ->
      val buffer = ByteArray(MAX_RECORD_BYTES + 1)
      var size = 0
      while (size < buffer.size) {
        val count = stream.read(buffer, size, buffer.size - size)
        if (count < 0) break
        size += count
      }
      check(size <= MAX_RECORD_BYTES)
      buffer.copyOf(size)
    }
  }

  fun read(): XfyunCredentials? {
    val bytes = readBounded() ?: return null
    check(bytes.size >= 1 + IV_SIZE + 16 && bytes[0] == VERSION)
    val cipher = Cipher.getInstance(AES_GCM)
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 1, IV_SIZE))
    cipher.updateAAD(AAD)
    val plain = cipher.doFinal(bytes, 1 + IV_SIZE, bytes.size - 1 - IV_SIZE)
    try {
      val fields = plain.toString(Charsets.UTF_8).split('\n')
      check(fields.size == 4)
      return XfyunCredentials(fields[0], fields[1], fields[2], fields[3])
    } finally {
      plain.fill(0)
    }
  }

  fun save(record: XfyunCredentials): String {
    val cipher = Cipher.getInstance(AES_GCM)
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    cipher.updateAAD(AAD)
    check(cipher.iv.size == IV_SIZE)
    val plain = listOf(record.revision, record.appId, record.apiKey, record.apiSecret).joinToString("\n").toByteArray()
    val encrypted = try {
      byteArrayOf(VERSION) + cipher.iv + cipher.doFinal(plain)
    } finally {
      plain.fill(0)
    }
    val output = file.startWrite()
    try {
      output.write(encrypted)
      output.fd.sync()
      file.finishWrite(output)
    } catch (e: Exception) {
      file.failWrite(output)
      throw e
    }
    // AtomicFile's finishWrite can report a rename failure only to logcat.
    check(readBounded()?.contentEquals(encrypted) == true)
    return record.revision
  }

  fun remove() {
    file.delete()
    keyStore().deleteEntry(KEY_ALIAS)
    check(!file.baseFile.exists() && !sibling(".bak").exists() && !sibling(".new").exists())
  }

  private fun sibling(suffix: String) = File(file.baseFile.path + suffix)
}
