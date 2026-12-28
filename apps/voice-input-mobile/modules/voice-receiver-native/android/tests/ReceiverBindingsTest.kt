package expo.modules.voicereceiver

import org.json.JSONObject
import java.net.InetAddress
import java.util.UUID

// Standalone JVM regression. Compile ReceiverVault, ReceiverBindings and
// ReceiverDiscovery against android.jar, then run ReceiverBindingsTestKt
// with org.json ahead of android.jar. Only storage and JNI are simulated.
private class MemoryStore(var disk: String? = null) : ReceiverStore {
  var failWrite = false
  override fun read() = disk?.let { ReceiverVaultState.parse(JSONObject(it)) }
  override fun write(state: ReceiverVaultState) {
    check(!failWrite)
    disk = state.json().toString()
  }
}

private fun id() = UUID.randomUUID().toString()
private val sender = id()
private fun computer(n: Int) = ReceiverBinding("pc$n.local:9000", sender, id(), "test-token-$n",
  n.toString().padStart(64, '0'), id(), deviceName = "同名电脑")
private val a = computer(1).copy(directFocusedInput = true, focusedInputCaptureV1 = true)
private val b = computer(2)
private val c = computer(3)
private val d = computer(4)
private fun request(device: ReceiverBinding) = JSONObject().put("attemptId", id()).put("senderId", device.senderId)
  .put("targetDeviceId", device.targetDeviceId).put("pairingEpoch", device.epoch).put("expectedPin", device.pin)
private fun unavailable(reason: String = "binding-unavailable", action: () -> Unit) {
  val failure = runCatching(action).exceptionOrNull()
  check(failure is ReceiverFailure && failure.reason == reason) {
    "Expected $reason, got " + ((failure as? ReceiverFailure)?.reason ?: failure?.javaClass?.simpleName ?: "success")
  }
}

private class Lab(vararg devices: ReceiverBinding, active: ReceiverBinding? = a, pending: ReceiverBinding? = null) {
  val store = MemoryStore(JSONObject().put("senderId", sender).put("active", active?.json()?.apply {
    remove("panelDraftV1")
    remove("openDeskInvocation")
  }).put("pending", pending?.copy(epoch = "")?.json()).toString())
  val endpoints = devices.associateBy { it.address }.toMutableMap()
  val exchanges = mutableListOf<ReceiverBinding>()
  val probes = mutableListOf<ReceiverBinding>()
  val revocations = mutableListOf<ReceiverBinding>()
  var calls = 0
  var discoveries = 0
  var uncertain = false
  var automaticResult = "open"
  var automaticAttempts = 0
  var beforeHealthReturns: (() -> Unit)? = null
  var changeHealth: ((JSONObject) -> Unit)? = null
  var candidates = emptyList<ReceiverCandidate>()
  var freshCandidates: List<ReceiverCandidate>? = null
  fun load() = ReceiverBindings(store, ::invoke) { fresh ->
    discoveries++
    if (fresh) freshCandidates ?: candidates else candidates
  }
  private fun invoke(operation: String, input: String, save: ReceiverPendingSave?): JSONObject {
    calls++
    val payload = JSONObject(input)
    if (operation == "health") probes.add(ReceiverBinding.parse(payload.getJSONObject("binding")))
    val endpoint = endpoints[payload.getString("address")] ?: return JSONObject().put("error", "offline")
    if (operation == "pair" || operation == "pair-discovered") {
      check(payload.getString("senderId") == sender)
      if (operation == "pair-discovered") {
        check(!payload.has("code") && payload.getString("deviceId") == endpoint.targetDeviceId)
        automaticAttempts++
        if (automaticResult == "manual") return JSONObject().put("manual", true)
      } else if (payload.getString("code") != "012345") return JSONObject().put("error", "incorrect-code")
      val pending = endpoint.copy(epoch = "", deviceName = null, directFocusedInput = false, focusedInputCaptureV1 = false)
      val data = pending.json().toString().toByteArray()
      if (!save!!.savePending(data)) return JSONObject().put("error", "vault-unavailable")
      check(data.all { it == 0.toByte() } && pending in store.read()!!.bindings)
      if (operation == "pair-discovered" && automaticResult != "open") return JSONObject().put("error", automaticResult)
      if (uncertain) {
        endpoints.remove(endpoint.address)
        return JSONObject().put("error", "pairing-pending")
      }
      return JSONObject().put("pairingEpoch", endpoint.epoch)
    }
    val binding = ReceiverBinding.parse(payload.getJSONObject("binding"))
    if (binding.pin != endpoint.pin) return JSONObject().put("error", "identity-mismatch")
    if (binding.token != endpoint.token) return JSONObject().put("error", "authorization-revoked")
    check(binding.targetDeviceId == endpoint.targetDeviceId && binding.senderId == sender)
    if (operation == "health") {
      beforeHealthReturns?.also { beforeHealthReturns = null }?.invoke()
      return JSONObject().put("health", JSONObject().put("deviceId", endpoint.targetDeviceId)
        .put("senderId", sender).put("pairingEpoch", endpoint.epoch).put("name", endpoint.deviceName)
        .put("receiveReady", true).put("applyReady", true).put("capabilities", JSONObject()
          .put("directFocusedInput", endpoint.directFocusedInput).put("focusedInputCaptureV1", endpoint.focusedInputCaptureV1)
          .put("panelDraftV1", !endpoint.directFocusedInput)).also { changeHealth?.invoke(it) })
    }
    check(binding.epoch == endpoint.epoch)
    if (operation == "revoke") {
      check(binding !in store.read()!!.bindings)
      revocations.add(binding)
      return JSONObject().put("remoteRevoked", true)
    }
    check(operation == "exchange")
    val envelope = JSONObject(payload.getString("exchangeJSON"))
    check(envelope.getString("pairingEpoch") == binding.epoch && envelope.getString("targetDeviceId") == binding.targetDeviceId)
    exchanges.add(binding)
    return JSONObject().put("attemptId", envelope.getString("attemptId"))
  }
}

