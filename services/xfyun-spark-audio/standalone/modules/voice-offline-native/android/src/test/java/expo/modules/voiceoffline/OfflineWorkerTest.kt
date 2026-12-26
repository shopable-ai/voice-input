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

  private class FakeDecoder : OfflineDecoder {
    val counts = mutableListOf<Int>()
    var consumed = 0
    var closed = false
    var endpoint = 0
    var tailCalls = 0
    var partial: () -> String = { """{"text":"第 一"}""" }
    var tail = """{"text":"尾 部"}"""
    var beforeTailReturn: () -> Unit = {}
    var onFrame: (Int) -> Int = { 0 }
    override fun accept(bytes: ByteArray, count: Int): Int {
      counts.add(count)
      repeat(count) { check(bytes[it] == (consumed++).toByte()) }
      return onFrame(counts.size)
    }
    override fun result(): String { endpoint++; return partial() }
    override fun finalResult(): String { tailCalls++; beforeTailReturn(); return tail }
    override fun close() { check(!closed); closed = true }
  }

  private class FakeModel(val current: FakeDecoder = FakeDecoder()) : OfflineModel {
    var closed = false
    override fun decoder() = current
    override fun close() { check(!closed); closed = true }
  }

  private fun pcm(bytes: Int) = ByteArray(bytes) { it.toByte() }

  @Test fun orderedEndpointsAndShortTail() {
    val decoder = FakeDecoder()
    decoder.onFrame = { if (it in 1..3) 1 else 0 }
    decoder.partial = { if (decoder.endpoint == 2) """{"text":"  "}""" else """{"text":" 第 一 "}""" }
    assertEquals("第 一 第 一 尾 部", decoder.transcribe(pcm(9_602)) {})
    assertEquals(listOf(3_200, 3_200, 3_200, 2), decoder.counts)
    assertEquals(3, decoder.endpoint)
    assertEquals(1, decoder.tailCalls)
  }

  @Test fun silenceAndEmptyEndpoints() {
    val worker = OfflineWorker { error("unexpected load") }
    try {
      worker.call(ByteArray(0)).await("")
      worker.call(ByteArray(32_000)).await("")
      val decoder = FakeDecoder()
      decoder.onFrame = { 1 }
      decoder.partial = { """{"text":""}""" }
      decoder.tail = """{"text":"  "}"""
      assertEquals("", decoder.transcribe(pcm(6_400)) {})
      assertEquals(1, decoder.tailCalls)
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun exactLengthLimitAndOddByteRejection() {
    val model = FakeModel()
    val worker = OfflineWorker { model }
    try {
      worker.call(pcm(3)).await(code = "offline-invalid-pcm")
      worker.call(pcm(2_080_002)).await(code = "offline-too-long")
      val buffer = pcm(2_080_000)
      worker.call(buffer).await("尾 部")
      assertEquals(2_080_000, model.current.consumed)
      assertTrue(model.current.closed)
      assertTrue(buffer.all { it == 0.toByte() })
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun errorsDiscardEarlierTextAndCloseRecognizer() {
    for (mode in 0..2) {
      val model = FakeModel()
      model.current.onFrame = { if (it == 1) 1 else if (mode == 0) -1 else 0 }
      model.current.tail = if (mode == 1) "invalid-json" else """{"partial":"unfinished"}"""
      val worker = OfflineWorker { model }
      try {
        worker.call(pcm(6_400)).await(code = "offline-decode")
        assertTrue(model.current.closed)
        assertEquals(1, model.current.endpoint)
      } finally { worker.stop(true, destroy = true) }
    }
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
    model.current.beforeTailReturn = { worker.stop(true, destroy = true, done = closed.done) }
    try {
      worker.call(pcm(10)).await(code = "cancelled")
      closed.await()
      assertTrue(model.current.closed)
      assertTrue(model.closed)
      worker.call().await(code = "offline-unavailable")
    } finally { worker.stop(true, destroy = true) }
  }

  @Test fun cancellationAndReleaseWaitForInFlightCall() {
    for (release in listOf(false, true)) {
      val model = FakeModel()
      val entered = CountDownLatch(1)
      val resume = CountDownLatch(1)
      model.current.onFrame = { entered.countDown(); check(resume.await(5, SECONDS)); 1 }
      val worker = OfflineWorker { model }
      try {
        val running = worker.call(pcm(6_400))
        assertTrue(entered.await(5, SECONDS))
        worker.call(pcm(12)).await(code = "offline-busy")
        val queued = worker.call()
        val barrier = worker.end(release)
        assertFalse(model.closed)
        assertFalse(model.current.closed)
        resume.countDown()
        running.await(code = "cancelled")
        queued.await(code = "cancelled")
        barrier.await()
        assertEquals(1, model.current.counts.size)
        assertEquals(0, model.current.tailCalls)
        assertTrue(model.current.closed)
        assertEquals(release, model.closed)
      } finally { resume.countDown(); worker.stop(true, destroy = true) }
    }
  }
}
