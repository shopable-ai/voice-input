package expo.modules.voicerecording

import android.net.Uri
import android.os.StatFs
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import expo.modules.kotlin.exception.CodedException
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest

internal class PcmException(reason: String) : CodedException(reason, reason, null)

internal enum class PcmCause(val code: Int, val label: String) {
  INTERRUPTED(1, "interrupted"),
  MICROPHONE_PERMISSION(2, "microphone-permission"),
  LOW_DISK(3, "low-disk"),
  STORAGE(4, "storage"),
  BACKGROUND(5, "background")
}

internal data class PcmCheckpoint(
  val bytes: Long,
  val hash: String,
  val cause: PcmCause?,
  val releaseMs: Long?
) {
  fun encode(): ByteArray = JSONObject()
    .put("bytes", bytes)
    .put("hash", hash)
    .put("cause", cause?.label ?: JSONObject.NULL)
    .put("releaseMs", releaseMs ?: JSONObject.NULL)
    .toString().toByteArray(Charsets.UTF_8)

  fun result(file: File): Map<String, Any> = buildMap {
    put("bytes", bytes)
    put("hash", hash)
    put("complete", cause == null)
    put("uri", Uri.fromFile(file).toString())
    cause?.let { put("cause", it.label) }
    releaseMs?.let { put("releaseMs", it) }
  }
}

internal class PcmStore(private val noBackupDir: File) {
  companion object {
    private const val SPACE_RESERVE = 64L * 1024 * 1024
    private const val CLIP_BUDGET = 60L * 16_000 * 2
    private val ID = Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,127}")
    private val HASH = Regex("[a-f0-9]{64}")

    fun checkId(id: String) {
      if (!ID.matches(id)) throw PcmException("invalid-recording-id")
    }
  }

  private val directory = File(noBackupDir, "voice-input-pcm")

  fun checkSpace(forStart: Boolean): Boolean {
    val required = SPACE_RESERVE + if (forStart) CLIP_BUDGET else 0
    return StatFs(noBackupDir.path).availableBytes >= required
  }

  private fun part(id: String) = File(directory, "$id.part")
  private fun sealed(id: String) = File(directory, "$id.pcm")
  private fun manifest(id: String) = File(directory, "$id.checkpoint")
  private fun draftManifest(id: String) = File(directory, "$id.checkpoint.tmp")

  fun create(id: String): PcmWriter {
    checkId(id)
    if (!directory.isDirectory) {
      if (!directory.mkdir() && !directory.isDirectory) throw IOException()
      syncDirectory(noBackupDir)
    }
    val file = part(id)
    if (sealed(id).exists() || manifest(id).exists() || !file.createNewFile()) {
      throw PcmException("recording-exists")
    }
    try {
      syncDirectory(directory)
      return PcmWriter(this, id, RandomAccessFile(file, "rw"))
    } catch (error: Exception) {
      file.delete()
      throw error
    }
  }

  fun publish(id: String, checkpoint: PcmCheckpoint) {
    val draft = draftManifest(id)
    FileOutputStream(draft).use { stream ->
      stream.write(checkpoint.encode())
      stream.fd.sync()
    }
    Os.rename(draft.path, manifest(id).path)
    syncDirectory(directory)
  }

  fun seal(id: String, checkpoint: PcmCheckpoint): Map<String, Any> {
    val result = sealed(id)
    Os.rename(part(id).path, result.path)
    syncDirectory(directory)
    return checkpoint.result(result)
  }

  fun load(id: String): PcmCheckpoint? {
    val file = manifest(id)
    if ((fileSize(file) ?: return null) !in 1..512) return null
    try {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      val bytes = json.getLong("bytes")
      val hash = json.getString("hash")
      if (bytes <= 0 || bytes % 2 != 0L || !HASH.matches(hash) || !json.has("cause")) return null
      val cause = if (json.isNull("cause")) null else {
        PcmCause.entries.firstOrNull { it.label == json.getString("cause") } ?: return null
      }
      val releaseMs = if (json.isNull("releaseMs")) null else json.getLong("releaseMs")
      return PcmCheckpoint(bytes, hash, cause, releaseMs)
    } catch (_: JSONException) {
      return null
    }
  }

  private fun fileSize(file: File): Long? = try {
    Os.stat(file.path).st_size
  } catch (error: ErrnoException) {
    if (error.errno != OsConstants.ENOENT) throw error
    null
  }

  fun inspect(id: String, failure: PcmCause? = null, releaseMs: Long? = null): Map<String, Any>? {
    checkId(id)
    val saved = load(id) ?: return null
    val fused = sealed(id)
    val sealedSize = fileSize(fused)
    val isSealed = sealedSize != null
    val file = if (isSealed) fused else part(id)
    val size = sealedSize ?: fileSize(file) ?: return null
    if (size < saved.bytes || (isSealed && size != saved.bytes)) return null
    val hash = hashPrefix(file, saved.bytes)
    if (hash != saved.hash) return null
    val checkpoint = if (failure != null) {
      saved.copy(cause = failure, releaseMs = releaseMs ?: saved.releaseMs)
    } else saved
    try {
      if (failure != null) publish(id, checkpoint)
      if (!isSealed) {
        RandomAccessFile(file, "rw").use { stream ->
          if (size != checkpoint.bytes) stream.setLength(checkpoint.bytes)
          stream.fd.sync()
        }
        return seal(id, checkpoint)
      }
    } catch (_: Exception) {
      // The verified checkpoint remains readable even when the filesystem cannot seal it.
      val path = if (fused.exists()) fused else file
      return checkpoint.copy(cause = failure ?: PcmCause.STORAGE).result(path)
    }
    return checkpoint.result(file)
  }

  fun open(id: String): RandomAccessFile? {
    checkId(id)
    val result = sealed(id)
    // The second lookup of the sealed name handles a rename between the first two opens.
    for (file in listOf(result, part(id), result)) {
      try { return RandomAccessFile(file, "r") } catch (_: FileNotFoundException) { }
    }
    return null
  }

  fun remove(id: String) {
    checkId(id)
    if (!directory.exists()) return
    for (file in listOf(part(id), sealed(id), manifest(id), draftManifest(id))) {
      if (file.exists() && !file.delete()) throw IOException()
    }
    syncDirectory(directory)
  }

  fun ids(): List<String> {
    if (!directory.exists()) return emptyList()
    val names = directory.list() ?: throw IOException()
    return names.mapNotNull { name ->
      val id = name.substringBefore('.')
      val suffix = name.substringAfter('.', "")
      id.takeIf { ID.matches(it) && suffix in setOf("part", "pcm", "checkpoint", "checkpoint.tmp") }
    }.distinct().sorted()
  }

  fun hashPart(id: String, bytes: Long) = hashPrefix(part(id), bytes)
}