private fun migrationAndSelection() {
  val lab = Lab(a, b, c, pending = d)
  var bridge = lab.load()
  val rows = bridge.listBindings()
  check(rows.single { it["selected"] == true }["pairingEpoch"] == a.epoch)
  check(rows.single { it["state"] == "PENDING" }.let { it["pairingEpoch"] == null && it["selected"] == false })
  check(rows.none { "clientToken" in it || it["online"] == true || it["applyReady"] == true })
  check(bridge.getStoredPairingEpoch() == a.epoch && lab.calls == 0 && lab.discoveries == 0)
  check(bridge.getBinding()!!["targetDeviceId"] == a.targetDeviceId)
  for (device in listOf(b, c)) {
    check(bridge.pair(device.address, "012345")["selected"] == false)
    bridge = lab.load()
    check(bridge.getBinding()!!["pairingEpoch"] == a.epoch)
  }
  check(bridge.listBindings().count { it["state"] == "ACTIVE" && it["deviceName"] == a.deviceName } == 3)
  check(bridge.listBindings().single { it["state"] == "PENDING" }["targetDeviceId"] == d.targetDeviceId)
  check(bridge.selectBinding(c.targetDeviceId, c.epoch)["online"] == true)
  bridge = lab.load()
  check(bridge.getStoredPairingEpoch() == c.epoch)
  for (device in listOf(a, c, b, a)) {
    check(bridge.checkBinding(device.targetDeviceId, device.epoch)["online"] == true)
    bridge.exchange(request(device).toString())
    check(bridge.getStoredPairingEpoch() == c.epoch)
  }
  check(lab.exchanges.map { it.token } == listOf(a.token, c.token, b.token, a.token))
  val before = lab.calls
  unavailable { bridge.selectBinding(d.targetDeviceId, "") }
  unavailable { bridge.exchange(request(d.copy(epoch = "")).toString()) }
  unavailable { bridge.exchange(request(c.copy(epoch = b.epoch)).toString()) }
  unavailable { bridge.checkBinding(b.targetDeviceId, a.epoch) }
  unavailable { bridge.revokeBinding(c.targetDeviceId, a.epoch) }
  check(lab.calls == before && bridge.listBindings().size == 4)
}

