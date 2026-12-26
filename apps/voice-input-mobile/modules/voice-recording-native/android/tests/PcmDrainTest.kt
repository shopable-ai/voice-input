package expo.modules.voicerecording

// Standalone JVM test. Compile together with PcmDrain.kt and run PcmDrainTestKt.
fun main() {
  fun requests(capacity: Int, available: Int = Int.MAX_VALUE): List<Int> {
    var left = available
    val sizes = mutableListOf<Int>()
    drainPcmBuffer(capacity, 640) { requested ->
      sizes.add(requested)
      left -= requested
      left >= 0
    }
    return sizes
  }

  // Even a continuously replenished input must not round the last 320 up to 640.
  check(requests(8_000) == List(12) { 640 } + 320)
  check(requests(1_280) == listOf(640, 640))
  check(requests(127) == listOf(127))
  check(requests(8_000, available = 641) == listOf(640, 640))
  check(requests(8_000, available = 0) == listOf(640))
}
