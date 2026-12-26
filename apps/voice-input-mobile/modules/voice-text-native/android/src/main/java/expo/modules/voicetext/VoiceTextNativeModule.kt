package expo.modules.voicetext

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.view.View
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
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
  private class PendingRequest(val id: String, val epoch: Long, val focusedVoice: Boolean) {
    var promise: Promise? = null
    var call: Call? = null
  }

  private val requests = mutableMapOf<String, PendingRequest>()
  // Keep retired IDs across epochs so a queued request cannot claim a later reservation.
  private val reservedIds = mutableSetOf<String>()
  private var epoch = 0L
  private var foreground = true
  private var destroyed = false
  private val client by lazy {
    OkHttpClient.Builder()
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
      .proxy(Proxy.NO_PROXY).cookieJar(CookieJar.NO_COOKIES).cache(null)
      .protocols(listOf(Protocol.HTTP_1_1)).connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
      .addNetworkInterceptor { chain ->
        val sent = chain.request().tag(AtomicBoolean::class.java)
        // Even if OkHttp attempts a follow-up, allow only one exchange to send the body.
        if (chain.call().isCanceled() || sent?.compareAndSet(false, true) != true) throw IOException("cancelled")
        val response = chain.proceed(chain.request())
        // Preserve the 503 for the caller without following Retry-After: 0.
        if (response.code == 503) response.newBuilder().removeHeader("Retry-After").build() else response
      }.build()
  }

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
  private fun <T> vault(action: () -> T): T = try { synchronized(lock) { action() } } catch (_: Exception) { throw IllegalStateException("credential-unavailable") }
  private fun failed(code: String): Map<String, Any> = mapOf("error" to code)

  private fun finishLocked(pending: PendingRequest, result: Map<String, Any>) {
    if (pending.epoch != epoch || requests[pending.id] !== pending) return
    requests.remove(pending.id)
    settleLocked(pending, result)
  }

  private fun cancelLocked(pending: PendingRequest) {
    pending.call?.cancel()
    settleLocked(pending, failed("cancelled"))
  }

  private fun settleLocked(pending: PendingRequest, result: Map<String, Any>) {
    val promise = pending.promise
    pending.promise = null
    pending.call = null
    promise?.resolve(result)
  }

  private fun revokeLocked() {
    epoch++
    val revoked = requests.values.toList()
    requests.clear()
    revoked.forEach(::cancelLocked)
  }

  private fun leaveForeground() = synchronized(lock) {
    foreground = false
    revokeLocked()
  }

  private fun reserve(id: String, focusedVoice: Boolean): Boolean = synchronized(lock) {
    if (destroyed || !foreground || requests.size >= 2 || id.isBlank() || id.length > 100 || !reservedIds.add(id)) {
      false
    } else {
      requests[id] = PendingRequest(id, epoch, focusedVoice)
      true
    }
  }

  private fun startRequest(
    id: String, binding: String, endpoint: String, authorization: String, body: String,
    timeoutMs: Int, maxBytes: Int, promise: Promise
  ) {
    synchronized(lock) {
      val pending = requests[id]
      if (pending == null || pending.promise != null) {
        promise.resolve(failed("cancelled"))
        return
      }
      pending.promise = promise

      val bytes = body.toByteArray(Charsets.UTF_8)
      var enqueued = false
      try {
        val error = enqueueLocked(pending, binding, endpoint, authorization, bytes, timeoutMs, maxBytes)
        if (error == null) enqueued = true else finishLocked(pending, failed(error))
      } catch (_: Exception) {
        pending.call?.cancel()
        finishLocked(pending, failed("network-failed"))
      } finally {
        // Once queued, only the callback wipes the body, after OkHttp has finished with it.
        if (!enqueued) bytes.fill(0)
      }
    }
  }

  private fun enqueueLocked(
    pending: PendingRequest, binding: String, endpoint: String, authorization: String,
    bytes: ByteArray, timeoutMs: Int, maxBytes: Int
  ): String? {
    if (bytes.size > 256 * 1024 || maxBytes !in 1..131072 || timeoutMs !in 100..10000) return "request-limit"
    val v = try { record() } catch (_: Exception) { null } ?: return "credential-unavailable"
    if (v.descriptor != binding) return "credential-unavailable"
    val s = service(binding)
    val expected = if (s.getString("auth") == "bearer") "Bearer " + v.secret else ""
    if (endpoint != s.getString("endpoint") || authorization != expected || !validSecret(s, v.secret)) return "request-mismatch"
    val request = buildTextModelPost(endpoint, authorization, bytes, pending.focusedVoice)
    enqueue(pending, request, bytes, timeoutMs, maxBytes)
    return null
  }

  private fun enqueue(pending: PendingRequest, request: Request, bytes: ByteArray, timeoutMs: Int, maxBytes: Int) {
    val call = client.newBuilder().callTimeout(timeoutMs.toLong(), TimeUnit.MILLISECONDS)
      .build().newCall(request)
    pending.call = call
    call.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) = complete(failed(errorCode(e)))

      override fun onResponse(call: Call, response: Response) {
        val result = try {
          response.use { readResponse(call, it, maxBytes) }
        } catch (e: Exception) {
          failed(errorCode(e))
        }
        complete(result)
      }

      private fun complete(result: Map<String, Any>) {
        bytes.fill(0)
        synchronized(lock) { finishLocked(pending, result) }
      }
    })
  }

  private fun errorCode(e: Exception): String = when (e) {
    is SSLException -> "network-tls"
    is CharacterCodingException -> "response-json"
    is InterruptedIOException -> "timeout"
    else -> "network-failed"
  }

  private fun readResponse(call: Call, response: Response, maxBytes: Int): Map<String, Any> {
    if (call.isCanceled()) return failed("cancelled")
    val type = response.header("Content-Type") ?: ""
    if (response.code != 200) return mapOf("status" to response.code, "contentType" to type, "body" to "")
    if (response.header("Content-Encoding")?.lowercase()?.let { it != "identity" } == true) return failed("response-type")
    val rb = response.body ?: return failed("response-json")
    if (rb.contentLength() > maxBytes) return failed("response-limit")
    val out = ByteArrayOutputStream()
    val chunk = ByteArray(8192)
    rb.byteStream().use { stream ->
      while (true) {
        if (call.isCanceled()) return failed("cancelled")
        val n = stream.read(chunk)
        if (n < 0) break
        if (n > maxBytes - out.size()) return failed("response-limit")
        out.write(chunk, 0, n)
      }
    }
    val decoded = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
      .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(out.toByteArray())).toString()
    if (call.isCanceled()) return failed("cancelled")
    return mapOf("status" to 200, "contentType" to type, "body" to decoded)
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceTextNative")
    Function("focusControl") { reactTag: Int ->
      val reactContext = appContext.reactContext ?: return@Function
      val accessibility = reactContext.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
      if (!accessibility.isTouchExplorationEnabled) return@Function
      Handler(Looper.getMainLooper()).post {
        val view = runCatching { appContext.findView<View>(reactTag) }.getOrNull()
        if (view?.isShown == true && view.hasWindowFocus()) {
          view.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
        }
      }
      Unit
    }
    AsyncFunction("load") { vault { record()?.descriptor } }
    AsyncFunction("save") { descriptor: String, secret: String ->
      vault {
        revokeLocked()
        write(descriptor, secret)
      }
    }
    AsyncFunction("remove") {
      vault {
        revokeLocked()
        val f = vaultFile()
        f.delete()
        require(!f.baseFile.exists() && !File(f.baseFile.path + ".bak").exists())
        keyStore().deleteEntry(alias)
      }
    }
    AsyncFunction("read") { binding: String ->
      vault { val v = requireNotNull(record()); require(v.descriptor == binding); v.secret }
    }
    Function("reserve") { id: String -> reserve(id, focusedVoice = false) }
    Function("reserveFocusedVoice") { id: String -> reserve(id, focusedVoice = true) }
    Function("cancel") { id: String ->
      synchronized(lock) {
        requests.remove(id)?.let(::cancelLocked)
      }
      Unit
    }
    Function("revoke") { synchronized(lock) { revokeLocked() } }
    AsyncFunction("request") { id: String, binding: String, endpoint: String, authorization: String, body: String, timeoutMs: Int, maxBytes: Int, promise: Promise ->
      startRequest(id, binding, endpoint, authorization, body, timeoutMs, maxBytes, promise)
    }
    OnActivityEntersForeground { synchronized(lock) { foreground = true } }
    OnActivityEntersBackground { leaveForeground() }
    OnActivityDestroys { leaveForeground() }
    OnDestroy {
      synchronized(lock) {
        destroyed = true
        revokeLocked()
        reservedIds.clear()
      }
    }
  }
}

internal fun buildTextModelPost(endpoint: String, authorization: String, bytes: ByteArray, focusedVoice: Boolean): Request {
  val request = Request.Builder().url(endpoint).header("Accept", "application/json")
    .header("Accept-Encoding", "identity").header("Connection", "close")
    .tag(AtomicBoolean::class.java, AtomicBoolean(false))
    .post(bytes.toRequestBody("application/json".toMediaType()))
  if (authorization.isNotEmpty()) request.header("Authorization", authorization)
  if (focusedVoice) request.header("X-Voice-Refinement-Purpose", "focused-voice-refinement")
  return request.build()
}