private fun removalAndRePairing() {
  val lab = Lab(a, b, c)
  val bridge = lab.load()
  bridge.pair(b.address, "012345")
  check(bridge.revokeBinding(a.targetDeviceId, a.epoch)["remoteRevoked"] == true)
  check(lab.revocations.single().token == a.token)
  check(lab.load().getBinding() == null && bridge.getStoredPairingEpoch() == null)
  check(bridge.listBindings().single()["selected"] == false)
  bridge.pair(c.address, "012345")
  check(bridge.getBinding() == null)
  bridge.exchange(request(b).toString())
  unavailable { bridge.exchange(request(a).toString()) }
  bridge.selectBinding(c.targetDeviceId, c.epoch)
  val replacement = b.copy(epoch = id(), token = "new-token")
  lab.endpoints[b.address] = replacement
  check(bridge.pair(b.address, "012345")["pairingEpoch"] == replacement.epoch)
  check(bridge.listBindings().size == 2 && bridge.getStoredPairingEpoch() == c.epoch)
  unavailable { bridge.exchange(request(b).toString()) }
  unavailable { bridge.revokeBinding(b.targetDeviceId, b.epoch) }
  bridge.exchange(request(replacement).toString())
  check(lab.exchanges.last().token == replacement.token)
  lab.endpoints.remove(c.address)
  check(bridge.revoke() == mapOf("localRevoked" to true, "remoteRevoked" to false))
  check(bridge.getBinding() == null && bridge.listBindings().single()["targetDeviceId"] == b.targetDeviceId)
}

private fun pendingAndFailedPairing() {
  val lab = Lab(a, b, c, active = null)
  val bridge = lab.load()
  check(bridge.pair(a.address, "012345")["selected"] == true)
  val initial = lab.store.disk
  unavailable("incorrect-code") { bridge.pair(b.address, "123456") }
  lab.store.failWrite = true
  unavailable("vault-unavailable") { bridge.pair(b.address, "012345") }
  lab.store.failWrite = false
  check(lab.store.disk == initial)
  lab.uncertain = true
  for (device in listOf(b, c)) check(bridge.pair(device.address, "012345")["state"] == "PENDING")
  check(lab.load().listBindings().count { it["state"] == "PENDING" } == 2)
  check(bridge.getBinding()!!["targetDeviceId"] == a.targetDeviceId)
  lab.endpoints[b.address] = b
  check(bridge.checkBinding(b.targetDeviceId, null)["pairingEpoch"] == b.epoch)
  check(bridge.getStoredPairingEpoch() == a.epoch)
  check(bridge.revokeBinding(c.targetDeviceId, "")["localRevoked"] == true)
  check(bridge.listBindings().size == 2)
}

