package expo.modules.voicereceiver

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.system.Os
import android.system.OsConstants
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
) {
  fun json() = JSONObject().put("address", address).put("senderId", senderId)
    .put("targetDeviceId", targetDeviceId).put("clientToken", token).put("pin", pin)
    .put("pairingEpoch", epoch).put("deviceName", deviceName)
    .put("directFocusedInput", directFocusedInput).put("focusedInputCaptureV1", focusedInputCaptureV1)

  companion object {
    fun parse(json: JSONObject) = ReceiverBinding(
      json.getString("address"), json.getString("senderId"), json.getString("targetDeviceId"),
      json.getString("clientToken"), json.getString("pin"), json.optString("pairingEpoch"),
      json.optString("deviceName").ifBlank { null },
      json.optBoolean("directFocusedInput"), json.optBoolean("focusedInputCaptureV1"),
    )
  }
}

internal data class ReceiverVaultState(
  val senderId: String = UUID.randomUUID().toString(),
  val active: ReceiverBinding? = null,
  val pending: ReceiverBinding? = null,
)

internal class ReceiverVault(context: Context) {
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

  fun read(): ReceiverVaultState? {
    if (!file.exists()) return null
    check(file.length() in 29..16384)
    val bytes = file.readBytes()
    check(bytes[0] == 1.toByte())
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
    cipher.updateAAD(aad)
    val plain = cipher.doFinal(bytes, 13, bytes.size - 13)
    try {
      val json = JSONObject(plain.toString(Charsets.UTF_8))
      return ReceiverVaultState(json.getString("senderId"),
        json.optJSONObject("active")?.let(ReceiverBinding::parse),
        json.optJSONObject("pending")?.let(ReceiverBinding::parse))
    } finally { plain.fill(0) }
  }

  fun write(state: ReceiverVaultState) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(!file.exists()))
    cipher.updateAAD(aad)
    val plain = JSONObject().put("senderId", state.senderId).put("active", state.active?.json())
      .put("pending", state.pending?.json()).toString().toByteArray()
    val sealed = try { cipher.doFinal(plain) } finally { plain.fill(0) }
    check(cipher.iv.size == 12)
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

  fun clearUnreadable() {
    if (file.exists()) {
      check(file.delete())
      syncDirectory()
    }
    keyStore().deleteEntry(alias)
  }

  private fun syncDirectory() {
    val fd = Os.open(directory.path, OsConstants.O_RDONLY, 0)
    try { Os.fsync(fd) } finally { Os.close(fd) }
  }
}
