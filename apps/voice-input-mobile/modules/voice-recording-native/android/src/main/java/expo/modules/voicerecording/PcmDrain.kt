package expo.modules.voicerecording

// AudioRecord can keep filling during stop. Request at most one buffer in total
// and stop on the first short non-blocking read, even if more samples arrive.
internal inline fun drainPcmBuffer(bufferFrames: Int, chunkFrames: Int, readFull: (Int) -> Boolean) {
  require(chunkFrames > 0)
  var remaining = bufferFrames
  while (remaining > 0) {
    val requested = minOf(remaining, chunkFrames)
    if (!readFull(requested)) return
    remaining -= requested
  }
}