private fun relocationAndStaleHealth() {
  val lab = Lab(a, b)
  val bridge = lab.load()
  bridge.pair(b.address, "012345")
  lab.endpoints.remove(b.address)
  val next = b.copy(address = "new.local:9000")
  lab.endpoints[next.address] = next
  lab.candidates = listOf(ReceiverCandidate(b.deviceName!!, "pc1.local", 9000, b.targetDeviceId, false),
    ReceiverCandidate(b.deviceName, "new.local", 9000, b.targetDeviceId, false))
  check(bridge.checkBinding(b.targetDeviceId, b.epoch)["address"] == next.address)
  check(bridge.reuseBinding(next.address)!!["pairingEpoch"] == b.epoch)
  check(bridge.listBindings().size == 2 && bridge.getStoredPairingEpoch() == a.epoch)
  lab.endpoints.remove(next.address)
  val offline = bridge.selectBinding(b.targetDeviceId, b.epoch)
  check(offline["online"] == false && offline["targetDeviceId"] == b.targetDeviceId && offline["target"] == null)
  check((offline["capabilities"] as Map<*, *>)["panelDraftV1"] == true)
  check(lab.load().getStoredPairingEpoch() == b.epoch)
  lab.endpoints[next.address] = next.copy(deviceName = "新名称")
  lab.beforeHealthReturns = { lab.load().selectBinding(a.targetDeviceId, a.epoch) }
  check(bridge.checkBinding(b.targetDeviceId, b.epoch)["selected"] == false)
  check(bridge.getStoredPairingEpoch() == a.epoch)
  lab.beforeHealthReturns = { lab.load().revokeBinding(b.targetDeviceId, b.epoch) }
  unavailable { bridge.checkBinding(b.targetDeviceId, b.epoch) }
  check(bridge.listBindings().single()["targetDeviceId"] == a.targetDeviceId)
  check(lab.exchanges.isEmpty())
}

private fun remoteRevocationAndEpochReplacement() {
  val lab = Lab(a, b, pending = d)
  val bridge = lab.load()
  bridge.pair(b.address, "012345")
  val newA = a.copy(epoch = id(), token = "re-paired")
  lab.endpoints[a.address] = newA
  val revoked = bridge.getBinding()!!
  check(revoked["reason"] == "authorization-revoked" && revoked["selected"] == false)
  check(lab.load().getBinding() == null && bridge.listBindings().size == 2)
  unavailable { bridge.exchange(request(a).toString()) }
  check(bridge.pair(newA.address, "012345")["selected"] == false)
  check(bridge.listBindings().single { it["state"] == "PENDING" }["targetDeviceId"] == d.targetDeviceId)
  bridge.selectBinding(newA.targetDeviceId, newA.epoch)
  val replacement = newA.copy(epoch = id(), token = "third-token")
  lab.beforeHealthReturns = {
    lab.endpoints[a.address] = replacement
    lab.load().pair(a.address, "012345")
  }
  unavailable { bridge.checkBinding(newA.targetDeviceId, newA.epoch) }
  check(bridge.getBinding() == null)
  check(bridge.listBindings().single { it["targetDeviceId"] == a.targetDeviceId }["pairingEpoch"] == replacement.epoch)
  bridge.exchange(request(b).toString())
  check(lab.exchanges.single().token == b.token)
}

private fun overlappingHealthOnSameDevice() {
  val lab = Lab(a, b)
  val bridge = lab.load()
  bridge.pair(b.address, "012345")
  // An old response claiming readiness must not undo a newer offline result,
  // even if neither response changes the serialized capabilities.
  lab.beforeHealthReturns = {
    lab.endpoints.remove(b.address)
    check(lab.load().checkBinding(b.targetDeviceId, b.epoch)["online"] == false)
  }
  unavailable("cancelled") { bridge.checkBinding(b.targetDeviceId, b.epoch) }
  check(bridge.getBinding()!!["online"] == true && lab.exchanges.isEmpty())
  lab.endpoints[b.address] = b
  lab.beforeHealthReturns = { lab.load().selectBinding(b.targetDeviceId, b.epoch) }
  unavailable("cancelled") { bridge.getBinding() }
  check(bridge.getBinding()!!["pairingEpoch"] == b.epoch)
}

