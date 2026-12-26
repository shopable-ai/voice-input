package expo.modules.voiceoffline

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit.SECONDS
import java.util.concurrent.atomic.AtomicInteger

class OfflineModelFilesTest {
  @get:Rule val sandbox = TemporaryFolder()
  private val assets = File(System.getProperty("voice.assets") ?: "src/main/assets")
  private fun open(path: String): InputStream = File(assets, path).inputStream()

  @Test fun concurrentColdStartEmptyFileAndRepair() {
    val reads = AtomicInteger()
    val pool = Executors.newFixedThreadPool(2)
    val root = sandbox.root
    val stale = File(root, "voice-offline/${OfflineModelFiles.NAME}.partial")
    stale.mkdirs()
    File(stale, "interrupted").writeText("partial")
    try {
      val task = Callable {
        OfflineModelFiles.install(root, { reads.incrementAndGet(); open(it) }) {}
      }
      val a = pool.submit(task)
      val b = pool.submit(task)
      val target = a.get(30, SECONDS)
      assertEquals(target, b.get(30, SECONDS))
      assertEquals(14, reads.get())
      assertFalse(stale.exists())
      val empty = File(target, "ivector/online_cmvn.conf")
      assertTrue(empty.isFile)
      assertEquals(0L, empty.length())
      val config = File(target, "conf/mfcc.conf")
      val original = config.readBytes()
      config.writeBytes(ByteArray(original.size))
      task.call()
      assertArrayEquals(original, config.readBytes())
      assertEquals(28, reads.get())
    } finally { pool.shutdownNow() }
  }

  @Test fun incompleteAssetsAndCancellationNeverPublish() {
    val root = sandbox.root
    for (mode in 0..2) {
      var checks = 0
      val failure = assertThrows(OfflineFailure::class.java) {
        OfflineModelFiles.install(root, {
          when (mode) {
            0 -> throw FileNotFoundException()
            1 -> byteArrayOf(1).inputStream()
            else -> open(it)
          }
        }) {
          if (mode == 2 && ++checks == 12) throw OfflineFailure("cancelled")
        }
      }
      assertEquals(if (mode == 2) "cancelled" else "offline-model-assets", failure.code)
      assertEquals(listOf("install.lock"), File(root, "voice-offline").list()?.toList())
    }
    assertTrue(OfflineModelFiles.install(root, ::open) {}.isDirectory)
  }
}
