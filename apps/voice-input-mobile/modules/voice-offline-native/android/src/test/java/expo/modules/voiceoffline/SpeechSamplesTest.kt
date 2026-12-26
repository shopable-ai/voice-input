package expo.modules.voiceoffline

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test

class SpeechSamplesTest {
  // Reuse the same WAV corpus as the JS adapter tests. No playback or synthesis.
  private fun pcm(name: String): ByteArray {
    val samples = File("../../../evidence/web-voice-quality-latency-2026-12-04/samples")
    val input = ByteBuffer.wrap(File(samples, "$name.wav").readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    fun tag() = String(ByteArray(4).also { input.get(it) }, Charsets.US_ASCII)
    check(tag() == "RIFF" && input.int == input.remaining() && tag() == "WAVE")
    var pcm16 = false
    while (input.remaining() >= 8) {
      val type = tag()
      val length = input.int
      check(length in 0..input.remaining())
      val end = input.position() + length
      if (type == "fmt ") {
        check(length >= 16 && input.short.toInt() == 1 && input.short.toInt() == 1 && input.int == 16000)
        check(input.int == 32000 && input.short.toInt() == 2 && input.short.toInt() == 16)
        pcm16 = true
      } else if (type == "data") {
        check(pcm16 && length > 0 && length % 2 == 0)
        return ByteArray(length).also { input.get(it) }
      }
      input.position(end + length % 2)
    }
    error("Missing audio data in $name.wav")
  }

  @Test fun denseSpeechFallbackRequiresBothProximityAndSustainedVariation() {
    // Frame energy statistics only. A brief spike cannot raise the 90th percentile.
    val strong = 256.0 * 256.0
    val energy = DoubleArray(40) { strong }
    assertFalse(hasSpeechEnergy(energy))
    energy[0] = 100 * strong
    assertFalse(hasSpeechEnergy(energy))
    for (i in 1..10) energy[i] = 1.5 * strong
    assertFalse(hasSpeechEnergy(energy))
    for (i in 1..10) energy[i] = 2 * strong
    assertTrue(hasSpeechEnergy(energy))
    assertFalse(hasSpeechEnergy(DoubleArray(40) { energy[it] / 4 }))
    assertFalse(hasSpeechEnergy(DoubleArray(151) { energy[it % energy.size] }))
  }

  @Test fun speechWithoutLeadingOrTrailingSilenceReachesVad() {
    val frameBytes = 320 * 2
    for (name in listOf("S2", "S3", "S5")) {
      val bytes = pcm(name)
      for (durationMs in listOf(600, 800, 1000, 1400)) {
        val windowBytes = durationMs / 20 * frameBytes
        val rejected = mutableListOf<Int>()
        for (start in 0..bytes.size - windowBytes step frameBytes) {
          val window = bytes.copyOfRange(start, start + windowBytes)
          if (speechSamples(window) == null) rejected.add(start / frameBytes * 20)
        }
        assertTrue("$name $durationMs ms rejected at ms $rejected", rejected.isEmpty())
      }
    }
  }

  @Test fun fullPhrasesKeepEverySampleIncludingTheFinalPartialFrame() {
    for (name in listOf("S2", "S3", "S5")) {
      val bytes = pcm(name)
      val samples = checkNotNull(speechSamples(bytes))
      assertEquals(bytes.size / 2, samples.size)
      val original = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
      for (sample in samples) assertEquals(original.short / 32768f, sample, 0f)
    }
  }
}