private fun lateAddressChange() {
  // A fresh check of the original address can succeed without writing anything.
  // Comparing the old record to the current vault alone cannot detect this race.
  val alias = a.copy(address = "192.168.1.40:48448")
  for (operation in listOf("manual", "discovered", "edit", "scan")) {
    val lab = Lab(a, alias)
    val before = lab.store.read()
    lab.beforeHealthReturns = {
      val latest = if (operation == "scan") lab.load().reuseKnownBinding(a.address, a.targetDeviceId, a.epoch)
        else lab.load().checkBinding(a.targetDeviceId, a.epoch)
      check(latest["online"] == true)
      check(lab.store.read() == before)
    }
    unavailable("cancelled") {
      when (operation) {
        "manual" -> lab.load().reuseBinding(alias.address)
        "discovered" -> lab.load().pairDiscovered(alias.address, a.targetDeviceId)
        "edit" -> lab.load().reuseKnownBinding(alias.address, a.targetDeviceId, a.epoch)
        "scan" -> lab.load().checkBinding(a.targetDeviceId, a.epoch)
      }
    }
    check(lab.store.read() == before && lab.automaticAttempts == 0 && lab.exchanges.isEmpty())
  }

  val newest = a.copy(address = "192.168.1.42:48449")
  val lab = Lab(alias, newest, b)
  lab.store.write(ReceiverVaultState(sender, listOf(a, b), b.identity))
  lab.candidates = listOf(alias.announcement())
  lab.beforeHealthReturns = {
    lab.candidates = listOf(newest.announcement())
    check(lab.load().checkBinding(a.targetDeviceId, a.epoch)["address"] == newest.address)
  }
  unavailable("cancelled") { lab.load().checkBinding(a.targetDeviceId, a.epoch) }
  check(lab.store.read()!!.lookup(a.identity) == newest)
  // Inspecting an address for A while probing B must not invalidate B.
  lab.beforeHealthReturns = { check(lab.load().reuseBinding(newest.address)!!["online"] == true) }
  check(lab.load().getBinding()!!["pairingEpoch"] == b.epoch && lab.exchanges.isEmpty())
  println("PC05: late manual, discovered, edit and scan results discarded, independent health preserved")
}

private fun ReceiverBinding.announcement() = ReceiverCandidate(deviceName!!, address.substringBeforeLast(':'),
  address.substringAfterLast(':').toInt(), targetDeviceId, false)

private fun reconnectEveryBinding() {
  val moved = b.copy(address = "192.168.1.40:48448")
  val portChange = moved.copy(address = "192.168.1.40:48449")
  val disputed = b.copy(address = "192.168.1.41:48448")
  val unreachable = (1..5).map { moved.announcement().copy(host = "192.168.1.$it") }
  for (selected in listOf(null, a.identity, b.identity)) {
    val lab = Lab(a, moved, disputed)
    lab.store.write(ReceiverVaultState(sender, listOf(a, b), selected))
    // An impostor at the old address, a valid but disputed endpoint, repeated
    // announcements, and five stale interfaces before the real one.
    lab.endpoints[b.address] = c.copy(address = b.address)
    lab.candidates = listOf(b.announcement(), a.announcement(), disputed.announcement(),
      disputed.announcement().copy(deviceId = c.targetDeviceId), disputed.announcement().copy(deviceId = null)) +
      unreachable + unreachable + listOf(moved.announcement(), moved.announcement())
    val bridge = lab.load()
    val row = if (selected == b.identity) bridge.getBinding()!! else bridge.checkBinding(b.targetDeviceId, b.epoch)
    check(row["online"] == true && row["address"] == moved.address && row["selected"] == (selected == b.identity))
    check(lab.probes.map { it.address } == listOf(b.address) + unreachable.map { it.address } + moved.address)
    check(lab.probes.all { it.copy(address = b.address) == b })
    check(lab.store.read()!!.selected == selected && lab.load().listBindings().size == 2)
    val persisted = lab.store.disk
    repeat(2) { check(lab.load().checkBinding(b.targetDeviceId, b.epoch)["online"] == true) }
    check(lab.store.disk == persisted && lab.discoveries == 1)

    // Explicit selection must not reuse the recent scan containing only the old port.
    lab.endpoints.remove(moved.address)
    lab.endpoints[portChange.address] = portChange
    lab.freshCandidates = listOf(moved.announcement(), portChange.announcement())
    val chosen = lab.load().selectBinding(b.targetDeviceId, b.epoch)
    check(chosen["selected"] == true && chosen["address"] == portChange.address && lab.discoveries == 2)
    val cold = lab.load()
    check(cold.getBinding()!!["address"] == portChange.address && lab.discoveries == 2)
    check(lab.exchanges.isEmpty() && lab.automaticAttempts == 0 && lab.revocations.isEmpty())
    cold.exchange(request(b).toString())
    check(lab.exchanges.single() == portChange.copy(panelDraftV1 = true))
  }
  println("PC04/05/06: stale and conflicting endpoints skipped, 3 selections preserved, fresh port and one exchange after reload")
}

