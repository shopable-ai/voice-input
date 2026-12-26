package expo.modules.voiceoffline

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.Pointer
import org.vosk.LibVosk
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File

// The official Java acceptWaveForm returns boolean, collapsing C's -1 (failure)
// into true (endpoint). Preserve the native integer so errors never yield a draft.
internal interface VoskWaveform : Library {
  fun vosk_recognizer_accept_waveform(recognizer: Pointer, data: ByteArray, len: Int): Int
}

internal class VoskModel(directory: File) : OfflineModel {
  private val waveform: VoskWaveform
  private val model: Model

  init {
    LibVosk.vosk_set_log_level(-2)
    waveform = Native.load("vosk", VoskWaveform::class.java)
    model = Model(directory.absolutePath)
  }

  override fun decoder(): OfflineDecoder = object : OfflineDecoder {
    private val recognizer = Recognizer(model, 16_000f)
    override fun accept(bytes: ByteArray, count: Int): Int =
      waveform.vosk_recognizer_accept_waveform(recognizer.pointer, bytes, count)
    override fun result(): String = recognizer.result
    override fun finalResult(): String = recognizer.finalResult
    override fun close() = recognizer.close()
  }

  override fun close() = model.close()
}
