package expo.modules.voiceoffline

import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import java.io.File

// A punctuation-only hypothesis must not turn an empty recording into a draft.
// One spoken character or number is enough, including supplementary CJK letters.
private val spokenContent = Regex("[\\p{L}\\p{N}]")

internal fun mandarinSpeechText(text: String, event: String): String {
  if (event.isNotEmpty() && !event.equals("speech", ignoreCase = true) &&
      !event.equals("<|Speech|>", ignoreCase = true)) return ""
  return if (spokenContent.containsMatchIn(text)) text.trim() else ""
}

internal class MandarinModel(directory: File) : OfflineModel {
  private val recognizer = OfflineRecognizer(null, OfflineRecognizerConfig().apply {
    modelConfig.numThreads = 2
    modelConfig.tokens = File(directory, "tokens.txt").absolutePath
    modelConfig.senseVoice.apply {
      model = File(directory, "model.int8.onnx").absolutePath
      language = "zh"
      // SenseVoice predicts punctuation and number formatting together. Keep a
      // single decode and preserve its wording, even for mixed-language phrases.
      useInverseTextNormalization = true
    }
  })

  private val detector = try {
    Vad(null, VadModelConfig().apply {
      sileroVadModelConfig.apply {
        model = File(directory, "silero_vad.onnx").absolutePath
        threshold = 0.70f
        minSpeechDuration = 0.26f
        windowSize = 512
      }
    })
  } catch (error: Throwable) {
    recognizer.release()
    throw error
  }

  // An in-progress detection can be a transient. Require a completed
  // speech segment with enough sustained energy in that very segment.
  private fun hasVoicedSegment(): Boolean {
    while (!detector.empty()) {
      val segment = detector.front().samples
      try {
        if (hasForegroundVoice(segment)) return true
      } finally {
        segment.fill(0f)
        detector.pop()
      }
    }
    return false
  }

  // Use the detector only as a speech gate. Trimming to a detected region
  // can drop an initial negation or a weak final syllable.
  private fun hasSpeech(samples: FloatArray, checkActive: () -> Unit): Boolean {
    val window = FloatArray(512)
    detector.reset()
    try {
      for (start in samples.indices step window.size) {
        checkActive()
        window.fill(0f)
        samples.copyInto(window, 0, start, minOf(samples.size, start + window.size))
        detector.acceptWaveform(window)
        if (hasVoicedSegment()) return true
      }
      detector.flush()
      return hasVoicedSegment()
    } finally {
      window.fill(0f)
      detector.reset()
    }
  }

  override fun recognize(pcm: ByteArray, checkActive: () -> Unit): String {
    val samples = speechSamples(pcm) ?: return ""
    try {
      checkActive()
      if (!hasSpeech(samples, checkActive)) return ""
      val stream = recognizer.createStream()
      try {
        stream.acceptWaveform(samples, 16000)
        checkActive()
        recognizer.decode(stream)
        checkActive()
        val result = recognizer.getResult(stream)
        return mandarinSpeechText(result.text, result.event)
      } finally {
        stream.release()
      }
    } finally {
      samples.fill(0f)
    }
  }
  override fun close() {
    try { detector.release() } finally { recognizer.release() }
  }
}