private fun exactEditAndRecovery() {
  val moved = b.copy(address = "192.168.1.50:48448")
  val lab = Lab(a, moved)
  val original = ReceiverVaultState(sender, listOf(a, b), a.identity)
  lab.store.write(original)
  val bridge = lab.load()
  lab.candidates = listOf(moved.announcement())
  unavailable { bridge.reuseKnownBinding(a.address, b.targetDeviceId, "") }
  unavailable { bridge.reuseKnownBinding(a.address, b.targetDeviceId, a.epoch) }
  check(lab.calls == 0)
  unavailable("identity-mismatch") { bridge.reuseKnownBinding(a.address, b.targetDeviceId, b.epoch) }
  check(lab.probes.single() == b.copy(address = a.address))
  unavailable("offline") { bridge.reuseKnownBinding(b.address, b.targetDeviceId, b.epoch) }
  for (key in listOf("deviceId", "senderId", "pairingEpoch")) {
    lab.changeHealth = { it.put(key, id()) }
    unavailable("identity-mismatch") { bridge.reuseKnownBinding(moved.address, b.targetDeviceId, b.epoch) }
  }
  lab.changeHealth = null
  check(lab.discoveries == 0 && lab.store.read() == original)
  lab.store.failWrite = true
  unavailable("vault-unavailable") { bridge.reuseKnownBinding(moved.address, b.targetDeviceId, b.epoch) }
  check(lab.store.read() == original)
  lab.store.failWrite = false
  val edited = bridge.reuseKnownBinding(moved.address, b.targetDeviceId, b.epoch)
  check(edited["selected"] == false && edited["online"] == true && edited["address"] == moved.address)
  val saved = lab.store.read()!!
  check(saved.lookup(a.identity) == a && saved.lookup(b.identity) == moved.copy(panelDraftV1 = true))

  lab.endpoints.remove(moved.address)
  lab.candidates = listOf(a.announcement(), a.announcement().copy(deviceId = null))
  check(bridge.checkBinding(b.targetDeviceId, b.epoch)["online"] == false && lab.store.read() == saved)
  lab.endpoints[moved.address] = moved
  check(lab.load().checkBinding(b.targetDeviceId, b.epoch)["online"] == true)
  check(lab.store.read() == saved && lab.automaticAttempts == 0 && lab.exchanges.isEmpty())
  println("PC07/08: exact edit rejected wrong PC, sender and epoch, retained offline record, recovered without switching")
}

