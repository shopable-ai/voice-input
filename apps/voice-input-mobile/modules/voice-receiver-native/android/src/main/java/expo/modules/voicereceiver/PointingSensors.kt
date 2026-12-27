package expo.modules.voicereceiver

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import expo.modules.kotlin.Promise
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot

private const val UNAVAILABLE = "方向传感器不可用，请手动选择电脑"
private const val UNRELIABLE = "方向数据不可靠，请远离磁性物体后重试或手动选择电脑"
private const val MOVING = "手机仍在转动，请握稳后重新对准"
private const val TIMEOUT = "未能及时测到稳定方向，请重新对准或手动选择电脑"
private const val CANCELLED = "已取消方向采样"
private const val TIMEOUT_MS = 550L

// One listener per request. All state changes and sensor callbacks run on the
// same looper, including timeout and teardown. No background sensor subscription.
internal class PointingSensors(context: Context) {
  private val manager = context.getSystemService(SensorManager::class.java)
  private val main = Handler(Looper.getMainLooper())
  private var active: Reading? = null
  @Volatile private var closed = false

  fun sample(promise: Promise) {
    val requestedAt = SystemClock.elapsedRealtimeNanos()
    main.post {
      when {
        closed -> promise.reject("pointing-cancelled", CANCELLED, null)
        active != null -> promise.reject("pointing-busy", "正在采样，请稍后重试", null)
        else -> Reading(promise, requestedAt).also { active = it }.start()
      }
    }
  }

  fun close() {
    closed = true
    main.post { active?.finish(error = CANCELLED) }
  }

  private inner class Reading(val promise: Promise, start: Long) : SensorEventListener {
    private val window = PointingWindow(start)
    private val timeout = Runnable { finish(error = TIMEOUT) }

    fun start() {
      try {
        val sensors = manager ?: return finish(error = UNAVAILABLE)
        val gyro = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE) ?: return finish(error = UNAVAILABLE)
        val rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) ?: return finish(error = UNAVAILABLE)
        main.postDelayed(timeout, TIMEOUT_MS)
        if (!sensors.registerListener(this, gyro, SensorManager.SENSOR_DELAY_GAME, main) ||
            !sensors.registerListener(this, rotation, SensorManager.SENSOR_DELAY_GAME, main)) {
          finish(error = UNAVAILABLE)
        }
      } catch (_: RuntimeException) {
        finish(error = UNAVAILABLE)
      }
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) {
      if (accuracy < SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM) finish(error = UNRELIABLE)
    }

    override fun onSensorChanged(event: SensorEvent) {
      if (active !== this) return
      val result = try {
        window.accept(event.sensor.type, event.values, event.accuracy, event.timestamp, SystemClock.elapsedRealtimeNanos())
      } catch (e: IllegalArgumentException) {
        return finish(error = e.message ?: UNRELIABLE)
      }
      if (result != null) finish(result)
    }

    fun finish(result: Map<String, Double>? = null, error: String? = null) {
      if (active !== this) return
      active = null
      main.removeCallbacks(timeout)
      try {
        manager?.unregisterListener(this)
      } catch (_: RuntimeException) {
        return promise.reject("pointing-unavailable", UNAVAILABLE, null)
      }
      when {
        closed -> promise.reject("pointing-cancelled", CANCELLED, null)
        result != null -> promise.resolve(result)
        else -> promise.reject("pointing-unavailable", error ?: UNAVAILABLE, null)
      }
    }
  }
}

// Provisional limits for replay. Recheck noise, heading accuracy and latency on
// the delivery hardware. Never restart the window following a sweep during a press.
private const val NS_PER_MS = 1_000_000L
private const val WINDOW_NS = 160 * NS_PER_MS
private const val MAX_GAP_NS = 60 * NS_PER_MS
private const val MAX_START_NS = 150 * NS_PER_MS
private const val MAX_SPEED_RAD_S = 0.25
private const val MAX_HEADING_ERROR_DEG = 3.0
private const val MAX_SPREAD_DEG = 1.5 // half the lead required by matchDirection

// The window owns only aggregates. No SensorEvent or trajectory escapes the callback.
internal class PointingWindow(private val start: Long) {
  private class Stream {
    var first = 0L
    var last = 0L
    var count = 0

