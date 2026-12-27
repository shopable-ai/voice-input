package expo.modules.voicerecording

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.jni.ArrayBuffer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedObject
import kotlinx.coroutines.launch
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.LockSupport

class VoiceRecordingNativeModule : Module() {
  companion object {
    private val commands = Executors.newSingleThreadExecutor()
    @Volatile private var capture: PcmCapture? = null
    @Volatile private var releaseFailed = false
  }

  private val owner = Any()
  @Volatile private var foreground = true
  @Volatile private var destroyed = false

  override fun definition() = ModuleDefinition {
    Name("VoiceRecordingNative")
    Events("pcmAvailable", "pcmInterrupted")

    AsyncFunction("start") { id: String, promise: Promise -> submit(promise) { start(id) } }
    AsyncFunction("stop") { id: String, promise: Promise -> submit(promise) { stop(id) } }
    AsyncFunction("inspect") { id: String, promise: Promise -> submit(promise) { inspect(id) } }
    AsyncFunction("remove") { id: String, promise: Promise -> submit(promise) { remove(id) } }
    AsyncFunction("ids") { promise: Promise -> submit(promise) { store().ids() } }
    AsyncFunction("checkSpace") { promise: Promise -> submit(promise) { store().checkSpace(forStart = true) } }

    Function("feedbackAudioBlock") { feedbackAudioBlock(duringCapture = false) }
    Function("captureFeedbackAudioBlock") { feedbackAudioBlock(duringCapture = true) }

    Function("openReader") { id: String, bytes: Double? -> openReader(id, bytes) }
    Class<PcmReader>("PcmReader") {
      Constructor { -> throw PcmException("use-open-reader") }
      Function("frame") { reader: PcmReader, frameBytes: Int, flush: Boolean -> reader.frame(frameBytes, flush) }
      Function("close") { reader: PcmReader -> reader.close() }
    }

    OnActivityEntersForeground { foreground = true }
    OnActivityEntersBackground {
      foreground = false
      requestBackgroundStop()
    }
    OnDestroy {
      destroyed = true
      requestBackgroundStop()
    }
  }

  private fun requestBackgroundStop() {
    // A lifecycle callback can arrive while start is queued or while AudioRecord is starting.
    capture?.takeIf { it.owner === owner }?.requestStop(PcmCause.BACKGROUND)
  }

  private fun feedbackAudioBlock(duringCapture: Boolean): String? {
    val audio = context().getSystemService(AudioManager::class.java) ?: return "unavailable"
    return feedbackPlaybackBlock(audio.ringerMode, releaseFailed, {
      audio.isStreamMute(AudioManager.STREAM_MUSIC) || audio.getStreamVolume(AudioManager.STREAM_MUSIC) == 0
    }) {
      when {
        duringCapture && !hasPrivateMediaRoute(audio) -> "captureRoute"
        !duringCapture && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
          audio.getAudioDevicesForAttributes(mediaAttributes).isEmpty() -> "noOutput"
        else -> null
      }
    }
  }

  private val mediaAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()

