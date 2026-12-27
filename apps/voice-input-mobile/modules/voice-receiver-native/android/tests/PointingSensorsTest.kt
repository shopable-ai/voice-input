package expo.modules.voicereceiver

import android.hardware.Sensor
import android.hardware.SensorManager
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

// Standalone JVM replay. Compile with PointingSensors.kt, android.jar and Expo
// modules core on the compile classpath. Run PointingSensorsTestKt with stdlib.
private const val START = 1_000_000_000L
private const val HIGH = SensorManager.SENSOR_STATUS_ACCURACY_HIGH
private val still = floatArrayOf(0.005f, 0.01f, -0.003f)

// Independent fixture: compose clockwise heading, top-edge lift and device roll.
private fun rotation(yaw: Double = 0.0, pitch: Double = 0.0, roll: Double = 0.0): FloatArray {
  val a = Math.toRadians(-yaw) / 2
  val b = Math.toRadians(pitch) / 2
  val c = Math.toRadians(roll) / 2
  val x = cos(a) * sin(b)
  val y = sin(a) * sin(b)
  val z = sin(a) * cos(b)
  val w = cos(a) * cos(b)
  return floatArrayOf(
    (x * cos(c) - z * sin(c)).toFloat(), (y * cos(c) + w * sin(c)).toFloat(),
    (z * cos(c) + x * sin(c)).toFloat(), (w * cos(c) - y * sin(c)).toFloat(), 0.02f,
  )
}

private fun time(ms: Int) = START + ms * 1_000_000L
private fun PointingWindow.orient(ms: Int, v: FloatArray = rotation(), accuracy: Int = HIGH, now: Int = ms) =
  accept(Sensor.TYPE_ROTATION_VECTOR, v, accuracy, time(ms), time(now))
private fun PointingWindow.gyro(ms: Int, v: FloatArray = still, accuracy: Int = HIGH, now: Int = ms) =
  accept(Sensor.TYPE_GYROSCOPE, v, accuracy, time(ms), time(now))

private fun steady(pose: (Int) -> FloatArray): Map<String, Double> {
  val window = PointingWindow(START)
  for (step in 0..8) {
    check(window.orient(step * 20, pose(step)) == null) // also wait for final gyro
    val result = window.gyro(step * 20)
    if (step < 8) check(result == null) else return checkNotNull(result)
  }
  error("Missing direction")
}

private fun near(value: Double, expected: Double) {
  check(abs(value - expected) < 0.0001) { "expected $expected, got $value" }
}

private fun reject(reason: String, action: PointingWindow.() -> Unit) {
  val failure = runCatching { PointingWindow(START).action() }.exceptionOrNull()
  check(failure is IllegalArgumentException && failure.message?.contains(reason) == true) {
    "Expected $reason, got $failure"
  }
}

fun main() {
  for ((yaw, pitch) in listOf(0.0 to 0.0, 90.0 to 0.0, -90.0 to -18.0, 34.0 to 41.0, -15.0 to 22.0)) {
    for (roll in listOf(0.0, 45.0, -120.0)) {
      val result = steady { rotation(yaw, pitch, roll) }
      check(result.keys == setOf("yaw", "pitch"))
      near(result.getValue("yaw"), yaw)
      near(result.getValue("pitch"), pitch)
    }
  }
  for (center in listOf(0.0, 180.0, 360.0)) {
    val result = steady { rotation(center + (it - 4) / 10.0, 1.0 + (4 - it) / 10.0) }
    near(abs(result.getValue("yaw")), center % 360)
    near(result.getValue("pitch"), 1.0)
  }
  // SE15/18: turning with smoothed rotation readings, a jump across the B/C
  // boundary even with a quiet gyro, two-axis jitter and slow drift all fail.
  reject("转动") { gyro(0, floatArrayOf(0.18f, 0.18f, 0f)) }
  reject("转动") { orient(0, rotation(9.0)); orient(20, rotation(14.0)) }
  reject("转动") { orient(0); orient(20, rotation(1.2, 1.2)) }
  reject("转动") { for (i in 0..8) { gyro(i * 20); orient(i * 20, rotation(i * 0.25)) } }
  reject("转动") { orient(0, rotation(179.0)); orient(20, rotation(-179.0)) }
  reject("竖直") { orient(0, rotation(0.0, 89.0)) }
  reject("不可靠") { orient(0, accuracy = SensorManager.SENSOR_STATUS_UNRELIABLE) }
  reject("不可靠") { gyro(0, accuracy = SensorManager.SENSOR_STATUS_ACCURACY_LOW) }
  reject("不可靠") { gyro(0, floatArrayOf(0f, Float.NaN, 0f)) }
  reject("不可靠") { gyro(0, FloatArray(2)) }
  reject("不可靠") { orient(0, FloatArray(5)) }
  reject("不可靠") { orient(0, rotation().copyOf(4)) }
  reject("不可靠") { orient(0, rotation().also { it[1] = Float.POSITIVE_INFINITY }) }
  for (error in listOf(-1f, Float.NaN, 0.35f)) {
    reject("不可靠") { orient(0, rotation().also { it[4] = error }) }
  }
  reject("不可靠") { orient(20); orient(20) }
  reject("不可靠") { gyro(20); gyro(10) }
  reject("不可靠") { gyro(10); gyro(90) }
  reject("不可靠") { orient(30, now = 100) }
  reject("不可靠") { orient(40, now = 30) }
  reject("及时") { gyro(170) }
  reject("及时") { orient(600) }
  reject("及时") { for (ms in 0..600 step 20) check(orient(ms) == null) }
  reject("及时") { for (ms in 0..600 step 20) check(gyro(ms) == null) }
  // A pre-press sample cannot change the average. Delayed first rotation means
  // a full overlapping window must elapse, even with abundant gyro readings.
  val window = PointingWindow(START)
  check(window.orient(-5, rotation(90.0), now = 1) == null)
  for (ms in 10..210 step 20) {
    check(window.gyro(ms) == null)
    if (ms >= 50) {
      val result = window.orient(ms, rotation(-14.0))
      if (ms < 210) check(result == null) else near(checkNotNull(result).getValue("yaw"), -14.0)
    }
  }
  // Equal-rate sensors with gyro callbacks trailing rotation by half a frame.
  // The orientation window ends at 180 ms. The gyro confirms it at 190 ms.
  val lagged = PointingWindow(START)
  for (ms in 0..200 step 20) {
    check(lagged.orient(ms, rotation(if (ms <= 180) 14.0 else 14.5)) == null)
    if (ms > 0) {
      val result = lagged.gyro(ms - 10, now = ms + 1)
      if (ms < 200) check(result == null) else near(checkNotNull(result).getValue("yaw"), 14.0)
    }
  }
  println("PointingWindow replay passed: top edge, roll, seams, motion, accuracy, freshness and overlap")
}
