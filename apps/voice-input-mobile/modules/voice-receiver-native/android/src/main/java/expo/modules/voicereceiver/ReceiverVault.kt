package expo.modules.voicereceiver

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.system.Os
import android.system.OsConstants
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class ReceiverBinding(
  val address: String,
  val senderId: String,
  val targetDeviceId: String,
  val token: String,
  val pin: String,
  val epoch: String = "",
  val deviceName: String? = null,
  val directFocusedInput: Boolean = false,
  val focusedInputCaptureV1: Boolean = false,
  val panelDraftV1: Boolean = false,
  val openDeskInvocation: Boolean = false,
) {
  val identity get() = ReceiverIdentity(targetDeviceId, epoch)

  fun json() = JSONObject().put("address", address).put("senderId", senderId)
    .put("targetDeviceId", targetDeviceId).put("clientToken", token).put("pin", pin)
    .put("pairingEpoch", epoch).put("deviceName", deviceName)
    .put("directFocusedInput", directFocusedInput).put("focusedInputCaptureV1", focusedInputCaptureV1)
    .put("panelDraftV1", panelDraftV1).put("openDeskInvocation", openDeskInvocation)

  companion object {
    fun parse(json: JSONObject) = ReceiverBinding(
      json.getString("address"), json.getString("senderId"), json.getString("targetDeviceId"),
      json.getString("clientToken"), json.getString("pin"), json.optString("pairingEpoch"),
      json.optString("deviceName").ifBlank { null },
      json.optBoolean("directFocusedInput"), json.optBoolean("focusedInputCaptureV1"),
      json.optBoolean("panelDraftV1"), json.optBoolean("openDeskInvocation"),
    )
  }
}

internal data class ReceiverIdentity(val targetDeviceId: String, val epoch: String)

internal data class ReceiverVaultState(
  val senderId: String = UUID.randomUUID().toString(),
  val bindings: List<ReceiverBinding> = emptyList(),
  val selected: ReceiverIdentity? = null,
  // No credentials survive revocation. A rediscovered ID needs an explicit
  // code-based pairing, even after a cold start with auto-pairing enabled.
  val requiresCode: Set<String> = emptySet(),
) {
  init {
    // An uncertain re-pair may coexist with the old active authorization.
    require(bindings.all { it.senderId == senderId && it.targetDeviceId.isNotEmpty() })
    require(bindings.distinctBy { it.targetDeviceId to it.epoch.isEmpty() }.size == bindings.size)
    require(selected == null || (selected.epoch.isNotEmpty() && bindings.any { it.identity == selected }))
  }

  fun lookup(identity: ReceiverIdentity) = bindings.singleOrNull { it.identity == identity }
    ?: throw ReceiverFailure("binding-unavailable")

  fun without(binding: ReceiverBinding) = copy(bindings = bindings - binding,
    selected = selected?.takeUnless { it == binding.identity })

  fun revoked(binding: ReceiverBinding) = without(binding).copy(requiresCode = requiresCode + binding.targetDeviceId)

  fun json() = JSONObject().put("version", 2).put("senderId", senderId)
    .put("bindings", JSONArray().apply { bindings.forEach { put(it.json()) } })
    .put("requiresCode", JSONArray().apply { requiresCode.forEach { put(it) } })
    .put("selected", selected?.let { JSONObject().put("targetDeviceId", it.targetDeviceId).put("pairingEpoch", it.epoch) })

  companion object {
    fun parse(json: JSONObject): ReceiverVaultState {
      val senderId = json.getString("senderId")
      if (!json.has("version")) {
        val active = json.optJSONObject("active")?.let(ReceiverBinding::parse)
        val pending = json.optJSONObject("pending")?.let(ReceiverBinding::parse)
        require(pending == null || pending.epoch.isEmpty())
        return ReceiverVaultState(senderId, listOfNotNull(active, pending), active?.identity)
      }
      require(json.getInt("version") == 2)
      val array = json.getJSONArray("bindings")
      val selected = json.optJSONObject("selected")?.let {
        ReceiverIdentity(it.getString("targetDeviceId"), it.getString("pairingEpoch"))
      }
      val requiresCode = if (!json.has("requiresCode")) emptySet() else json.getJSONArray("requiresCode").let { ids ->
        List(ids.length()) { ids.getString(it) }.toSet()
      }
      return ReceiverVaultState(senderId, List(array.length()) { ReceiverBinding.parse(array.getJSONObject(it)) }, selected, requiresCode)
    }
  }
}

internal interface ReceiverStore {
  fun read(): ReceiverVaultState?
  fun write(state: ReceiverVaultState)
}

internal class ReceiverVault(context: Context) : ReceiverStore {
  // Keep the v1 key, AAD and sealed envelope. Migrate the JSON on the next mutation.
  private val maxFileSize = 256 * 1024L
  private val directory = context.noBackupFilesDir
  private val file = File(directory, "voice-receiver-binding-v1.enc")
  private val alias = "voice-input.receiver-binding.v1"
  private val aad = alias.toByteArray()

  private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun key(create: Boolean): SecretKey {
    (keyStore().getKey(alias, null) as? SecretKey)?.let { return it }
    check(create)
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256).setRandomizedEncryptionRequired(true).build())
    }.generateKey()
  }

  override fun read(): ReceiverVaultState? {
    if (!file.exists()) return null
    check(file.length() in 29..maxFileSize)
    val bytes = file.readBytes()
    check(bytes[0] == 1.toByte())
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
    cipher.updateAAD(aad)
    val plain = cipher.doFinal(bytes, 13, bytes.size - 13)
    try {
      return ReceiverVaultState.parse(JSONObject(plain.toString(Charsets.UTF_8)))
    } finally { plain.fill(0) }
  }

  override fun write(state: ReceiverVaultState) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(!file.exists()))
    cipher.updateAAD(aad)
    val plain = state.json().toString().toByteArray()
    val sealed = try { cipher.doFinal(plain) } finally { plain.fill(0) }
    check(cipher.iv.size == 12 && 13L + sealed.size <= maxFileSize)
    // Report write, sync and rename failures to CPace before it can send finish.
    val temp = File.createTempFile("voice-receiver-", ".enc", directory)
    try {
      FileOutputStream(temp).use { stream ->
        stream.write(1)
        stream.write(cipher.iv)
        stream.write(sealed)
        stream.fd.sync()
      }
      Os.rename(temp.path, file.path)
      syncDirectory()
    } finally { temp.delete() }
  }

  private fun syncDirectory() {
    val fd = Os.open(directory.path, OsConstants.O_RDONLY, 0)
    try { Os.fsync(fd) } finally { Os.close(fd) }
  }
}
