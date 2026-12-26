package expo.modules.voiceoffline

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

internal object OfflineModelFiles {
  const val NAME = "sensevoice-2024-07-17"
  private val hashes = mapOf(
    "model.int8.onnx" to "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
    "silero_vad.onnx" to "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    "tokens.txt" to "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
  )

  // File locks serialize processes. The monitor also covers overlapping Expo runtimes
  // in one JVM, where two simultaneous channel.lock() calls would throw.
  @Synchronized
  fun install(noBackup: File, open: (String) -> InputStream, checkActive: () -> Unit): File {
    checkActive()
    val root = File(noBackup, "voice-offline")
    if (!root.isDirectory && !root.mkdirs() && !root.isDirectory) throw IOException()
    return RandomAccessFile(File(root, "install.lock"), "rw").use { lock ->
      lock.channel.lock().use {
        checkActive()
        val target = File(root, NAME)
        val stage = File(root, "$NAME.partial")
        if (stage.exists() && !stage.deleteRecursively()) throw IOException()
        if (valid(target, checkActive)) return target
        if (target.exists() && !target.deleteRecursively()) throw IOException()
        if (!stage.mkdir()) throw IOException()
        try {
          for ((path, expected) in hashes) {
            checkActive()
            val file = File(stage, path)
            val parent = checkNotNull(file.parentFile)
            if (!parent.isDirectory && !parent.mkdirs()) throw IOException()
            val source = try { open("$NAME/$path") } catch (_: IOException) {
              throw OfflineFailure("offline-model-assets")
            }
            source.use { input ->
              file.outputStream().use { output ->
                if (digest(input, output, checkActive) != expected) throw OfflineFailure("offline-model-assets")
                output.fd.sync()
              }
            }
          }
          checkActive()
          if (!stage.renameTo(target)) throw IOException()
          target
        } finally {
          if (stage.exists()) stage.deleteRecursively()
        }
      }
    }
  }

  // Check the actual bytes on cold load. A marker alone misses same-length damage.
  private fun valid(directory: File, checkActive: () -> Unit): Boolean {
    if (!directory.isDirectory) return false
    return try {
      val files = directory.walkTopDown().filter { it.isFile }.map { it.relativeTo(directory).path }.toSet()
      files == hashes.keys && hashes.all { (path, expected) ->
        File(directory, path).inputStream().use { digest(it, null, checkActive) == expected }
      }
    } catch (_: IOException) {
      false
    }
  }

  private fun digest(input: InputStream, output: OutputStream?, checkActive: () -> Unit): String {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    while (true) {
      checkActive()
      val n = input.read(buffer)
      if (n < 0) break
      hash.update(buffer, 0, n)
      output?.write(buffer, 0, n)
    }
    return hash.digest().joinToString("") { "%02x".format(it) }
  }
}
