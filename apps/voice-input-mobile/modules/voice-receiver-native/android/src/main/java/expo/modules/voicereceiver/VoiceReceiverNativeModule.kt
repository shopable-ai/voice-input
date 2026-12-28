package expo.modules.voicereceiver

import android.content.Context
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executor
import java.util.concurrent.Executors

internal object ReceiverBridge {
  init { System.loadLibrary("voice_receiver") }
  external fun begin(key: String): Boolean
  external fun end(key: String)
  external fun cancel(key: String): Boolean
  external fun call(key: String, operation: String, input: ByteArray, save: ReceiverPendingSave?): ByteArray
}

class VoiceReceiverNativeModule : Module() {
  companion object {
    private const val PAIR = "pair"
    private const val MAX_REQUEST = 256 * 1024
    private const val MAX_BRIDGE_INPUT = 2 * MAX_REQUEST + 4096
    // Keep pairing, selection, revocation and exchanges ordered. An unreachable
    // computer must not block local enumeration or another device's preflight.
    private val worker = Executors.newSingleThreadExecutor()
    private val localReader = Executors.newSingleThreadExecutor()
    private val healthWorker = Executors.newFixedThreadPool(4)
    private val discoveryWorker = Executors.newSingleThreadExecutor()
  }

  private val lock = Any()
  private val jobs = mutableSetOf<String>()
  private val earlyCancel = linkedSetOf<String>()
  private var destroyed = false
  private val pointing = lazy { PointingSensors(context()) }

  private fun supported() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  private fun context(): Context = appContext.reactContext?.applicationContext ?: throw ReceiverFailure("native-unavailable")

  private fun submit(promise: Promise, key: String = UUID.randomUUID().toString(), executor: Executor = worker, action: (String) -> Any?) {
    if (!supported()) return promise.reject("unsupported-android", "unsupported-android", null)
    try {
      synchronized(lock) {
        if (destroyed || earlyCancel.remove(key)) throw ReceiverFailure("cancelled")
        if (!ReceiverBridge.begin(key)) throw ReceiverFailure("busy")
        jobs.add(key)
      }
    } catch (e: ReceiverFailure) {
      return promise.reject(e.reason, e.reason, null)
    } catch (_: LinkageError) {
      return promise.reject("native-unavailable", "native-unavailable", null)
    }
    executor.execute {
      settle(promise) {
        try { action(key) }
        finally { synchronized(lock) { ReceiverBridge.end(key); jobs.remove(key) } }
      }
    }
  }

  private fun settle(promise: Promise, action: () -> Any?) {
    try { promise.resolve(action()) }
    catch (e: ReceiverFailure) { promise.reject(e.reason, e.reason, null) }
    catch (_: Exception) { promise.reject("native-unavailable", "native-unavailable", null) }
    catch (_: LinkageError) { promise.reject("native-unavailable", "native-unavailable", null) }
  }

  private fun cancelExchange(id: String): Boolean = synchronized(lock) {
    if (!supported() || destroyed || !ReceiverBindings.uuid.matches(id)) return false
    val key = "exchange:$id"
    if (key in jobs) return ReceiverBridge.cancel(key)
    // A JS abort can reach the module before its async exchange invocation.
    if (earlyCancel.size >= 32) earlyCancel.remove(earlyCancel.first())
    earlyCancel.add(key)
    true
  }

  private fun call(key: String, operation: String, json: String, save: ReceiverPendingSave? = null): JSONObject {
    val input = json.toByteArray(Charsets.UTF_8)
    if (input.size > MAX_BRIDGE_INPUT) throw ReceiverFailure("invalid-request")
    try {
      val response = ReceiverBridge.call(key, operation, input, save)
      return JSONObject(response.toString(Charsets.UTF_8))
    } finally { input.fill(0) }
  }

  private fun bindings(key: String, onHealth: ((JSONObject) -> Unit)? = null) = ReceiverBindings(ReceiverVault(context()),
    { operation, input, save -> call(key, operation, input, save).also { response ->
      if (operation == "health" && onHealth != null) response.optJSONObject("health")?.let(onHealth)
    } },
    { fresh -> ReceiverDiscovery.find(context(), useCache = !fresh) })