internal class PcmWriter(private val store: PcmStore, private val id: String, private val file: RandomAccessFile) {
  private val digest = MessageDigest.getInstance("SHA-256")
  var bytes = 0L
    private set
  private var checkpointBytes = 0L

  fun append(buffer: ByteArray, count: Int) {
    file.write(buffer, 0, count)
    digest.update(buffer, 0, count)
    bytes += count
  }

  fun checkpoint() {
    if (bytes != checkpointBytes) persist(PcmCause.INTERRUPTED, null)
  }

  private fun persist(cause: PcmCause?, releaseMs: Long?): PcmCheckpoint {
    // A failed write may have appended a partial frame. Only successful writes enter the digest.
    if (file.length() != bytes) file.setLength(bytes)
    file.fd.sync()
    val hash = try {
      (digest.clone() as MessageDigest).digest().hex()
    } catch (_: CloneNotSupportedException) {
      store.hashPart(id, bytes)
    }
    val checkpoint = PcmCheckpoint(bytes, hash, cause, releaseMs)
    store.publish(id, checkpoint)
    checkpointBytes = bytes
    return checkpoint
  }

  fun finish(cause: PcmCause?, releaseMs: Long?): Map<String, Any>? {
    val checkpoint = file.use {
      if (bytes > 0) persist(cause, releaseMs) else null
    }
    if (checkpoint != null) return store.seal(id, checkpoint)
    store.remove(id)
    return null
  }

  fun close() = file.close()
}

private fun hashPrefix(file: File, length: Long): String {
  val digest = MessageDigest.getInstance("SHA-256")
  file.inputStream().use { stream ->
    val buffer = ByteArray(16 * 1024)
    var remaining = length
    while (remaining > 0) {
      val count = stream.read(buffer, 0, minOf(remaining, buffer.size.toLong()).toInt())
      if (count <= 0) throw IOException()
      digest.update(buffer, 0, count)
      remaining -= count
    }
  }
  return digest.digest().hex()
}

private fun ByteArray.hex() = joinToString("") { "%02x".format(it.toInt() and 0xff) }

private fun syncDirectory(directory: File) {
  val fd = Os.open(directory.path, OsConstants.O_RDONLY, 0)
  try { Os.fsync(fd) } finally { Os.close(fd) }
}
