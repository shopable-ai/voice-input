package expo.modules.voicereceiver

import android.content.Context
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

internal fun interface ReceiverPendingSave {
  fun savePending(data: ByteArray): Boolean
}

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
    private val uuid = Regex("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
    private val targetIssue = Regex("[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
    // All vault operations and network exchanges share one process queue.
    private val worker = Executors.newSingleThreadExecutor()
    private val discoveryWorker = Executors.newSingleThreadExecutor()
  }

  private val lock = Any()
  private val jobs = mutableSetOf<String>()
  private val earlyCancel = linkedSetOf<String>()
  private var destroyed = false

  private fun supported() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  private fun context(): Context = appContext.reactContext?.applicationContext ?: throw ReceiverFailure("native-unavailable")

  private fun submit(promise: Promise, key: String = UUID.randomUUID().toString(), action: (String) -> Any?) {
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
    worker.execute {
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
    if (!supported() || destroyed || !uuid.matches(id)) return false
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

  private fun activePayload(binding: ReceiverBinding) = JSONObject().put("address", binding.address).put("binding", binding.json())

  private fun <T> vaultAction(action: () -> T): T = try { action() }
  catch (_: Exception) { throw ReceiverFailure("vault-unavailable") }

  private fun receiverText(json: JSONObject?, field: String): String? = (json?.opt(field) as? String)?.takeIf { value ->
    value.isNotBlank() && value.length <= 253 &&
      value.none { it.isISOControl() || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069' }
  }

  private fun status(binding: ReceiverBinding, health: JSONObject?, failure: String?): Map<String, Any?> {
    val receiveReady = health?.optBoolean("receiveReady") == true
    val applyReady = receiveReady && health?.optBoolean("applyReady") == true
    val capabilities = health?.optJSONObject("capabilities")
    val panelDraft = capabilities?.opt("panelDraftV1") == true
    val receiveBlockReason = if (panelDraft && !receiveReady) {
      (health?.opt("receiveBlockReason") as? String)?.takeIf { it == "receiver-paused" || it == "panel-draft-unbound" }
    } else null
    val directFocusedInput = binding.directFocusedInput
    val openDeskInvocation = !directFocusedInput && capabilities?.opt("openDeskInvocation") == true
    val applyBlockReason = health?.opt("applyBlockReason") as? String
    val focusedInputBlockReason = if ((openDeskInvocation || directFocusedInput) && receiveReady && !applyReady) {
      when (applyBlockReason) {
        "ACCESSIBILITY_PERMISSION", "permission-required", "shortcut-permission-required", "unavailable", "focus-required", "unbound",
        "unsafe-focused-target" -> applyBlockReason
        else -> null
      }
    } else null
    val currentTarget = if (directFocusedInput) null else health?.optJSONObject("target")
    val fixedBinding = if (!directFocusedInput && !openDeskInvocation && !panelDraft && applyReady) {
      (health?.opt("targetBindingId") as? String)?.takeIf { uuid.matches(it) }
    } else null
    val id = receiverText(currentTarget, "id") ?: fixedBinding
    val kind = receiverText(currentTarget, "kind") ?: fixedBinding?.let { "macos_ax" }
    val label = receiverText(currentTarget, "label") ?: fixedBinding?.let { "Mac" }
    val target = if (id != null && kind != null && label != null) buildMap<String, String> {
      put("id", id)
      put("kind", kind)
      put("label", label)
      if (panelDraft && kind == "opendesk-panel" && uuid.matches(id)) put("bindingId", id)
      if (kind == "macos_ax" && fixedBinding != null && id == fixedBinding) put("targetBindingId", fixedBinding)
      if (openDeskInvocation && kind == "macos_ax") {
        val issue = when (applyBlockReason) {
          "TARGET_NOT_FOUND" -> "focus-required"
          "CARET_AT_END_REQUIRED" -> "caret-at-end-required"
          "STATE_UNKNOWN", "ELEMENT_DISABLED", "ACTION_NOT_SUPPORTED" -> "editable-body-required"
          else -> receiverText(currentTarget, "issue")?.takeIf { it.length <= 40 && targetIssue.matches(it) }
        }
        if (issue != null) put("issue", issue)
      }
    } else null
    return mapOf(
      "state" to if (binding.epoch.isEmpty()) "PENDING" else "ACTIVE",
      "address" to binding.address,
      "senderId" to binding.senderId,
      "targetDeviceId" to binding.targetDeviceId,
      "pairingEpoch" to binding.epoch.ifEmpty { null },
      "pin" to binding.pin,
      "deviceName" to binding.deviceName,
      "online" to (health != null),
      "receiveReady" to receiveReady,
      "applyReady" to (applyReady && (fixedBinding == null || target?.get("targetBindingId") == fixedBinding)),
      "capabilities" to mapOf("openDeskInvocation" to openDeskInvocation, "directFocusedInput" to directFocusedInput,
        "panelDraftV1" to panelDraft,
        "focusedInputCaptureV1" to binding.focusedInputCaptureV1,
        "focusedInputNewlineV1" to (directFocusedInput && capabilities?.opt("focusedInputNewlineV1") == true),
        "focusedInputUndoV1" to (directFocusedInput && capabilities?.opt("focusedInputUndoV1") == true)),
      "target" to target,
      "reason" to (failure ?: receiveBlockReason ?: focusedInputBlockReason ?: when { !receiveReady -> "receiver-paused"; !applyReady -> "target-not-ready"; else -> null }),
    )
  }

  private fun health(key: String, binding: ReceiverBinding) = call(key, "health", activePayload(binding).toString())

  private fun checkBinding(key: String, vault: ReceiverVault, state: ReceiverVaultState, relocate: Boolean): Map<String, Any?>? {
    val binding = state.pending ?: state.active ?: return null
    var selected = binding
    var result = health(key, binding)
    val initialError = result.optString("error")
    if (relocate && initialError in setOf("offline", "timeout", "identity-mismatch", "tls-certificate-invalid")) {
      val candidates = runCatching { ReceiverDiscovery.find(context(), useCache = true) }.getOrDefault(emptyList())
        .filter { it.address != binding.address }
        .sortedBy { if (it.deviceId == binding.targetDeviceId) 0 else if (it.name == binding.deviceName) 1 else 2 }
        .take(4)
      for (candidate in candidates) {
        val next = binding.copy(address = candidate.address)
        val response = health(key, next)
        if (response.has("health")) {
          selected = next
          result = response
          break
        }
        if (response.optString("error") == "cancelled") return status(binding, null, "cancelled")
      }
    }
    val health = result.optJSONObject("health") ?: return status(binding, null, result.getString("error"))
    return saveHealth(vault, state, selected, health)
  }

  private fun saveHealth(vault: ReceiverVault, state: ReceiverVaultState, selected: ReceiverBinding, health: JSONObject): Map<String, Any?> {
    val capabilities = health.optJSONObject("capabilities")
    val active = selected.copy(epoch = health.getString("pairingEpoch"),
      deviceName = receiverText(health, "name") ?: selected.deviceName,
      directFocusedInput = capabilities?.opt("directFocusedInput") == true,
      focusedInputCaptureV1 = capabilities?.opt("focusedInputCaptureV1") == true)
    if (active != state.active || state.pending != null) vaultAction { vault.write(state.copy(active = active, pending = null)) }
    return status(active, health, null)
  }

  private fun reuseBinding(key: String, vault: ReceiverVault, state: ReceiverVaultState, address: String): Map<String, Any?>? {
    val active = state.active ?: return null
    if (state.pending != null) return null
    val candidate = active.copy(address = address)
    val result = health(key, candidate)
    if (result.optString("error") == "cancelled") throw ReceiverFailure("cancelled")
    val health = result.optJSONObject("health") ?: return null
    return saveHealth(vault, state, candidate, health)
  }

  private fun pair(key: String, address: String, code: String): Map<String, Any?>? {
    if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
    if (code.length != 6 || code.any { it !in '0'..'9' }) throw ReceiverFailure("invalid-code")
    val vault = ReceiverVault(context())
    val starting = vaultAction { vault.read() } ?: ReceiverVaultState()
    reuseBinding(key, vault, starting, address)?.let { return it }
    var staged: ReceiverBinding? = null
    val save = ReceiverPendingSave { data ->
      try {
        val binding = ReceiverBinding.parse(JSONObject(data.toString(Charsets.UTF_8)))
        vault.write(starting.copy(pending = binding))
        staged = binding
        true
      } catch (_: Exception) { false }
      finally { data.fill(0) }
    }
    val payload = JSONObject().put("address", address).put("code", code).put("senderId", starting.senderId).put("name", "Huajiuxu Android")
    val result = call(key, "pair", payload.toString(), save)
    val error = result.optString("error")
    if (error.isNotEmpty() && error != "pairing-pending") throw ReceiverFailure(error)
    val pending = staged ?: throw ReceiverFailure("vault-unavailable")
    if (error == "pairing-pending") {
      // Uncertain finish can only lead to a pinned status request with the stored token.
      return checkBinding(key, vault, starting.copy(pending = pending), relocate = false)
    }
    val active = pending.copy(epoch = result.getString("pairingEpoch"))
    val state = starting.copy(active = active, pending = null)
    vaultAction { vault.write(state) }
    return checkBinding(key, vault, state, relocate = false)
  }

  private fun exchange(key: String, request: String): Map<String, Any?> {
    val vault = ReceiverVault(context())
    val binding = vaultAction { vault.read()?.active } ?: throw ReceiverFailure("binding-unavailable")
    // Quote the JS envelope so it cannot replace the native endpoint or binding.
    val payload = activePayload(binding).put("exchangeJSON", request)
    val response = call(key, "exchange", payload.toString())
    if (response.has("error")) throw ReceiverFailure(response.getString("error"))
    return response.asMap()
  }

  private fun revoke(key: String): Map<String, Boolean> {
    val vault = ReceiverVault(context())
    val read = runCatching { vault.read() }
    val state = read.getOrNull()
    vaultAction {
      if (state != null) vault.write(state.copy(active = null, pending = null))
      else if (read.isFailure) vault.clearUnreadable()
    }
    val bindings = listOfNotNull(state?.active, state?.pending)
    val remote = bindings.map { binding ->
      val epoch = binding.epoch.ifEmpty { health(key, binding).optJSONObject("health")?.optString("pairingEpoch").orEmpty() }
      if (epoch.isEmpty()) false else call(key, "revoke", activePayload(binding.copy(epoch = epoch))
        .put("operationId", UUID.randomUUID().toString()).toString()).optBoolean("remoteRevoked")
    }
    return mapOf("localRevoked" to true, "remoteRevoked" to (remote.isNotEmpty() && remote.all { it }))
  }

  private fun JSONObject.asMap(): Map<String, Any?> = keys().asSequence().associateWith { get(it).fromJson() }
  private fun Any?.fromJson(): Any? = when (this) {
    JSONObject.NULL -> null
    is JSONObject -> asMap()
    is JSONArray -> List(length()) { get(it).fromJson() }
    else -> this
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
      submit(promise, PAIR) { pair(it, address, code) }
    }
    AsyncFunction("reuseBinding") { address: String, promise: Promise ->
      submit(promise, PAIR) { key ->
        if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
        val vault = ReceiverVault(context())
        vaultAction { vault.read() }?.let { reuseBinding(key, vault, it, address) }
      }
    }
    Function("cancelPairing") { synchronized(lock) { PAIR in jobs && ReceiverBridge.cancel(PAIR) } }
    // Resolve an existing local destination without waiting for health or LAN discovery.
    // null means no pairing, an empty epoch means unresolved (never treated as unpaired).
    AsyncFunction("getStoredPairingEpoch") { promise: Promise ->
      submit(promise) {
        val state = vaultAction { ReceiverVault(context()).read() }
        if (state?.pending != null) "" else state?.active?.epoch
      }
    }
    AsyncFunction("getBinding") { promise: Promise ->
      submit(promise) { key ->
        val vault = ReceiverVault(context())
        vaultAction { vault.read() }?.let { checkBinding(key, vault, it, relocate = true) }
      }
    }
    AsyncFunction("revoke") { promise: Promise -> submit(promise) { revoke(it) } }
    AsyncFunction("exchangeOnce") { request: String, promise: Promise ->
      val id = if (request.length <= MAX_REQUEST) runCatching { JSONObject(request).getString("attemptId") }.getOrNull() else null
      if (id == null || !uuid.matches(id)) promise.reject("invalid-request", "invalid-request", null)
      else submit(promise, "exchange:$id") { exchange(it, request) }
    }
    Function("cancelExchange") { id: String -> cancelExchange(id) }
    OnDestroy { synchronized(lock) { destroyed = true; jobs.forEach { ReceiverBridge.cancel(it) }; earlyCancel.clear() } }
  }
}
