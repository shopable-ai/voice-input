package expo.modules.voicereceiver

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.net.Inet4Address
import java.net.Inet6Address
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

internal data class ReceiverCandidate(
  val name: String, val host: String, val port: Int, val deviceId: String?, val legacy: Boolean,
) {
  val address get() = if (host.contains(':')) "[$host]:$port" else "$host:$port"
  fun publicData() = mapOf("name" to name, "host" to host, "port" to port, "deviceId" to deviceId)
}

internal class ReceiverFailure(val reason: String) : Exception(reason)

internal data class AsrBonjourCandidate(val name: String, val endpoint: String) {
  fun publicData() = mapOf("name" to name, "endpoint" to endpoint)
}

@Suppress("DEPRECATION")
internal object ReceiverDiscovery {
  private const val receiverType = "_voice-input._tcp."
  private const val asrType = "_voice-asr._tcp."
  private const val maxCandidates = 16
  private const val asrTimeoutMs = 3_000L
  private val main = Handler(Looper.getMainLooper())
  private val scanLock = Any()
  private data class Scan(val time: Long, val candidates: List<ReceiverCandidate>)
  @Volatile private var last: Scan? = null

  // Accessed on the main handler. Older Android releases allow one resolve per NSD client.
  private var legacyResolve: NsdManager.ResolveListener? = null
  private val waitingForLegacyResolve = linkedSetOf<Lookup<*>>()
  private var asrLookup: Lookup<AsrBonjourCandidate>? = null

  fun find(context: Context, useCache: Boolean = false): List<ReceiverCandidate> = synchronized(scanLock) {
    if (useCache) last?.takeIf { SystemClock.elapsedRealtime() - it.time < 15_000 }?.let { return it.candidates }
    val scan = Lookup(context, receiverType, ::receiverCandidate)
    try {
      main.post(scan::start)
      scan.done.await(4_500, TimeUnit.MILLISECONDS)
    } finally {
      main.post { scan.finish() }
    }
    scan.failure?.let { throw it }
    val candidates = scan.snapshot().distinctBy { it.address }
    last = Scan(SystemClock.elapsedRealtime(), candidates)
    candidates
  }

  fun findAsr(context: Context, complete: (Result<List<AsrBonjourCandidate>>) -> Unit) {
    val deadline = SystemClock.uptimeMillis() + asrTimeoutMs
    main.post {
      asrLookup?.finish(ReceiverFailure("cancelled"))
      val scan = Lookup(context, asrType, ::asrCandidate, maxCandidates, deadline) { result ->
        asrLookup = null
        complete(result)
      }
      asrLookup = scan
      scan.start()
    }
  }

  private class Lookup<T : Any>(
    private val context: Context,
    private val serviceType: String,
    private val candidate: (NsdServiceInfo) -> T?,
    private var remainingResolves: Int = Int.MAX_VALUE,
    private val deadline: Long? = null,
    private val onFinished: ((Result<List<T>>) -> Unit)? = null,
  ) : NsdManager.DiscoveryListener {
    val done = CountDownLatch(1)
    @Volatile var failure: ReceiverFailure? = null
      private set
    private val results = linkedMapOf<String, T>()
    private val waiting = linkedMapOf<String, NsdServiceInfo>()
    private var manager: NsdManager? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var resolving: NsdManager.ResolveListener? = null
    private var closed = false
    private val timeout = Runnable { finish() }

    fun snapshot(): List<T> = synchronized(results) { results.values.toList() }

    fun start() {
      if (deadline != null) {
        if (SystemClock.uptimeMillis() >= deadline) return finish(ReceiverFailure("discovery-timeout"))
        main.postAtTime(timeout, deadline)
      }
      multicastLock = runCatching {
        context.getSystemService(WifiManager::class.java)?.createMulticastLock("Voice discovery")?.apply { acquire() }
      }.getOrNull()
      try {
        val nsd = context.getSystemService(NsdManager::class.java) ?: return fail()
        manager = nsd
        nsd.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, this)
      } catch (_: RuntimeException) { fail() }
    }

    fun finish(error: ReceiverFailure? = null) {
      if (closed) return
      closed = true
      failure = error
      main.removeCallbacks(timeout)
      waitingForLegacyResolve.remove(this)
      manager?.let { nsd ->
        if (Build.VERSION.SDK_INT >= 34) resolving?.let { runCatching { nsd.stopServiceResolution(it) } }
        runCatching { nsd.stopServiceDiscovery(this) }
      }
      multicastLock?.let { runCatching { it.release() } }
      done.countDown()
      onFinished?.invoke(if (error == null) Result.success(snapshot()) else Result.failure(error))
    }

