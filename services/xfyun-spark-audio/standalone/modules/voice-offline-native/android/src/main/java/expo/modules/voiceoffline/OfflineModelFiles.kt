package expo.modules.voiceoffline

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

internal object OfflineModelFiles {
  const val NAME = "vosk-model-small-cn-0.22"

  // SHA-256 of every file in Alpha Cephei's original zip. online_cmvn.conf is empty.
  private val hashes = mapOf(
    "README" to "7362be411c609f2a1c9d2dfe22c2d72555c15eb90bfe47c41772f49ef94840ce",
    "am/final.mdl" to "91eda2c04c4f599361cb92b0e5298ccdf6b3c7a1fa52bfcefcd2c4e07aa1c131",
    "conf/mfcc.conf" to "6c326fea5741c2d78be12f76eb1b36ea2ace040da9e355e4cfe6bb80e5f7d5ab",
    "conf/model.conf" to "468a8125c07530f96adcc219a0a5f993e8e0721ccf18acbd3169b77fc685fb9b",
    "graph/Gr.fst" to "46d41a9b1723abccdcb354d731a5b58d87c060100d88ada1a3e31220f52b0434",
    "graph/HCLr.fst" to "798af0d9ba6f2d727747f58e1e7b2305f8618bc8ea7f6c51beecd8a2c965b965",
    "graph/disambig_tid.int" to "c9200318c2a265549ebfbea7e0176fa62e131e953abd140c9b0b39fe61e24015",
    "graph/phones/word_boundary.int" to "11ca784b99f03188b451fb54714c2de3dd694e662a5f88e82df435c2789b9aec",
    "ivector/final.dubm" to "e33276cbd548c0a03ae5812c98115940614997dff23a6d59968af6eaf7630ff8",
    "ivector/final.ie" to "c39d46fbff04efb7baa9660ae7a728b0e2f35a4a1250b56ed3a599e26956df86",
    "ivector/final.mat" to "42706d88818070ea0d0182b4d11367ba52a13b9a2be45630f60858a422109ada",
    "ivector/global_cmvn.stats" to "b267dc89c1556fdd5bc358f0a480929da1743eeccfa06a67daf8db629ca336bb",
    "ivector/online_cmvn.conf" to "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "ivector/splice.conf" to "9f0c5f7c82d18eaf25d8bce470efa9f7741f88411fe428774bc0a9bb69a24756",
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