private fun revokedAddressCannotRePair() {
  for (operation in listOf("local", "scan", "edit", "discovered", "manual")) {
    val moved = b.copy(address = "192.168.1.51:48449", epoch = id(), token = "replacement")
    val lab = Lab(a, moved)
    lab.store.write(ReceiverVaultState(sender, listOf(a, b), a.identity))
    val bridge = lab.load()
    lab.candidates = listOf(moved.announcement(), b.announcement())
    when (operation) {
      "local" -> bridge.revokeBinding(b.targetDeviceId, b.epoch)
      "scan" -> check(bridge.checkBinding(b.targetDeviceId, b.epoch)["reason"] == "authorization-revoked")
      "edit" -> unavailable("authorization-revoked") { bridge.reuseKnownBinding(moved.address, b.targetDeviceId, b.epoch) }
      "discovered" -> unavailable("authorization-revoked") { bridge.pairDiscovered(moved.address, b.targetDeviceId) }
      "manual" -> check(bridge.reuseBinding(moved.address) == null)
    }
    val cold = lab.load()
    check(cold.listBindings().single()["targetDeviceId"] == a.targetDeviceId)
    check(cold.getStoredPairingEpoch() == a.epoch && !lab.store.disk!!.contains(b.token))
    val calls = lab.calls
    unavailable { cold.checkBinding(b.targetDeviceId, b.epoch) }
    unavailable { cold.exchange(request(b).toString()) }
    check(cold.pairDiscovered(moved.address, b.targetDeviceId) == null)
    check(lab.calls == calls && lab.automaticAttempts == 0 && lab.exchanges.isEmpty())
    check(cold.pair(moved.address, "012345")["pairingEpoch"] == moved.epoch)
    check(lab.store.read()!!.requiresCode.isEmpty() && lab.load().getStoredPairingEpoch() == a.epoch)
  }
  println("PC09: local and authenticated revocations persisted across reload, no auto-pair, explicit code restored one binding")
}

private fun legacyAndInvalidState() {
  val pending = a.copy(token = "pending-token", epoch = id())
  val lab = Lab(a, active = a, pending = pending)
  val bridge = lab.load()
  check(bridge.getBinding()!!["selected"] == true)
  check(bridge.listBindings().size == 2)
  check(bridge.revokeBinding(a.targetDeviceId, null)["remoteRevoked"] == false)
  check(bridge.listBindings().single()["pairingEpoch"] == a.epoch)
  val unresolved = Lab(b, active = null, pending = b).load()
  check(unresolved.getStoredPairingEpoch() == "" && unresolved.getBinding() == null)
  check(unresolved.checkBinding(b.targetDeviceId, "")["selected"] == false)
  check(unresolved.listBindings().single()["state"] == "ACTIVE")
  check(unresolved.getBinding() == null)

  // A failure to resolve the requested identity must never erase the whole vault.
  val invalid = JSONObject(lab.store.disk!!).put("version", 99).toString()
  lab.store.disk = invalid
  unavailable("vault-unavailable") { bridge.revokeBinding(a.targetDeviceId, a.epoch) }
  unavailable("vault-unavailable") { bridge.revoke() }
  check(lab.store.disk == invalid)
}

private fun discoveredPairing() {
  val lab = Lab(a, b, pending = d)
  val bridge = lab.load()
  val original = lab.store.read()
  lab.automaticResult = "manual"
  check(bridge.pairDiscovered(b.address, b.targetDeviceId) == null)
  check(lab.store.read() == original)
  for (problem in listOf("auto-pairing-closed", "auto-pairing-busy", "auto-pairing-rejected", "cancelled")) {
    lab.automaticResult = problem
    unavailable(problem) { bridge.pairDiscovered(b.address, b.targetDeviceId) }
    check(lab.store.read() == original)
  }
  lab.automaticResult = "open"
  val connected = bridge.pairDiscovered(b.address, b.targetDeviceId)!!
  check(connected["online"] == true && connected["selected"] == false && "clientToken" !in connected)
  val attempts = lab.automaticAttempts
  check(lab.load().pairDiscovered(b.address, b.targetDeviceId)!!["pairingEpoch"] == b.epoch)
  unavailable("identity-mismatch") { bridge.pairDiscovered(a.address, b.targetDeviceId) }
  check(lab.automaticAttempts == attempts && lab.store.read()!!.selected == a.identity)
  check(lab.exchanges.isEmpty() && lab.revocations.isEmpty())

  val first = Lab(b, active = null)
  first.automaticResult = "pairing-pending"
  val recovered = first.load().pairDiscovered(b.address, b.targetDeviceId)!!
  check(recovered["selected"] == true && recovered["pairingEpoch"] == b.epoch)
  check(first.automaticAttempts == 1 && first.load().listBindings().single()["state"] == "ACTIVE")
}

