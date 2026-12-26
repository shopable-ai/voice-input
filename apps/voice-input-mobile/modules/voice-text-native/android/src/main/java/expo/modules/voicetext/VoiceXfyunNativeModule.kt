package expo.modules.voicetext

import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.Authenticator
import okhttp3.ConnectionPool
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.utf8Size
import java.io.IOException
import java.net.Proxy
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private const val MAX_SEND_BYTES = 16 * 1024
private const val MAX_QUEUE_BYTES = 128 * 1024L
private const val MAX_REPLY_BYTES = 512_000
private const val MAX_SESSION_REPLIES = 4096
private const val MAX_SESSION_REPLY_BYTES = 8 * 1024 * 1024
private const val MAX_SESSIONS = 4
private const val MAX_PENDING_TRANSPORTS = 8
private val SOCKET_ID = Regex("[A-Za-z0-9_.-]{1,100}")
private val VAULT_LOCK = Any()

// OkHttp 4.12 can follow a 503 with Retry-After: 0 despite retryOnConnectionFailure(false).
// The cookie hook runs before each exchange. This per-upgrade guard allows one
// exchange and neither stores nor sends cookies.
internal class SingleXfyunUpgrade : CookieJar {
  private val started = AtomicBoolean(false)

  override fun loadForRequest(url: HttpUrl): List<Cookie> {
    if (!started.compareAndSet(false, true)) throw IOException("xfyun-follow-up-blocked")
    return emptyList()
  }

  override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) = Unit
}

class VoiceXfyunNativeModule : Module() {
  private val socketLock = Any()
  private val sessions = mutableMapOf<String, Session>()
  private var lifecycle = 0L
  private var foreground = true
  private var destroyed = false

  private class Session(val id: String, val appId: String) {
    var socket: WebSocket? = null
    var opened = false
    var replies = 0
    var replyBytes = 0L
  }

  private val client by lazy {
    OkHttpClient.Builder()
      .proxy(Proxy.NO_PROXY).authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .cookieJar(CookieJar.NO_COOKIES).cache(null)
      .protocols(listOf(Protocol.HTTP_1_1)).connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
      .callTimeout(5, TimeUnit.SECONDS).connectTimeout(4, TimeUnit.SECONDS)
      .writeTimeout(5, TimeUnit.SECONDS).pingInterval(15, TimeUnit.SECONDS)
      .addInterceptor { chain ->
        // OkHttp offers compression by default. Use plain vendor WebSocket frames.
        val response = chain.proceed(chain.request().newBuilder().removeHeader("Sec-WebSocket-Extensions").build())
        if (response.code == 101 && response.header("Sec-WebSocket-Extensions") != null) {
          response.close()
          throw IOException("xfyun-unexpected-extension")
        }
        response
      }
      .build()
  }

  private fun vault() = XfyunCredentialVault(requireNotNull(appContext.reactContext).noBackupFilesDir)

  private fun <T> updateVault(action: () -> T): T = try {
    synchronized(VAULT_LOCK) {
      synchronized(socketLock) {
        check(!destroyed)
        closeAllLocked()
      }
      action()
    }
  } catch (_: Exception) {
    throw IllegalStateException("xfyun-credential-unavailable")
  }

  private fun foregroundLocked(): Boolean = foreground && !destroyed &&
    (appContext.reactContext as? ReactContext)?.lifecycleState == LifecycleState.RESUMED

  private fun leaveForeground(destroy: Boolean = false) = synchronized(socketLock) {
    foreground = false
    lifecycle++
    if (destroy) destroyed = true
    closeAllLocked()
  }

  private fun closeAllLocked() {
    sessions.values.toList().forEach { finishLocked(it, "close", 1001) }
  }

  private fun emitLocked(session: Session, type: String, code: Int? = null, data: String? = null) {
    if (destroyed) return
    val event = mutableMapOf<String, Any>("id" to session.id, "type" to type)
    if (code != null) event["code"] = code
    if (data != null) event["data"] = data
    try {
      sendEvent("socket", event)
    } catch (_: Exception) {
      // The Expo runtime can disappear while a transport callback is pending.
    }
  }

  private fun finishLocked(session: Session, type: String, code: Int? = null) {
    if (sessions[session.id] !== session) return
    sessions.remove(session.id)
    val socket = session.socket
    session.socket = null
    // Drop any queued audio and abort a still-pending handshake immediately.
    try { socket?.cancel() } catch (_: Exception) { }
    emitLocked(session, type, code)
  }