    fun add(time: Long, start: Long) {
      if (count == 0) {
        require(time - start <= MAX_START_NS) { TIMEOUT }
        first = time
      } else {
        require(time - last in 1..MAX_GAP_NS) { UNRELIABLE }
      }
      last = time
      count++
    }
  }

  private val rotation = Stream()
  private val gyro = Stream()
  private data class Snapshot(val through: Long, val direction: Map<String, Double>)
  private var pending: Snapshot? = null
  private var origin = 0.0
  private var minYaw = 0.0
  private var maxYaw = 0.0
  private var minPitch = Double.POSITIVE_INFINITY
  private var maxPitch = Double.NEGATIVE_INFINITY
  private var yawSum = 0.0
  private var pitchSum = 0.0

  fun accept(type: Int, values: FloatArray, accuracy: Int, time: Long, now: Long): Map<String, Double>? {
    require(now - start in 0..TIMEOUT_MS * NS_PER_MS) { TIMEOUT }
    if (time < start) return null // queued before this press
    require(now - time in 0..MAX_GAP_NS) { UNRELIABLE }
    require(accuracy in SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM..SensorManager.SENSOR_STATUS_ACCURACY_HIGH) { UNRELIABLE }
    when (type) {
      Sensor.TYPE_GYROSCOPE -> {
        gyro.add(time, start)
        require(values.size >= 3 && (0..2).all { values[it].isFinite() }) { UNRELIABLE }
        val speed = hypot(hypot(values[0].toDouble(), values[1].toDouble()), values[2].toDouble())
        require(speed <= MAX_SPEED_RAD_S) { MOVING }
      }
      Sensor.TYPE_ROTATION_VECTOR -> {
        rotation.add(time, start)
        addRotation(values)
      }
      else -> throw IllegalArgumentException(UNAVAILABLE)
    }
    // Fix the window end once. Gyro callbacks may consistently trail rotation
    // by a frame. Keep checking motion until gyro covers the snapshot.
    if (gyro.count < 6 || rotation.count < 6 ||
        rotation.last - maxOf(gyro.first, rotation.first) < WINDOW_NS) return null
    val snapshot = pending ?: Snapshot(rotation.last, mapOf(
      "yaw" to shortArc(origin + yawSum / rotation.count), "pitch" to pitchSum / rotation.count,
    )).also { pending = it }
    require(now - snapshot.through <= MAX_GAP_NS) { TIMEOUT }
    return if (gyro.last >= snapshot.through) snapshot.direction else null
  }

  private fun shortArc(degrees: Double) = (degrees + 540.0) % 360.0 - 180.0

  private fun addRotation(v: FloatArray) {
    // TYPE_ROTATION_VECTOR includes absolute (magnetic) heading accuracy in
    // radians. -1 means unavailable. A relative game rotation cannot replace it.
    require(v.size >= 5 && v[4] in 0f..Math.toRadians(MAX_HEADING_ERROR_DEG).toFloat()) { UNRELIABLE }
    val x = v[0].toDouble()
    val y = v[1].toDouble()
    val z = v[2].toDouble()
    val w = v[3].toDouble()
    val norm = x * x + y * y + z * z + w * w
    require(norm in 0.99..1.01) { UNRELIABLE }
    // Second column of Android's device-to-world rotation matrix: the physical
    // top edge (+Y) in east/north/up axes, independent of UI rotation and roll.
    val east = 2 * (x * y - z * w)
    val north = norm - 2 * (x * x + z * z)
    val up = 2 * (y * z + x * w)
    val pitch = Math.toDegrees(atan2(up, hypot(east, north)))
    require(abs(pitch) < 80.0) { "手机过于竖直，请放低手机重新对准" }
    val heading = Math.toDegrees(atan2(east, north))
    if (rotation.count == 1) origin = heading
    val yaw = shortArc(heading - origin)
    minYaw = minOf(minYaw, yaw)
    maxYaw = maxOf(maxYaw, yaw)
    minPitch = minOf(minPitch, pitch)
    maxPitch = maxOf(maxPitch, pitch)
    require(hypot(maxYaw - minYaw, maxPitch - minPitch) <= MAX_SPREAD_DEG) { MOVING }
    yawSum += yaw
    pitchSum += pitch
  }
}
