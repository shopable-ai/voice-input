package expo.modules.voicetext

import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONArray
import org.json.JSONObject
import java.io.StringReader

private const val MAX_DEPTH = 16
private const val MAX_JSON_VALUES = 1024
private val SID = Regex("[A-Za-z0-9_.@~-]{1,256}")

// Android's JSONObject parser is lenient. Use the strict reader and cap both
// nesting and value count before constructing vendor frames from untrusted input.
private fun readObject(text: String): JSONObject = JsonReader(StringReader(text)).use { reader ->
  var remaining = MAX_JSON_VALUES
  fun value(depth: Int): Any {
    require(depth <= MAX_DEPTH && remaining-- > 0)
    return when (reader.peek()) {
      JsonToken.BEGIN_OBJECT -> JSONObject().apply {
        reader.beginObject()
        while (reader.hasNext()) {
          val name = reader.nextName()
          require(!has(name))
          put(name, value(depth + 1))
        }
        reader.endObject()
      }
      JsonToken.BEGIN_ARRAY -> JSONArray().apply {
        reader.beginArray()
        while (reader.hasNext()) put(value(depth + 1))
        reader.endArray()
      }
      JsonToken.STRING -> reader.nextString()
      JsonToken.NUMBER -> reader.nextString().let { it.toLongOrNull() ?: it.toDouble().also { n -> require(n.isFinite()) } }
      JsonToken.BOOLEAN -> reader.nextBoolean()
      JsonToken.NULL -> { reader.nextNull(); JSONObject.NULL }
      else -> throw IllegalArgumentException("invalid-frame")
    }
  }
  val root = value(0) as JSONObject
  require(reader.peek() == JsonToken.END_DOCUMENT)
  root
}

private fun JSONObject.integer(name: String, range: LongRange): Long =
  (get(name) as Long).also { require(it in range) }

internal fun xfyunAudioFrame(text: String, appId: String): String {
  val input = readObject(text)
  val header = JSONObject().put("app_id", appId).put("status", input.getJSONObject("header").integer("status", 0L..2L))
  val output = JSONObject().put("header", header).put("payload", input.getJSONObject("payload"))
  if (input.has("parameter")) output.put("parameter", input.getJSONObject("parameter"))
  return output.toString()
}

internal class XfyunReply(val code: Int, val data: String? = null)

internal fun xfyunReply(text: String): XfyunReply {
  val input = readObject(text)
  val vendor = input.getJSONObject("header")
  val code = vendor.integer("code", Int.MIN_VALUE.toLong()..Int.MAX_VALUE.toLong()).toInt()
  if (code != 0) return XfyunReply(code)

  // Only expose successful transcript fields. Error detail, arbitrary vendor
  // headers and close reasons stay native, including any echoed request data.
  val header = JSONObject().put("code", code).put("status", vendor.integer("status", 0L..2L))
  if (vendor.has("sid")) {
    val sid = vendor.get("sid") as String
    require(sid.length <= 256 && SID.matches(sid))
    header.put("sid", sid)
  }
  val output = JSONObject().put("header", header)
  val payload = if (input.isNull("payload")) null else input.getJSONObject("payload")
  if (payload != null && !payload.isNull("result")) {
    val envelope = payload.getJSONObject("result")
    val result = JSONObject()
    if (envelope.has("text")) {
      val encoded = envelope.get("text") as String
      require(encoded.all { it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it in "+/=" })
      result.put("text", encoded)
    }
    // The decoded transcript's sn takes precedence. Expose only a usable integer fallback.
    val seq = envelope.opt("seq")
    if (seq is Long && seq in 0L..999999L) result.put("seq", seq)
    if (!envelope.isNull("pgs")) {
      val mode = envelope.get("pgs")
      require(mode == "apd" || mode == "rpl")
      result.put("pgs", mode)
    }
    if (!envelope.isNull("rg")) {
      val range = envelope.getJSONArray("rg")
      require(range.length() == 2)
      val start = range.get(0) as Long
      val end = range.get(1) as Long
      require(start in 0L..end && end <= 999999L)
      result.put("rg", range)
    }
    output.put("payload", JSONObject().put("result", result))
  }
  return XfyunReply(0, output.toString())
}