  private fun hasPrivateMediaRoute(audio: AudioManager): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !foreground || destroyed) return false
    if (capture?.takeIf { it.owner === owner }?.isRunning != true) return false
    // Query the media policy used by the player, not the list of attached devices.
    val device = audio.getAudioDevicesForAttributes(mediaAttributes).singleOrNull() ?: return false
    return device.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
      device.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
      device.type == AudioDeviceInfo.TYPE_USB_HEADSET
  }

  private fun context(): Context = appContext.reactContext?.applicationContext ?: throw PcmException("native-unavailable")

  private fun store() = PcmStore(context().noBackupFilesDir)

  private fun submit(promise: Promise, action: () -> Any?) {
    commands.execute {
      try { promise.resolve(action()) }
      catch (error: PcmException) { promise.reject(error.code, error.message, null) }
      catch (_: Exception) { promise.reject("storage", "storage", null) }
    }
  }

  @SuppressLint("MissingPermission")
  private fun start(id: String) {
    PcmStore.checkId(id)
    if (destroyed || !foreground) throw PcmException(PcmCause.BACKGROUND.label)
    if (releaseFailed || capture?.isRunning == true) throw PcmException("native-capture-busy")
    val context = context()
    if (!context.hasMicrophonePermission()) throw PcmException(PcmCause.MICROPHONE_PERMISSION.label)
    val store = PcmStore(context.noBackupFilesDir)
    if (!store.checkSpace(forStart = true)) throw PcmException(PcmCause.LOW_DISK.label)
    val writer = store.create(id)
    var recorder: AudioRecord? = null
    try {
      recorder = createRecorder()
      recorder.startRecording()
      if (recorder.recordingState != AudioRecord.RECORDSTATE_RECORDING) throw PcmException("native-recording-not-started")
      val session = PcmCapture(id, owner, context, store, writer, recorder, ::emitCaptureEvent) { releaseFailed = true }
      capture = session
      if (destroyed || !foreground) session.requestStop(PcmCause.BACKGROUND)
      session.start()
    } catch (error: Exception) {
      try { recorder?.release() } catch (_: Exception) { releaseFailed = true }
      runCatching { writer.close() }
      runCatching { store.remove(id) }
      when (error) {
        is PcmException -> throw error
        is SecurityException -> throw PcmException(PcmCause.MICROPHONE_PERMISSION.label)
        else -> throw PcmException("native-recording-not-started")
      }
    }
  }

  private fun stop(id: String): Map<String, Any>? {
    PcmStore.checkId(id)
    val session = capture?.takeIf { it.id == id } ?: return store().inspect(id)
    if (session.owner !== owner && session.isRunning) throw PcmException("native-capture-busy")
    session.requestStop(null)
    session.join()
    capture = null
    return session.result
  }

  private fun inspect(id: String): Map<String, Any>? {
    PcmStore.checkId(id)
    if (capture?.let { it.id == id && it.isRunning } == true) return null
    return store().inspect(id)
  }

  private fun remove(id: String) {
    PcmStore.checkId(id)
    val session = capture?.takeIf { it.id == id }
    if (session?.isRunning == true) throw PcmException("native-capture-busy")
    store().remove(id)
    if (session != null) capture = null
  }

  private fun openReader(id: String, bytes: Double?): PcmReader {
    val store = store()
    PcmStore.checkId(id)
    val session = capture?.takeIf { it.id == id }
    if (bytes != null && (bytes <= 0 || bytes % 2 != 0.0 || bytes > Long.MAX_VALUE.toDouble())) {
      throw PcmException("invalid-pcm-size")
    }
    val saved = if (bytes != null || session == null) store.load(id) else null
    val limit = bytes?.toLong() ?: saved?.bytes
    if (bytes != null && limit != saved?.bytes) throw PcmException("pcm-unavailable")
    if (session == null && limit == null) throw PcmException("pcm-unavailable")
    val file = store.open(id) ?: throw PcmException("pcm-unavailable")
    return PcmReader(file, if (limit == null) session else null, limit)
  }

  private fun emitCaptureEvent(id: String, bytes: Long, cause: PcmCause?) {
    if (destroyed) return
    appContext.mainQueue.launch {
      if (destroyed) return@launch
      if (cause == null) sendEvent("pcmAvailable", mapOf("id" to id, "bytes" to bytes))
      else sendEvent("pcmInterrupted", mapOf("id" to id, "bytes" to bytes, "reason" to cause.code))
    }
  }
}

internal class PcmReader(
  private val file: RandomAccessFile,
  private val session: PcmCapture?,
  private val limit: Long?
) : SharedObject() {
  private var closed = false

  @Synchronized
  fun frame(frameBytes: Int, flush: Boolean): ArrayBuffer? {
    if (closed) throw PcmException("pcm-reader-closed")
    if (frameBytes < 2 || frameBytes % 2 != 0) throw PcmException("invalid-pcm-size")
    try {
      val remaining = (limit ?: checkNotNull(session).readableBytes) - file.channel.position()
      if (remaining < 0) throw PcmException("pcm-prefix-changed")
      if (remaining == 0L || (!flush && remaining < frameBytes)) return null
      val count = minOf(remaining, frameBytes.toLong()).toInt()
      val buffer = ByteBuffer.allocateDirect(count)
      while (buffer.hasRemaining()) {
        if (file.channel.read(buffer) <= 0) throw PcmException("pcm-read-incomplete")
      }
      buffer.flip()
      return ArrayBuffer(buffer)
    } catch (error: PcmException) {
      throw error
    } catch (_: Exception) {
      throw PcmException("pcm-read-incomplete")
    }
  }

  @Synchronized
  fun close() {
    if (closed) return
    closed = true
    runCatching { file.close() }
  }

  override fun sharedObjectDidRelease() = close()
}