private fun discoveryPorts() {
  val hosts = receiverHosts(listOf("127.0.0.1", "192.168.1.40", "192.168.1.40", "192.168.1.41", "224.0.0.1", "0.0.0.0")
    .map(InetAddress::getByName))
  check(hosts == listOf("192.168.1.40", "192.168.1.41"))
  val host = "192.168.1.40"
  val first = resolvedReceiver("电脑 A [4444444444444444]", host, 48448, "1", "44444444-4444-4444-8444-444444444444")!!
  val second = resolvedReceiver("电脑 A [2222222222224222]", host, 48449, "1", "22222222-2222-4222-8222-222222222222")!!
  val legacy = resolvedReceiver("电脑 A", host, 48448, null, null)!!
  val moved = second.copy(host = "192.168.1.41")
  val records = listOf(legacy, first, first, second, moved)
  check(first.name == "电脑 A" && first.name == second.name)
  check(first.address == "$host:48448" && second.publicData()["port"] == 48449)
  check(resolvedReceiver("电脑 A", host, 48448, "2", first.deviceId) == null)
  check(resolvedReceiver("电脑 A", host, 0, "1", first.deviceId) == null)
  val endpoints = receiverEndpoints(records, reconnect = false)
  check(endpoints == listOf(first, second, moved))
  val conflict = second.copy(port = first.port)
  check(receiverEndpoints(records + conflict, reconnect = false) == listOf(first, conflict, second, moved))
  check(receiverEndpoints(records + conflict, reconnect = true) == listOf(second, moved))
  println("NSD synthetic records: " + endpoints.map { it.address } + ", conflicting address excluded from reconnect")
}

private fun scopedCodeRecovery() {
  val lab = Lab(a, b, c)
  val original = ReceiverVaultState(sender, listOf(a, b), a.identity)
  lab.store.write(original)
  val bridge = lab.load()
  lab.endpoints.remove(b.address)
  unavailable("offline") { bridge.pairForDevice(b.address, b.targetDeviceId, "012345") }
  unavailable("identity-mismatch") { bridge.pairForDevice(c.address, b.targetDeviceId, "012345") }
  check(lab.store.read() == original)
  lab.endpoints[b.address] = b
  check(bridge.pairForDevice(b.address, b.targetDeviceId, "000111")["pairingEpoch"] == b.epoch)
  val rotated = b.copy(epoch = id(), token = "test-replacement")
  lab.endpoints[b.address] = rotated
  unavailable("incorrect-code") { bridge.pairForDevice(b.address, b.targetDeviceId, "000111") }
  check(lab.store.read()!!.requiresCode.contains(b.targetDeviceId))
  unavailable("identity-mismatch") { bridge.pairForDevice(c.address, b.targetDeviceId, "012345") }
  check(lab.store.read()!!.bindings.single() == a)
  check(bridge.pairForDevice(b.address, b.targetDeviceId, "012345")["pairingEpoch"] == rotated.epoch)
  check(lab.load().getStoredPairingEpoch() == a.epoch)
  check(lab.automaticAttempts == 0 && lab.exchanges.isEmpty() && lab.revocations.isEmpty())
  val pending = Lab(a, pending = b)
  unavailable("offline") { pending.load().pairForDevice(b.address, b.targetDeviceId, "012345") }
  check(pending.store.read()!!.bindings.size == 2 && pending.load().getStoredPairingEpoch() == a.epoch)
  println("PC07/08/09: scoped recovery retains offline and pending grants, rejects other IDs and replaces revoked trust only")
}

fun main() {
  scopedCodeRecovery()
  discoveryPorts()
  discoveredPairing()
  migrationAndSelection()
  removalAndRePairing()
  pendingAndFailedPairing()
  relocationAndStaleHealth()
  remoteRevocationAndEpochReplacement()
  overlappingHealthOnSameDevice()
  lateAddressChange()
  reconnectEveryBinding()
  exactEditAndRecovery()
  revokedAddressCannotRePair()
  legacyAndInvalidState()
  println("ReceiverBindings JVM regression passed")
}