  private fun openSocket(id: String, revision: String): Boolean {
    if (id.length > 100 || !SOCKET_ID.matches(id) || revision.length != 36 || !XFYUN_REVISION.matches(revision)) return false
    return try {
      val generation = synchronized(socketLock) {
        if (!foregroundLocked() || id in sessions || sessions.size >= MAX_SESSIONS) return false
        lifecycle
      }
      synchronized(VAULT_LOCK) {
        val credentials = vault().read() ?: return false
        if (credentials.revision != revision) return false
        val request = Request.Builder().url(credentials.signedEndpoint()).build()
        val transport = client.newBuilder().cookieJar(SingleXfyunUpgrade()).build()
        synchronized(socketLock) {
          if (!foregroundLocked() || lifecycle != generation || id in sessions || sessions.size >= MAX_SESSIONS) return false
          val dispatcher = transport.dispatcher
          if (dispatcher.queuedCallsCount() + dispatcher.runningCallsCount() >= MAX_PENDING_TRANSPORTS) return false
          val session = Session(id, credentials.appId)
          sessions[id] = session
          try {
            session.socket = transport.newWebSocket(request, listener(session))
            true
          } catch (_: Exception) {
            sessions.remove(id)
            false
          }
        }
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun sendFrame(id: String, text: String): Boolean {
    if (text.length > MAX_SEND_BYTES || text.utf8Size() > MAX_SEND_BYTES) return false
    val session = synchronized(socketLock) { sessions[id]?.takeIf { it.opened } } ?: return false
    val frame = try { xfyunAudioFrame(text, session.appId) } catch (_: Exception) { return false }
    val bytes = frame.utf8Size()
    if (bytes > MAX_SEND_BYTES) return false
    return synchronized(socketLock) {
      if (sessions[id] !== session) return false
      val socket = session.socket ?: return false
      try {
        socket.queueSize() + bytes <= MAX_QUEUE_BYTES && socket.send(frame)
      } catch (_: Exception) {
        finishLocked(session, "error")
        false
      }
    }
  }

  private fun listener(session: Session) = object : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) = synchronized(socketLock) {
      if (sessions[session.id] !== session) return@synchronized
      session.opened = true
      emitLocked(session, "open")
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      val bytes = if (text.length <= MAX_REPLY_BYTES) text.utf8Size() else Long.MAX_VALUE
      synchronized(socketLock) {
        if (sessions[session.id] !== session) return
        // OkHttp delivers complete messages. Cap what can reach the Expo event queue.
        if (bytes > MAX_REPLY_BYTES || ++session.replies > MAX_SESSION_REPLIES ||
          session.replyBytes + bytes > MAX_SESSION_REPLY_BYTES) {
          finishLocked(session, "error")
          return
        }
        session.replyBytes += bytes
      }
      val reply = try { xfyunReply(text) } catch (_: Exception) { null }
      synchronized(socketLock) {
        if (sessions[session.id] !== session) return
        when {
          reply == null -> finishLocked(session, "error")
          reply.code != 0 -> finishLocked(session, "error", reply.code)
          else -> emitLocked(session, "message", data = reply.data)
        }
      }
    }

    override fun onMessage(webSocket: WebSocket, bytes: ByteString) = synchronized(socketLock) {
      finishLocked(session, "error")
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = synchronized(socketLock) {
      finishLocked(session, "close", code)
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = synchronized(socketLock) {
      finishLocked(session, "error", response?.code?.takeIf { it != 101 })
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceXfyunNative")
    Events("socket")
    AsyncFunction("status") {
      try { synchronized(VAULT_LOCK) { vault().read()?.revision } } catch (_: Exception) { null }
    }
    AsyncFunction("save") { appId: String, apiKey: String, apiSecret: String ->
      val record = try { XfyunCredentials.create(appId, apiKey, apiSecret) } catch (_: Exception) {
        throw IllegalArgumentException("xfyun-invalid-credential")
      }
      updateVault { vault().save(record) }
    }
    AsyncFunction("remove") { updateVault { vault().remove() } }
    Function("open") { id: String, revision: String -> openSocket(id, revision) }
    Function("send") { id: String, text: String -> sendFrame(id, text) }
    Function("close") { id: String ->
      synchronized(socketLock) { sessions[id]?.let { finishLocked(it, "close", 1000) } }
      Unit
    }
    OnActivityEntersForeground { synchronized(socketLock) { foreground = true } }
    OnActivityEntersBackground { leaveForeground() }
    OnActivityDestroys { leaveForeground() }
    OnDestroy { leaveForeground(destroy = true) }
  }
}