    private fun fail() = finish(ReceiverFailure("discovery-unavailable"))
    override fun onStartDiscoveryFailed(type: String, code: Int) { main.post(::fail) }
    override fun onStopDiscoveryFailed(type: String, code: Int) = Unit
    override fun onDiscoveryStarted(type: String) = Unit
    override fun onDiscoveryStopped(type: String) = Unit

    override fun onServiceFound(info: NsdServiceInfo) {
      main.post {
        if (!closed && info.serviceType.trimEnd('.').equals(serviceType.trimEnd('.'), ignoreCase = true) && waiting.size < maxCandidates) {
          waiting[info.serviceName] = info
          resolveNext()
        }
      }
    }

    override fun onServiceLost(info: NsdServiceInfo) {
      main.post {
        if (closed) return@post
        waiting.remove(info.serviceName)
        synchronized(results) { results.remove(info.serviceName.trim()) }
      }
    }

    private fun resolveNext() {
      if (closed || resolving != null) return
      if (remainingResolves == 0) return finish()
      if (waiting.isEmpty()) {
        waitingForLegacyResolve.remove(this)
        return
      }
      val nsd = manager ?: return
      val legacy = Build.VERSION.SDK_INT < 34
      if (legacy && legacyResolve != null) {
        waitingForLegacyResolve.add(this)
        return
      }
      waitingForLegacyResolve.remove(this)
      val info = waiting.entries.first().let { waiting.remove(it.key)!! }
      remainingResolves--
      val listener = object : NsdManager.ResolveListener {
        override fun onResolveFailed(info: NsdServiceInfo, code: Int) = complete(null)
        override fun onServiceResolved(info: NsdServiceInfo) = complete(info)
        private fun complete(result: NsdServiceInfo?) {
          main.post {
            resolving = null
            if (legacyResolve === this) legacyResolve = null
            if (!closed) {
              result?.let(candidate)?.let {
                synchronized(results) { if (results.size < maxCandidates) results[info.serviceName.trim()] = it }
              }
            }
            if (legacy) waitingForLegacyResolve.toList().forEach { it.resolveNext() }
            resolveNext()
          }
        }
      }
      resolving = listener
      if (legacy) legacyResolve = listener
      try { nsd.resolveService(info, listener) }
      catch (_: SecurityException) {
        listener.onResolveFailed(info, NsdManager.FAILURE_INTERNAL_ERROR)
        if (serviceType == asrType) fail()
      }
      catch (_: RuntimeException) { listener.onResolveFailed(info, NsdManager.FAILURE_INTERNAL_ERROR) }
    }
  }

  private fun serviceName(info: NsdServiceInfo): String? = info.serviceName.trim().takeIf { name ->
    name.isNotEmpty() && name.length <= 253 &&
      name.none { it.isISOControl() || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069' }
  }

  private val receiverId = Regex("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
  private val legacySuffix = Regex(" \\[[a-f0-9]{16}\\]$")

  private fun receiverCandidate(info: NsdServiceInfo): ReceiverCandidate? {
    val name = serviceName(info) ?: return null
    val major = info.attributes["major"]?.toString(Charsets.US_ASCII)
    if (info.port !in 1..65535 || (major != null && major != "1")) return null
    val addresses = if (Build.VERSION.SDK_INT >= 34) info.hostAddresses else listOfNotNull(info.host)
    val ordered = addresses.sortedBy { it !is Inet4Address }
    val host = ordered.firstOrNull { address ->
      !address.isAnyLocalAddress && !address.isMulticastAddress && !address.isLoopbackAddress &&
        (address !is Inet6Address || !address.isLinkLocalAddress || address.scopeId != 0)
    }?.hostAddress ?: return null
    val deviceId = info.attributes["id"]?.toString(Charsets.US_ASCII)?.takeIf(receiverId::matches)
    val instanceId = deviceId?.replace("-", "")?.take(16)
    val displayName = if (instanceId != null) name.removeSuffix(" [$instanceId]") else name
    return ReceiverCandidate(displayName, host, info.port, deviceId, major == "1" && deviceId == null && legacySuffix.containsMatchIn(name))
  }

  private fun asrCandidate(info: NsdServiceInfo): AsrBonjourCandidate? {
    val name = serviceName(info) ?: return null
    val bytes = info.attributes.entries.singleOrNull { it.key.equals("endpoint", ignoreCase = true) }?.value ?: return null
    val endpoint = try { Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString() }
    catch (_: CharacterCodingException) { return null }
    return endpoint.takeIf { it.isNotBlank() }?.let { AsrBonjourCandidate(name, it) }
  }
}
