package expo.modules.voiceoffline

import android.content.res.AssetManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException

class VoiceOfflineNativeModule : Module() {
  private val worker = OfflineWorker { checkActive ->
    val context = appContext.reactContext?.applicationContext ?: throw OfflineFailure("offline-unavailable")
    val directory = try {
      OfflineModelFiles.install(context.noBackupFilesDir, { path ->
        context.assets.open(path, AssetManager.ACCESS_STREAMING)
      }, checkActive)
    } catch (_: IOException) {
      throw OfflineFailure("offline-model-storage")
    }
    checkActive()
    MandarinModel(directory)
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceOfflineNative")
    AsyncFunction("prepare") { promise: Promise -> worker.submit(null, completion(promise)) }
    AsyncFunction("recognize") { pcm: ByteArray, promise: Promise -> worker.submit(pcm, completion(promise)) }
    AsyncFunction("cancel") { promise: Promise -> worker.stop(release = false, done = completion(promise)) }
    AsyncFunction("release") { promise: Promise -> worker.stop(release = true, done = completion(promise)) }
    OnDestroy { worker.stop(release = true, destroy = true) }
  }

  private fun completion(promise: Promise): Completion = { text, error ->
    if (error != null) promise.reject(error, error, null)
    else if (text == null) promise.resolve()
    else promise.resolve(text)
  }
}
