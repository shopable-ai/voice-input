package expo.modules.voiceoffline

private const val NEAR_RMS = 256.0

// 20 ms windows of signed PCM16LE. Ignore DC, isolated clicks and a steady low
// noise floor. Decode the complete utterance so quiet initial and final words survive.
internal fun speechSamples(pcm: ByteArray): FloatArray? {
  val samples = FloatArray(pcm.size / 2)
  val frame = 320
  val energy = DoubleArray(samples.size / frame)
  var sum = 0.0
  var squares = 0.0
  for (i in samples.indices) {
    val value = (pcm[2*i].toInt() and 255) or (pcm[2*i + 1].toInt() shl 8)
    samples[i] = value / 32768f
    sum += value
    squares += value * value
    if ((i+1) % frame == 0) {
      energy[i/frame] = squares/frame - (sum/frame)*(sum/frame)
      sum = 0.0
      squares = 0.0
    }
  }
  if (hasSpeechEnergy(energy)) return samples
  samples.fill(0f)
  return null
}

internal fun hasSpeechEnergy(energy: DoubleArray): Boolean {
  val sorted = if (energy.size >= 30) energy.sortedArray() else null
  val floor = sorted?.get(energy.size / 10) ?: 0.0
  val threshold = maxOf(64.0 * 64.0, floor * 4)
  var active = 0
  for (i in energy.indices) {
    if (energy[i] >= threshold) active++
    if (i >= 14 && energy[i-14] >= threshold) active--
    if (active >= 8) return true
  }
  // With little silence in a short recording, even the 10th percentile can
  // be speech. Requiring 4x that energy can put the gate above every frame.
  // For up to 3 s, allow a sustained near-level signal with >= 2 dB variation
  // across the central 80%. A single peak or a steady hum cannot qualify.
  // Silero and the completed-segment foreground check are still mandatory.
  return sorted != null && energy.size <= 150 && floor >= NEAR_RMS * NEAR_RMS &&
    sorted[energy.size * 9 / 10] >= floor * 1.6
}

// Require more evidence for a quiet utterance than for a close speaker.
// Only count 20 ms frames within the same completed VAD segment.
internal fun hasForegroundVoice(segment: FloatArray): Boolean {
  val frame = 320
  val near = NEAR_RMS / 32768.0
  val quiet = 160.0 / 32768.0
  var voiced = 0
  var sustained = 0
  for (start in 0..segment.size - frame step frame) {
    var sum = 0.0
    var squares = 0.0
    for (i in start until start + frame) {
      val value = segment[i].toDouble()
      sum += value
      squares += value * value
    }
    val variance = squares / frame - (sum / frame) * (sum / frame)
    if (variance >= near * near) voiced++
    if (variance >= quiet * quiet) sustained++
    if (voiced >= 8 || sustained >= 20) return true
  }
  return false
}
