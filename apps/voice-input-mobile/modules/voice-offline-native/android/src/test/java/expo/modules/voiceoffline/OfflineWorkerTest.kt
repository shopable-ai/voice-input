package expo.modules.voiceoffline

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit.SECONDS

class OfflineWorkerTest {
  private class Reply {
    private val result = CompletableFuture<Pair<String?, String?>>()
    val done: Completion = { text, code -> check(result.complete(text to code)) }
    fun await(text: String? = null, code: String? = null) = assertEquals(text to code, result.get(5, SECONDS))
  }

  private fun OfflineWorker.call(input: ByteArray? = null) = Reply().also { submit(input, it.done) }
  private fun OfflineWorker.end(release: Boolean = true) = Reply().also { stop(release, done = it.done) }

  private class FakeModel : OfflineModel {
    var closed = false
    var beforeReturn: () -> Unit = {}
    var consumed = 0
    override fun recognize(pcm: ByteArray, checkActive: () -> Unit): String {
      check(!closed)
      consumed += pcm.size
      beforeReturn()
      checkActive()
      return "尾 部"
    }
    override fun close() { check(!closed); closed = true }
  }

  private fun pcm(bytes: Int) = ByteArray(bytes) { it.toByte() }

  @Test fun silenceClicksAndDCNeverPass() {
    val worker = OfflineWorker { error("unexpected load") }
    try {
      worker.call(ByteArray(0)).await("")
      worker.call(ByteArray(32_000)).await("")
      val samples = ByteArray(32000) { 12 }
      assertNull(speechSamples(samples))
      samples[501] = 127
      assertNull(speechSamples(samples))
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun backgroundAndTransientAreNotForegroundSpeech() {
    val distant = FloatArray(16000) { if (it % 2 == 0) 0.004f else -0.004f }
    assertFalse(hasForegroundVoice(distant))
    distant[1000] = 1f
    assertFalse(hasForegroundVoice(distant))
    assertFalse(hasForegroundVoice(FloatArray(16000) { 0.1f }))
    for (i in 6400 until 9600) distant[i] *= 10
    assertTrue(hasForegroundVoice(distant))
  }

  @Test fun quietVoiceRequiresSustainedEnergyInsideTheSameSegment() {
    val quiet = FloatArray(320 * 20) { if (it % 2 == 0) 0.006f else -0.006f }
    assertFalse(hasForegroundVoice(quiet.copyOf(320 * 19)))
    assertTrue(hasForegroundVoice(quiet))
    assertFalse(hasForegroundVoice(quiet.copyOfRange(0, 300)))
  }

  @Test fun loudStationaryNoiseIsNotSpeech() {
    assertNull(speechSamples(pcm(32000)))
  }

  @Test fun speechKeepsExactSignedSamplesAndShortTail() {
    val pcm = pcm(15_002)
    pcm[0] = 0
    pcm[1] = -128
    pcm[15_000] = -1
    pcm[15_001] = 127
    val audio = checkNotNull(speechSamples(pcm))
    assertEquals(7501, audio.size)
    assertEquals(-1f, audio.first(), 0f)
    assertEquals(32767f / 32768f, audio.last(), 0f)
  }

  @Test fun exactLengthLimitAndOddByteRejection() {
    val model = FakeModel()
    val worker = OfflineWorker { model }
    try {
      worker.call(pcm(3)).await(code = "offline-invalid-pcm")
      worker.call(pcm(2_080_002)).await(code = "offline-too-long")
      val buffer = pcm(2_080_000)
      worker.call(buffer).await("尾 部")
      assertEquals(2_080_000, model.consumed)

      assertTrue(buffer.all { it == 0.toByte() })
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun errorsDiscardAudioAndAllowRetry() {
    val model = FakeModel()
    val worker = OfflineWorker { model }
    try {
      val data = pcm(6400)
      model.beforeReturn = { error("decode failed") }
      worker.call(data).await(code = "offline-decode")
      assertTrue(data.all { it == 0.toByte() })
      model.beforeReturn = {}
      worker.call(pcm(6400)).await("尾 部")
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun retryFailedLoadReuseAndRelease() {
    var loads = 0
    val first = FakeModel()
    val worker = OfflineWorker {
      when (++loads) {
        1 -> throw OfflineFailure("offline-model-assets")
        2 -> first
        else -> FakeModel()
      }
    }
    try {
      worker.call().await(code = "offline-model-assets")
      val prepare = worker.call()
      val recognize = worker.call(pcm(12))
      prepare.await()
      recognize.await("尾 部")
      worker.call().await()
      assertEquals(2, loads)
      worker.end().await()
      assertTrue(first.closed)
      worker.end().await()
      worker.call().await()
      assertEquals(3, loads)
    } finally { worker.stop(true, destroy = true) }
    worker.call().await(code = "offline-unavailable")
  }

  @Test fun destroyDuringFinalResultDropsLateTextAndReleasesModel() {
    val model = FakeModel()
    val worker = OfflineWorker { model }
    val closed = Reply()
    model.beforeReturn = { worker.stop(true, destroy = true, done = closed.done) }
    try {
      worker.call(pcm(10)).await(code = "cancelled")
      closed.await()

      assertTrue(model.closed)
      worker.call().await(code = "offline-unavailable")
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun cancellationAndReleaseWaitForInFlightCall() {
    for (release in listOf(false, true)) {
      val model = FakeModel()
      val entered = CountDownLatch(1)
      val resume = CountDownLatch(1)
      model.beforeReturn = { entered.countDown(); check(resume.await(5, SECONDS)) }
      val worker = OfflineWorker { model }
      try {
        val running = worker.call(pcm(6_400))
        assertTrue(entered.await(5, SECONDS))
        worker.call(pcm(12)).await(code = "offline-busy")
        val queued = worker.call()
        val barrier = worker.end(release)
        assertFalse(model.closed)
        resume.countDown()
        running.await(code = "cancelled")
        queued.await(code = "cancelled")
        barrier.await()
        assertEquals(6400, model.consumed)

        assertEquals(release, model.closed)
      } finally { resume.countDown(); worker.stop(true, destroy = true) }
    }
  }
}
