package expo.modules.voicetext

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.Proxy
import java.net.URI
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.SSLException

// One local app-scoped encrypted record; never use SharedPreferences or SQLite.
class VoiceTextNativeModule : Module() {
  private val lock = Any()
  private val alias = "voice-input.text-trial.v1"
  private val aad = "voice-input.text-trial.record.v1".toByteArray(Charsets.UTF_8)
  private var pending: String? = null
  private var call: Call? = null
  private fun vaultFile() = AtomicFile(File(requireNotNull(appContext.reactContext).noBackupFilesDir, "voice-text-v1.enc"))
  private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private fun key(create: Boolean): SecretKey {
    val ks = keyStore()
    (ks.getKey(alias, null) as? SecretKey)?.let { return it }
    require(create)
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256).setRandomizedEncryptionRequired(true).build())
    }.generateKey()
  }
  private data class Record(val descriptor: String, val secret: String)
  private fun record(): Record? {
    val file = vaultFile()
    if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
    val bytes = file.readFully()
    require(bytes.size in 29..32768 && bytes[0] == 1.toByte())
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
    c.updateAAD(aad)
    val plain = c.doFinal(bytes.copyOfRange(13, bytes.size))
    try {
      val v = JSONObject(String(plain, Charsets.UTF_8))
      return Record(v.getString("descriptor"), v.getString("secret"))
    } finally { plain.fill(0) }
  }
  private fun service(descriptor: String): JSONObject {
    require(descriptor.toByteArray().size <= 8192)
    val d = JSONObject(descriptor)
    for (k in listOf("id", "revision", "credentialRevision", "evidenceRef", "dataPolicy")) require(d.getString(k).isNotBlank())
    val s = d.getJSONObject("service")
    val u = URI(s.getString("endpoint"))
    require(u.scheme == "https" && u.host != null && u.rawUserInfo == null && u.rawQuery == null && u.rawFragment == null &&
      u.rawPath in listOf("/chat/completions", "/v1/chat/completions") && (u.port == -1 || u.port in 1..65535))
    require(s.getString("contractId") == "chat-completions-json-edits-v1" && s.getString("modelId").isNotBlank())
    require(s.getString("location") in listOf("local","company") && s.getString("auth") in listOf("none","bearer"))
    require(s.getString("location") != "company" || s.getString("auth") == "bearer")
    return s
  }
  private fun validSecret(s: JSONObject, secret: String) =
    if (s.getString("auth") == "none") secret.isEmpty() else secret.length in 1..4096 && secret.all { it.code in 33..126 }
  private fun write(descriptor: String, secret: String) {
    require(validSecret(service(descriptor), secret))
    val file = vaultFile()
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key(!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()))
    c.updateAAD(aad)
    val plain = JSONObject().put("descriptor", descriptor).put("secret", secret).toString().toByteArray(Charsets.UTF_8)
    val encrypted = try { c.doFinal(plain) } finally { plain.fill(0) }
    require(c.iv.size == 12)
    val output = file.startWrite()
    try {
      output.write(byteArrayOf(1)); output.write(c.iv); output.write(encrypted)
      file.finishWrite(output)
    } catch (e: Exception) { file.failWrite(output); throw e }
  }
  private fun clearLocked() { pending = null; call?.cancel(); call = null }
  private fun <T> vault(action: () -> T): T = try { synchronized(lock) { action() } } catch (_: Exception) { throw IllegalStateException("credential-unavailable") }
  private fun failed(code: String): Map<String, Any> = mapOf("error" to code)
  private fun send(id: String, binding: String, endpoint: String, authorization: String, body: String, timeoutMs: Int, maxBytes: Int): Map<String, Any> {
    val bytes = body.toByteArray(Charsets.UTF_8)
    if (bytes.size > 256 * 1024 || maxBytes !in 1..131072 || timeoutMs !in 100..10000) return failed("request-limit")
    val once = AtomicBoolean(false)
    val client = OkHttpClient.Builder()
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
      .proxy(Proxy.NO_PROXY).cookieJar(CookieJar.NO_COOKIES).cache(null)
      .protocols(listOf(Protocol.HTTP_1_1)).connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
      .callTimeout(timeoutMs.toLong(), TimeUnit.MILLISECONDS)
      .addNetworkInterceptor { chain ->
        // Even if the HTTP implementation attempts a follow-up (e.g. 503),
        // never allow a second network exchange to write the request.
        if (!once.compareAndSet(false, true) || chain.call().isCanceled()) throw IOException("cancelled")
        val response = chain.proceed(chain.request())
        // OkHttp follows 503 with Retry-After: 0 before returning the response.
        // Preserve the HTTP status for the caller and suppress that follow-up.
        if (response.code == 503) response.newBuilder().removeHeader("Retry-After").build() else response
      }.build()
    try {
      val c = synchronized(lock) {
        if (pending != id || call != null) return failed("cancelled")
        val v = try { record() } catch (_: Exception) { null } ?: return failed("credential-unavailable")
        if (v.descriptor != binding) return failed("credential-unavailable")
        val s = service(binding)
        val expected = if (s.getString("auth") == "bearer") "Bearer " + v.secret else ""
        if (endpoint != s.getString("endpoint") || authorization != expected || !validSecret(s, v.secret)) return failed("request-mismatch")
        val b = Request.Builder().url(endpoint).header("Accept", "application/json")
          .header("Accept-Encoding", "identity").header("Connection", "close")
          .post(bytes.toRequestBody("application/json".toMediaType()))
        if (authorization.isNotEmpty()) b.header("Authorization", authorization)
        client.newCall(b.build()).also { call = it }
      }
      c.execute().use { response ->
        if (c.isCanceled()) return failed("cancelled")
        val type = response.header("Content-Type") ?: ""
        if (response.code != 200) return mapOf("status" to response.code, "contentType" to type, "body" to "")
        if (response.header("Content-Encoding")?.lowercase()?.let { it != "identity" } == true) return failed("response-type")
        val rb = response.body ?: return failed("response-json")
        if (rb.contentLength() > maxBytes) return failed("response-limit")
        val out = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        rb.byteStream().use { stream ->
          while (true) {
            if (c.isCanceled()) return failed("cancelled")
            val n = stream.read(chunk)
            if (n < 0) break
            if (n > maxBytes - out.size()) return failed("response-limit")
            out.write(chunk, 0, n)
          }
        }
        val decoded = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(out.toByteArray())).toString()
        if (c.isCanceled()) return failed("cancelled")
        return mapOf("status" to 200, "contentType" to type, "body" to decoded)
      }
    } catch (_: SSLException) { return failed("network-tls") }
    catch (_: CharacterCodingException) { return failed("response-json") }
    catch (_: java.io.InterruptedIOException) { return failed(if (synchronized(lock) { pending != id }) "cancelled" else "timeout") }
    catch (_: Exception) { return failed(if (synchronized(lock) { pending != id }) "cancelled" else "network-failed") }
    finally {
      bytes.fill(0)
      client.connectionPool.evictAll()
      synchronized(lock) { if (pending == id) clearLocked() }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceTextNative")
    AsyncFunction("load") { vault { record()?.descriptor } }
    AsyncFunction("save") { descriptor: String, secret: String ->
      vault { clearLocked(); write(descriptor, secret) }
    }
    AsyncFunction("remove") {
      vault { clearLocked(); val f = vaultFile(); f.delete(); require(!f.baseFile.exists() && !File(f.baseFile.path + ".bak").exists()); keyStore().deleteEntry(alias) }
    }
    AsyncFunction("read") { binding: String ->
      vault { val v = requireNotNull(record()); require(v.descriptor == binding); v.secret }
    }
    Function("reserve") { id: String ->
      synchronized(lock) { if (pending != null || id.isBlank() || id.length > 100) false else { pending = id; true } }
    }
    Function("cancel") { id: String -> synchronized(lock) { if (pending == id) clearLocked() } }
    AsyncFunction("request") { id: String, binding: String, endpoint: String, authorization: String, body: String, timeoutMs: Int, maxBytes: Int ->
      try { send(id, binding, endpoint, authorization, body, timeoutMs, maxBytes) }
      finally { synchronized(lock) { if (pending == id) clearLocked() } }
    }
    OnDestroy { synchronized(lock) { clearLocked() } }
  }
}
