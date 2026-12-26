package expo.modules.voiceoffline

import org.json.JSONObject

internal interface OfflineDecoder : AutoCloseable {
  fun accept(bytes: ByteArray, count: Int): Int
  fun result(): String
  fun finalResult(): String
}

internal fun OfflineDecoder.transcribe(pcm: ByteArray, checkActive: () -> Unit): String {
  val text = StringBuilder()
  fun append(json: String) {
    val part = (JSONObject(json).opt("text") as? String)?.trim() ?: throw OfflineFailure("offline-decode")
    if (part.isNotEmpty()) {
      if (text.isNotEmpty()) text.append(' ')
      text.append(part)
    }
  }

  // 100 ms of signed PCM16LE mono. Pass the exact byte count, even on a short tail.
  val frame = ByteArray(3_200)
  try {
    var offset = 0
    while (offset < pcm.size) {
      checkActive()
      val n = minOf(frame.size, pcm.size - offset)
      pcm.copyInto(frame, 0, offset, offset + n)
      when (accept(frame, n)) {
        0 -> Unit
        1 -> {
          checkActive()
          append(result())
        }
        else -> throw OfflineFailure("offline-decode")
      }
      offset += n
    }
    checkActive()
    append(finalResult())
    return text.toString()
  } finally {
    frame.fill(0)
  }
}