  private fun bindingStatus(key: String, action: ReceiverBindings.() -> Map<String, Any?>?): Map<String, Any?>? {
    // The fixed target proof belongs to this operation's live health response.
    var health: JSONObject? = null
    val status = bindings(key) { health = it }.action() ?: return null
    return withFixedTargetProof(status, health)
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceReceiverNative")
    Function("isSupported") { supported() }
    AsyncFunction("discover") { promise: Promise ->
      if (!supported()) promise.reject("unsupported-android", "unsupported-android", null)
      else discoveryWorker.execute { settle(promise) {
        ReceiverDiscovery.find(context()).filterNot { it.legacy }.map(ReceiverCandidate::publicData)
      } }
    }
    AsyncFunction("discoverAsrBonjour") { promise: Promise ->
      if (!supported()) promise.resolve(mapOf("version" to 1, "services" to emptyList<Any>()))
      else {
        val discoveryContext = appContext.reactContext?.applicationContext
        if (discoveryContext == null) promise.reject("native-unavailable", "native-unavailable", null)
        else ReceiverDiscovery.findAsr(discoveryContext) { result ->
          settle(promise) { mapOf("version" to 1, "services" to result.getOrThrow().map(AsrBonjourCandidate::publicData)) }
        }
      }
    }
    AsyncFunction("pair") { address: String, code: String, promise: Promise ->
      submit(promise, PAIR) { bindingStatus(it) { pair(address, code) } }
    }
    AsyncFunction("pairForDevice") { address: String, deviceId: String, code: String, promise: Promise ->
      submit(promise, PAIR) { bindingStatus(it) { pairForDevice(address, deviceId, code) } }
    }
    AsyncFunction("pairDiscovered") { address: String, deviceId: String, promise: Promise ->
      submit(promise, PAIR) { bindingStatus(it) { pairDiscovered(address, deviceId) } }
    }
    AsyncFunction("reuseBinding") { address: String, promise: Promise ->
      submit(promise, PAIR) { bindingStatus(it) { reuseBinding(address) } }
    }
    AsyncFunction("reuseKnownBinding") { address: String, deviceId: String, epoch: String, promise: Promise ->
      submit(promise, PAIR) { bindingStatus(it) { reuseKnownBinding(address, deviceId, epoch) } }
    }
    Function("cancelPairing") { synchronized(lock) { PAIR in jobs && ReceiverBridge.cancel(PAIR) } }
    AsyncFunction("sampleDirection") { promise: Promise ->
      if (supported()) pointing.value.sample(promise)
      else promise.reject("unsupported-android", "方向传感器不可用，请手选电脑。", null)
    }
    AsyncFunction("listBindings") { promise: Promise ->
      submit(promise, executor = localReader) { bindings(it).listBindings() }
    }
    AsyncFunction("getStoredPairingEpoch") { promise: Promise ->
      submit(promise, executor = localReader) { bindings(it).getStoredPairingEpoch() }
    }
    AsyncFunction("getBinding") { promise: Promise ->
      submit(promise, executor = healthWorker) { bindingStatus(it) { getBinding() } }
    }
    AsyncFunction("checkBinding") { deviceId: String, epoch: String?, promise: Promise ->
      submit(promise, executor = healthWorker) { bindingStatus(it) { checkBinding(deviceId, epoch) } }
    }
    AsyncFunction("selectBinding") { deviceId: String, epoch: String, promise: Promise ->
      submit(promise) { bindingStatus(it) { selectBinding(deviceId, epoch) } }
    }
    AsyncFunction("revokeBinding") { deviceId: String, epoch: String?, promise: Promise ->
      submit(promise) { bindings(it).revokeBinding(deviceId, epoch) }
    }
    AsyncFunction("revoke") { promise: Promise -> submit(promise) { bindings(it).revoke() } }
    AsyncFunction("exchangeOnce") { request: String, promise: Promise ->
      val id = if (request.length <= MAX_REQUEST) runCatching { JSONObject(request).getString("attemptId") }.getOrNull() else null
      if (id == null || !ReceiverBindings.uuid.matches(id)) promise.reject("invalid-request", "invalid-request", null)
      else submit(promise, "exchange:$id") { bindings(it).exchange(request) }
    }
    Function("cancelExchange") { id: String -> cancelExchange(id) }
    OnDestroy {
      if (pointing.isInitialized()) pointing.value.close()
      synchronized(lock) { destroyed = true; jobs.forEach { ReceiverBridge.cancel(it) }; earlyCancel.clear() }
    }
  }
}

private fun withFixedTargetProof(status: Map<String, Any?>, health: JSONObject?): Map<String, Any?> {
  if (health == null || status["online"] != true || status["receiveReady"] != true || status["applyReady"] != true ||
      health.opt("senderId") != status["senderId"] || health.opt("deviceId") != status["targetDeviceId"] ||
      health.opt("pairingEpoch") != status["pairingEpoch"]) return status
  val capabilities = status["capabilities"] as? Map<*, *> ?: return status
  if (capabilities["directFocusedInput"] == true || capabilities["openDeskInvocation"] == true ||
      capabilities["panelDraftV1"] == true) return status
  val fixedBinding = (health.opt("targetBindingId") as? String)?.takeIf(ReceiverBindings.uuid::matches) ?: return status
  val currentTarget = health.optJSONObject("target")
  fun targetText(field: String): String? = (currentTarget?.opt(field) as? String)?.takeIf { value ->
    value.isNotBlank() && value.length <= 253 &&
      value.none { it.isISOControl() || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069' }
  }
  val id = targetText("id") ?: fixedBinding
  val kind = targetText("kind") ?: "macos_ax"
  val label = targetText("label") ?: "Mac"
  val matches = kind == "macos_ax" && id == fixedBinding
  val target = buildMap {
    put("id", id)
    put("kind", kind)
    put("label", label)
    if (matches) put("targetBindingId", fixedBinding)
  }
  return status + mapOf("target" to target, "applyReady" to matches)
}