internal class PcmCapture(
  val id: String,
  val owner: Any,
  private val context: Context,
  private val store: PcmStore,
  private val writer: PcmWriter,
  private val recorder: AudioRecord,
  private val emit: (String, Long, PcmCause?) -> Unit,
  private val onReleaseFailed: () -> Unit
) {
  private data class Stop(val cause: PcmCause?)

  private val requestedStop = AtomicReference<Stop?>()
  private val thread = Thread(::capture, "voice-input-pcm")
  private val samples = ShortArray(640)
  private val encoded = ByteArray(samples.size * 2)
  private val debug = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
  private var lastReadMs = SystemClock.elapsedRealtime()
  private var nextEventMs = 0L
  @Volatile var readableBytes = 0L
    private set
  var result: Map<String, Any>? = null
    private set

  val isRunning: Boolean get() = thread.isAlive
  fun start() = thread.start()
  fun join() = thread.join()

  fun requestStop(cause: PcmCause?) {
    requestedStop.compareAndSet(null, Stop(cause))
    LockSupport.unpark(thread)
  }

  private fun capture() {
    var cause: PcmCause? = null
    var releaseMs: Long? = null
    try {
      runCatching { Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO) }
      cause = recordUntilStop()
    } catch (_: SecurityException) {
      cause = PcmCause.MICROPHONE_PERMISSION
    } catch (_: Exception) {
      cause = PcmCause.INTERRUPTED
    } finally {
      try { recorder.stop() } catch (_: Exception) { cause = cause ?: PcmCause.INTERRUPTED }
      try {
        recorder.release()
        releaseMs = SystemClock.elapsedRealtime()
        timing("release", releaseMs, writer.bytes / 2)
      } catch (_: Exception) {
        onReleaseFailed()
        cause = cause ?: PcmCause.INTERRUPTED
      }
      try {
        result = writer.finish(cause, releaseMs)
      } catch (_: Exception) {
        cause = storageCause()
        result = runCatching { store.inspect(id, failure = cause, releaseMs = releaseMs) }.getOrNull()
      } finally {
        readableBytes = (result?.get("bytes") as? Long) ?: 0L
        if (cause != null) runCatching { emit(id, readableBytes, cause) }
      }
    }
  }

  private fun recordUntilStop(): PcmCause? {
    var nextCheckMs = lastReadMs + 500
    while (true) {
      val stop = requestedStop.get()
      if (stop != null) {
        val stopCause = stop.cause
        if (stopCause != null) return stopCause
        microphoneIssue()?.let { return it }
        // Mono PCM16 has one two-byte sample per recorder frame.
        drainPcmBuffer(recorder.bufferSizeInFrames, samples.size) { requested ->
          val before = writer.bytes
          readOnce(notify = false, maxSamples = requested)?.let { return it }
          writer.bytes - before == requested * 2L
        }
        return null
      }
      val now = SystemClock.elapsedRealtime()
      if (now >= nextCheckMs) {
        nextCheckMs = now + 500
        microphoneIssue()?.let { return it }
        try {
          if (!store.checkSpace(forStart = false)) return PcmCause.LOW_DISK
          writer.checkpoint()
        } catch (_: Exception) {
          return storageCause()
        }
      }
      if (now - lastReadMs >= 2_000) return microphoneIssue() ?: PcmCause.INTERRUPTED
      readOnce(notify = true)?.let { return it }
      LockSupport.parkNanos(10_000_000)
    }
  }

  private fun microphoneIssue(): PcmCause? {
    if (!context.hasMicrophonePermission()) return PcmCause.MICROPHONE_PERMISSION
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && recorder.activeRecordingConfiguration?.isClientSilenced == true) {
      return PcmCause.INTERRUPTED
    }
    return null
  }

  private fun readOnce(notify: Boolean, maxSamples: Int = samples.size): PcmCause? {
    val count = recorder.read(samples, 0, maxSamples, AudioRecord.READ_NON_BLOCKING)
    if (count < 0) return microphoneIssue() ?: PcmCause.INTERRUPTED
    if (count == 0) return null
    val now = SystemClock.elapsedRealtime()
    lastReadMs = now
    for (i in 0 until count) {
      val sample = samples[i].toInt()
      encoded[i * 2] = sample.toByte()
      encoded[i * 2 + 1] = (sample shr 8).toByte()
    }
    val first = writer.bytes == 0L
    try { writer.append(encoded, count * 2) } catch (_: Exception) { return storageCause() }
    readableBytes = writer.bytes
    if (first) timing("first", now, count.toLong())
    if (notify && now >= nextEventMs) {
      nextEventMs = now + 35
      runCatching { emit(id, readableBytes, null) }
    }
    return null
  }

  private fun storageCause() = if (runCatching { !store.checkSpace(forStart = false) }.getOrDefault(false)) {
    PcmCause.LOW_DISK
  } else PcmCause.STORAGE

  private fun timing(event: String, elapsedMs: Long, samples: Long) {
    if (debug) Log.d("VoiceInputPcm", "$event id=$id elapsedRealtimeMs=$elapsedMs samples=$samples")
  }
}

@SuppressLint("MissingPermission")
private fun createRecorder(): AudioRecord {
  val channels = AudioFormat.CHANNEL_IN_MONO
  val encoding = AudioFormat.ENCODING_PCM_16BIT
  val rate = 16_000
  val minimum = AudioRecord.getMinBufferSize(rate, channels, encoding)
  if (minimum <= 0) throw PcmException("unsupported-native-pcm")
  val recorder = AudioRecord(MediaRecorder.AudioSource.MIC, rate, channels, encoding, maxOf(minimum, 16_000))
  if (recorder.state == AudioRecord.STATE_INITIALIZED && recorder.sampleRate == rate && recorder.channelCount == 1 && recorder.audioFormat == encoding) {
    return recorder
  }
  recorder.release()
  throw PcmException("unsupported-native-pcm")
}

private fun Context.hasMicrophonePermission() =
  checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
