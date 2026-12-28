package expo.modules.voicereceiver

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

internal fun interface ReceiverPendingSave {
  fun savePending(data: ByteArray): Boolean
}

internal class ReceiverBindings(
  private val vault: ReceiverStore,
  private val call: (String, String, ReceiverPendingSave?) -> JSONObject,
  private val discover: (fresh: Boolean) -> List<ReceiverCandidate>,
) {
  private class Check(val binding: ReceiverBinding)

  companion object {
    // Shared by all module instances. Never hold this lock across network I/O.
    private val vaultLock = Any()
    private val checks = linkedSetOf<Check>()
    // One NSD service can advertise many interfaces. Bound the number of
    // network attempts even when every record claims the desired device ID.
    private const val MAX_RECONNECT_ENDPOINTS = 16
    val uuid = Regex("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
    private val targetIssue = Regex("[a-z][a-z0-9]*(?:-[a-z0-9]+)*")
  }

  private fun <T> vaultAction(action: () -> T): T = try { synchronized(vaultLock, action) }
  catch (e: ReceiverFailure) { throw e }
  catch (_: Exception) { throw ReceiverFailure("vault-unavailable") }

  private fun state() = vault.read() ?: throw ReceiverFailure("binding-unavailable")

  private fun activePayload(binding: ReceiverBinding) = JSONObject().put("address", binding.address).put("binding", binding.json())

  private fun receiverText(json: JSONObject?, field: String): String? = (json?.opt(field) as? String)?.takeIf { value ->
    value.isNotBlank() && value.length <= 253 &&
      value.none { it.isISOControl() || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069' }
  }

  private fun status(binding: ReceiverBinding, health: JSONObject?, failure: String?, selected: Boolean): Map<String, Any?> {
    val receiveReady = health?.optBoolean("receiveReady") == true
    val applyReady = receiveReady && health.optBoolean("applyReady")
    val capabilities = health?.optJSONObject("capabilities")
    val panelDraft = binding.panelDraftV1
    val receiveBlockReason = if (panelDraft && !receiveReady) {
      (health?.opt("receiveBlockReason") as? String)?.takeIf { it == "receiver-paused" || it == "panel-draft-unbound" }
    } else null
    val directFocusedInput = binding.directFocusedInput
    val openDeskInvocation = !directFocusedInput && binding.openDeskInvocation
    val applyBlockReason = health?.opt("applyBlockReason") as? String
    val focusedInputBlockReason = if ((openDeskInvocation || directFocusedInput) && receiveReady && !applyReady) {
      when (applyBlockReason) {
        "ACCESSIBILITY_PERMISSION", "permission-required", "shortcut-permission-required", "unavailable", "focus-required", "unbound",
        "unsafe-focused-target" -> applyBlockReason
        else -> null
      }
    } else null
    val currentTarget = if (directFocusedInput) null else health?.optJSONObject("target")
    val id = receiverText(currentTarget, "id")
    val kind = receiverText(currentTarget, "kind")
    val label = receiverText(currentTarget, "label")
    val target = if (id != null && kind != null && label != null) buildMap<String, String> {
      put("id", id)
      put("kind", kind)
      put("label", label)
      if (panelDraft && kind == "opendesk-panel" && uuid.matches(id)) put("bindingId", id)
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
      "selected" to selected,
      "state" to if (binding.epoch.isEmpty()) "PENDING" else "ACTIVE",
      "address" to binding.address,
      "senderId" to binding.senderId,
      "targetDeviceId" to binding.targetDeviceId,
      "pairingEpoch" to binding.epoch.ifEmpty { null },
      "pin" to binding.pin,
      "deviceName" to binding.deviceName,
      "online" to (health != null),
      "receiveReady" to receiveReady,
      "applyReady" to applyReady,
      "capabilities" to mapOf("openDeskInvocation" to openDeskInvocation, "directFocusedInput" to directFocusedInput,
        "panelDraftV1" to panelDraft,
        "focusedInputCaptureV1" to binding.focusedInputCaptureV1,
        "focusedInputNewlineV1" to (directFocusedInput && capabilities?.opt("focusedInputNewlineV1") == true),
        "focusedInputUndoV1" to (directFocusedInput && capabilities?.opt("focusedInputUndoV1") == true)),
      "target" to target,
      "reason" to (failure ?: receiveBlockReason ?: focusedInputBlockReason ?: when { !receiveReady -> "receiver-paused"; !applyReady -> "target-not-ready"; else -> null }),
    )
  }

  fun listBindings(): List<Map<String, Any?>> {
    val snapshot = vaultAction { vault.read() } ?: return emptyList()
    return snapshot.bindings.map { binding ->
      status(binding, null, if (binding.epoch.isEmpty()) "pairing-pending" else "unchecked", snapshot.selected == binding.identity)
    }
  }

  fun getStoredPairingEpoch(): String? = vaultAction {
    val snapshot = vault.read()
    snapshot?.selected?.epoch ?: if (snapshot?.bindings?.any { it.epoch.isEmpty() } == true) "" else null
  }

  fun getBinding(): Map<String, Any?>? {
    val check = vaultAction {
      val snapshot = vault.read() ?: return@vaultAction null
      snapshot.selected?.let(snapshot::lookup)?.let(::startCheck)
    } ?: return null
    val result = checkHealth(check) { reconnect(check, fresh = false) }
    // A late refresh must never make the caller display a previous selection.
    if (result["selected"] != true && result["reason"] != "authorization-revoked") throw ReceiverFailure("cancelled")
    return result
  }

  fun selectBinding(deviceId: String, epoch: String): Map<String, Any?> {
    if (epoch.isEmpty()) throw ReceiverFailure("binding-unavailable")
    val chosen = vaultAction {
      val current = state()
      val binding = current.lookup(ReceiverIdentity(deviceId, epoch))
      if (current.selected != binding.identity) vault.write(current.copy(selected = binding.identity))
      startCheck(binding)
    }
    return checkHealth(chosen) { reconnect(chosen, fresh = true) }
  }

  fun checkBinding(deviceId: String, epoch: String?): Map<String, Any?> {
    val check = vaultAction { startCheck(state().lookup(ReceiverIdentity(deviceId, epoch.orEmpty()))) }
    return checkHealth(check) { reconnect(check, fresh = false) }
  }

  private fun health(binding: ReceiverBinding) = call("health", activePayload(binding).toString(), null)

  // Called under vaultLock, in the same critical section as reading the record.
  // A newer check takes precedence even if it never changes the serialized state.
  private fun startCheck(binding: ReceiverBinding): Check {
    checks.removeAll { it.binding.identity == binding.identity }
    return Check(binding).also { checks.add(it) }
  }

  private fun ensureCurrent(check: Check) = synchronized(vaultLock) {
    if (check !in checks) {
      // A removed or replaced epoch is unavailable, even if a newer request
      // also invalidated this check. A live, superseded epoch is cancelled.
      vaultAction { state().lookup(check.binding.identity) }
      throw ReceiverFailure("cancelled")
    }
  }

  private fun checkHealth(check: Check, firstPair: Boolean = false,
                          probe: () -> Pair<String, JSONObject> = { check.binding.address to health(check.binding) }): Map<String, Any?> {
    try {
      val (address, result) = probe()
      return synchronized(vaultLock) {
        ensureCurrent(check)
        finishHealth(check.binding, address, result, firstPair)
      }
    } finally {
      synchronized(vaultLock) { checks.remove(check) }
    }
  }

  private fun reconnect(check: Check, fresh: Boolean): Pair<String, JSONObject> {
    val binding = check.binding
    val original = health(binding)
    when (original.optString("error")) {
      "offline", "timeout", "receiver-unavailable", "identity-mismatch", "tls-certificate-invalid" -> Unit
      else -> return binding.address to original
    }
    ensureCurrent(check)
    val records = runCatching { discover(fresh) }.getOrDefault(emptyList())
    // Resolve conflicts before filtering by ID, including on uncached scans.
    val endpoints = receiverEndpoints(records, reconnect = true).filter { it.address != binding.address }
    val candidates = endpoints.filter { it.deviceId == binding.targetDeviceId } +
      endpoints.filter { it.deviceId == null }.sortedBy { it.name != binding.deviceName }.take(4)
    for (candidate in candidates.take(MAX_RECONNECT_ENDPOINTS)) {
      ensureCurrent(check)
      val response = health(binding.copy(address = candidate.address))
      if (response.has("health") || response.optString("error") in setOf("cancelled", "authorization-revoked")) {
        return candidate.address to response
      }
    }
    return binding.address to original
  }

  // Check against the exact record used on the socket. A stale result must neither
  // resurrect a removed/re-paired device nor restore a previous global selection.
  private fun finishHealth(original: ReceiverBinding, address: String, result: JSONObject, firstPair: Boolean = false): Map<String, Any?> {
    val health = result.optJSONObject("health")
    if (health == null) {
      val error = result.getString("error")
      val selected = vaultAction {
        val current = state()
        if (original !in current.bindings) throw ReceiverFailure("binding-unavailable")
        if (error == "authorization-revoked") {
          vault.write(current.revoked(original))
          false
        } else current.selected == original.identity
      }
      return status(original, null, error, selected)
    }
    val epoch = health.optString("pairingEpoch")
    if (health.optString("senderId") != original.senderId || health.optString("deviceId") != original.targetDeviceId ||
        !uuid.matches(epoch) || (original.epoch.isNotEmpty() && original.epoch != epoch)) throw ReceiverFailure("identity-mismatch")
    val capabilities = health.optJSONObject("capabilities")
    val active = original.copy(address = address, epoch = epoch,
      deviceName = receiverText(health, "name") ?: original.deviceName,
      directFocusedInput = capabilities?.opt("directFocusedInput") == true,
      focusedInputCaptureV1 = capabilities?.opt("focusedInputCaptureV1") == true,
      panelDraftV1 = capabilities?.opt("panelDraftV1") == true,
      openDeskInvocation = capabilities?.opt("openDeskInvocation") == true)
    return status(active, health, null, saveAuthenticated(original, active, firstPair))
  }

  private fun saveAuthenticated(original: ReceiverBinding, active: ReceiverBinding, firstPair: Boolean): Boolean = vaultAction {
    val current = state()
    if (original !in current.bindings) throw ReceiverFailure("binding-unavailable")
    val next = if (original.epoch.isEmpty()) {
      // Replace only this device's previous epoch. A new epoch cannot inherit
      // an explicit selection, and checking a pending pairing never switches.
      val others = current.bindings.filterNot { it.targetDeviceId == original.targetDeviceId }
      val firstAuthorization = firstPair && active.targetDeviceId !in current.requiresCode && current.bindings.none { it.epoch.isNotEmpty() }
      val selected = if (firstAuthorization) active.identity
        else current.selected?.takeUnless { it.targetDeviceId == original.targetDeviceId }
      current.copy(bindings = others + active, selected = selected, requiresCode = current.requiresCode - active.targetDeviceId)
    } else current.copy(bindings = current.bindings.map { if (it == original) active else it })
    if (current != next) vault.write(next)
    next.selected == active.identity
  }

  // An edit is scoped to one existing authorization. Never try another saved
  // computer at the given address, another endpoint, or a new pairing.
  fun reuseKnownBinding(address: String, deviceId: String, epoch: String): Map<String, Any?> {
    if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
    if (epoch.isEmpty()) throw ReceiverFailure("binding-unavailable")
    val check = vaultAction { startCheck(state().lookup(ReceiverIdentity(deviceId, epoch))) }
    return verifyAddress(check, address)
  }

  private fun verifyAddress(check: Check, address: String): Map<String, Any?> {
    val result = checkHealth(check) { address to health(check.binding.copy(address = address)) }
    if (result["online"] != true) throw ReceiverFailure(result["reason"] as? String ?: "offline")
    return result
  }

  fun reuseBinding(address: String): Map<String, Any?>? {
    if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
    // An unscoped manual lookup does not know its identity yet. Reserve its
    // place now but only supersede earlier checks for the authenticated match.
    val attempts = vaultAction {
      vault.read()?.bindings.orEmpty().sortedBy { it.address != address }.map(::Check).also { checks.addAll(it) }
    }
    try {
      for (check in attempts) {
        val binding = check.binding
        val result = health(binding.copy(address = address))
        when (result.optString("error")) {
          "cancelled" -> throw ReceiverFailure("cancelled")
          "offline", "timeout", "invalid-address" -> return null
        }
        if (result.has("health") || result.optString("error") == "authorization-revoked") {
          val matched = synchronized(vaultLock) {
            ensureCurrent(check)
            val view = finishHealth(binding, address, result)
            checks.takeWhile { it !== check }.filter { it.binding.identity == binding.identity }.forEach { checks.remove(it) }
            view
          }
          if (matched["online"] == true) return matched
        }
      }
      return null
    } finally {
      synchronized(vaultLock) { checks.removeAll(attempts.toSet()) }
    }
  }

  fun pair(address: String, code: String): Map<String, Any?> {
    if (code.length != 6 || code.any { it !in '0'..'9' }) throw ReceiverFailure("invalid-code")
    reuseBinding(address)?.let { return it }
    return pairNew(address, code, null) ?: throw ReceiverFailure("invalid-response")
  }

  // Explicit recovery is bound to one saved device. Never fall back to
  // unscoped manual pairing or rotate a valid/uncertain grant on a timeout.
  fun pairForDevice(address: String, deviceId: String, code: String): Map<String, Any?> {
    if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
    if (!uuid.matches(deviceId)) throw ReceiverFailure("identity-mismatch")
    if (code.length != 6 || code.any { it !in '0'..'9' }) throw ReceiverFailure("invalid-code")
    return pairNew(address, code, deviceId) ?: throw ReceiverFailure("binding-unavailable")
  }

  // Only an explicit tap on a discovered row can start a code-free pairing.
  // null leaves the selected address in the ordinary six-digit form.
  fun pairDiscovered(address: String, deviceId: String): Map<String, Any?>? {
    if (address.length !in 1..350) throw ReceiverFailure("invalid-address")
    if (!uuid.matches(deviceId)) throw ReceiverFailure("identity-mismatch")
    return pairNew(address, null, deviceId)
  }

  private fun pairNew(address: String, code: String?, deviceId: String?): Map<String, Any?>? {
    val (starting, prior) = vaultAction {
      val snapshot = vault.read() ?: ReceiverVaultState()
      val known = snapshot.bindings.filter { it.targetDeviceId == deviceId }
      val binding = known.firstOrNull { it.epoch.isEmpty() } ?: known.firstOrNull()
      snapshot to binding?.let(::startCheck)
    }
    val firstPair = starting.bindings.none { it.epoch.isNotEmpty() }
    if (deviceId != null) {
      // A stale discovery list must not replace an existing pin or an uncertain finish.
      if (prior != null) {
        try { return verifyAddress(prior, address) }
        catch (failure: ReceiverFailure) {
          // Only authenticated revocation removes the exact prior record.
          if (code == null || failure.reason != "authorization-revoked") throw failure
          val latest = vaultAction { state() }
          if (deviceId !in latest.requiresCode || latest.bindings.any { it.targetDeviceId == deviceId }) throw failure
        }
      } else if (code != null && deviceId !in starting.requiresCode) {
        throw ReceiverFailure("binding-unavailable")
      }
      if (code == null && deviceId in starting.requiresCode) return null
    }
    var mismatchedDevice = false
    var staged: ReceiverBinding? = null
    val save = ReceiverPendingSave { data ->
      try {
        val binding = ReceiverBinding.parse(JSONObject(data.toString(Charsets.UTF_8)))
        vaultAction {
          val current = vault.read() ?: starting
          require(binding.senderId == starting.senderId && binding.epoch.isEmpty())
          if (deviceId != null) {
            mismatchedDevice = binding.targetDeviceId != deviceId
            require(!mismatchedDevice && (code != null || deviceId !in current.requiresCode) &&
              current.bindings.none { it.targetDeviceId == deviceId })
          }
          // Keep other uncertain finishes. A second attempt for the same
          // unresolved device requires checking or forgetting that record first.
          vault.write(current.copy(bindings = current.bindings + binding))
        }
        staged = binding
        true
      } catch (_: Exception) { false }
      finally { data.fill(0) }
    }
    val payload = JSONObject().put("address", address).put("senderId", starting.senderId).put("name", "Yulian Android")
    val result = if (code != null) call("pair", payload.put("code", code).toString(), save)
      else call("pair-discovered", payload.put("deviceId", deviceId).toString(), save)
    if (mismatchedDevice) throw ReceiverFailure("identity-mismatch")
    val error = result.optString("error")
    val confirmationTimedOut = error == "pairing-pending-timeout"
    if (error.isNotEmpty() && error != "pairing-pending" && !confirmationTimedOut) {
      // Explicit rejection after staging must not strand a pending row. A lost
      // finish reply is handled below via pinned health, without another start.
      if (code == null || error in setOf("incorrect-code", "code-unavailable", "code-locked")) staged?.let { rejected -> vaultAction {
        val current = state()
        if (rejected in current.bindings) vault.write(current.without(rejected))
      } }
      throw ReceiverFailure(error)
    }
    if (deviceId != null && staged == null && result.opt("manual") == true) return null
    val pending = staged ?: throw ReceiverFailure("vault-unavailable")
    if (error == "pairing-pending" || confirmationTimedOut) {
      val recovered = checkHealth(vaultAction { startCheck(pending) }, firstPair = firstPair)
      return if (confirmationTimedOut && recovered["state"] == "PENDING")
        recovered + ("confirmationTimedOut" to true) else recovered
    }
    val active = pending.copy(epoch = result.getString("pairingEpoch"))
    if (!uuid.matches(active.epoch)) throw ReceiverFailure("identity-mismatch")
    val check = vaultAction {
      saveAuthenticated(pending, active, firstPair)
      startCheck(active)
    }
    return checkHealth(check)
  }

  fun exchange(request: String): Map<String, Any?> {
    val envelope = JSONObject(request)
    val identity = ReceiverIdentity(envelope.optString("targetDeviceId"), envelope.optString("pairingEpoch"))
    if (identity.epoch.isEmpty()) throw ReceiverFailure("binding-unavailable")
    val binding = vaultAction { state().lookup(identity) }
    // Go validates the sender, pin, route and body against this frozen lane.
    val payload = activePayload(binding).put("exchangeJSON", request)
    val response = call("exchange", payload.toString(), null)
    if (response.has("error")) throw ReceiverFailure(response.getString("error"))
    return response.asMap()
  }

  fun revokeBinding(deviceId: String, epoch: String?) = revoke(ReceiverIdentity(deviceId, epoch.orEmpty()))

  fun revoke(identity: ReceiverIdentity? = null): Map<String, Boolean> {
    val binding = vaultAction {
      val current = vault.read()
      val target = identity ?: current?.selected ?: current?.bindings?.singleOrNull()?.takeIf { it.epoch.isEmpty() }?.identity
      if (target == null) return@vaultAction null
      val removed = current?.lookup(target) ?: throw ReceiverFailure("binding-unavailable")
      vault.write(current.revoked(removed))
      checks.removeAll { it.binding.identity == removed.identity }
      removed
    }
    val remote = binding != null && runCatching {
      val epoch = binding.epoch.ifEmpty { health(binding).optJSONObject("health")?.optString("pairingEpoch").orEmpty() }
      epoch.isNotEmpty() && call("revoke", activePayload(binding.copy(epoch = epoch))
        .put("operationId", UUID.randomUUID().toString()).toString(), null).optBoolean("remoteRevoked")
    }.getOrDefault(false)
    return mapOf("localRevoked" to true, "remoteRevoked" to remote)
  }

  private fun JSONObject.asMap(): Map<String, Any?> = keys().asSequence().associateWith { get(it).fromJson() }
  private fun Any?.fromJson(): Any? = when (this) {
    JSONObject.NULL -> null
    is JSONObject -> asMap()
    is JSONArray -> List(length()) { get(it).fromJson() }
    else -> this
  }
}
