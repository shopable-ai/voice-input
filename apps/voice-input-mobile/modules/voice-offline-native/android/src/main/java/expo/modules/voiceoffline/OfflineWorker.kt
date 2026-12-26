package expo.modules.voiceoffline

import java.util.concurrent.Executors

internal class OfflineFailure(val code: String) : Exception(code)
internal typealias Completion = (text: String?, error: String?) -> Unit

internal interface OfflineModel : AutoCloseable {
  fun recognize(pcm: ByteArray, checkActive: () -> Unit): String
}

// Only the worker touches native objects. Neither a lifecycle callback nor a JS
// cancellation may close the model while a native function is on the stack.
internal class OfflineWorker(private val load: (checkActive: () -> Unit) -> OfflineModel) {
  private val executor = Executors.newSingleThreadExecutor { Thread(it, "VoiceOfflineNative") }
  private var model: OfflineModel? = null
  private var busy = false
  private var destroyed = false
  @Volatile private var generation = 0L

  // Expo's ByteArray converter gives us a private copy. Keep at most one utterance.
  @Synchronized
  fun submit(pcm: ByteArray?, done: Completion) {
    val error = when {
      destroyed -> "offline-unavailable"
      pcm == null -> null // prepare
      pcm.size > 65 * 16_000 * 2 -> "offline-too-long"
      pcm.size % 2 != 0 -> "offline-invalid-pcm"
      busy -> "offline-busy"
      else -> null
    }
    if (error != null) {
      pcm?.fill(0)
      return done(null, error)
    }
    if (pcm != null) busy = true
    val ticket = generation
    val checkActive = { if (ticket != generation) throw OfflineFailure("cancelled") }
    executor.execute {
      var text: String? = null
      var failure: String? = null
      try {
        checkActive()
        if (pcm != null && pcm.all { it == 0.toByte() }) {
          text = ""
        } else {
          val current = model ?: load(checkActive).also { model = it }
          checkActive()
          if (pcm != null) text = current.recognize(pcm, checkActive)
        }
      } catch (e: OfflineFailure) {
        failure = e.code
      } catch (_: LinkageError) {
        failure = "offline-native"
      } catch (_: Exception) {
        // Parser and JNA exception messages can contain user data.
        failure = if (model == null) "offline-model-load" else "offline-decode"
      } finally {
        pcm?.fill(0)
      }
      synchronized(this) {
        if (pcm != null) busy = false
        if (ticket != generation) done(null, "cancelled") else done(text, failure)
      }
    }
  }

  @Synchronized
  fun stop(release: Boolean, destroy: Boolean = false, done: Completion = { _, _ -> }) {
    if (destroyed) return done(null, "offline-unavailable")
    generation++
    destroyed = destroy
    // This barrier also waits for queued work in the cancelled generation.
    executor.execute {
      var failure: String? = null
      if (release || destroy) {
        val old = model
        model = null
        try {
          old?.close()
        } catch (_: LinkageError) {
          failure = "offline-native"
        } catch (_: Exception) {
          failure = "offline-release"
        }
      }
      done(null, failure)
    }
    if (destroy) executor.shutdown()
  }
}
