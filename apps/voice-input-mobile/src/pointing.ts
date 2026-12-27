// Degrees. The phone's top edge points clockwise from magnetic north, positive pitch up.
export type Direction = { yaw: number, pitch: number }
export type DirectionRange = Direction & { halfWidth: number, halfHeight: number }

const RAD = Math.PI / 180
// SE18 replay setting, pending measurement on the delivery devices. The native
// window bounds the angular spread to half this gap so the winner cannot flip.
const MIN_LEAD = 3
const EPSILON = 1e-9

function shortArc(yaw: number, origin = 0): number {
  const delta = (yaw % 360 - origin % 360) % 360
  return delta >= 180 ? delta - 360 : delta < -180 ? delta + 360 : delta
}

function validDirection(value: Direction): boolean {
  return Number.isFinite(value?.yaw) && Math.abs(value.yaw) <= Number.MAX_SAFE_INTEGER &&
    Number.isFinite(value.pitch) && Math.abs(value.pitch) < 90
}

function unit({ yaw, pitch }: Direction) {
  const heading = shortArc(yaw) * RAD
  const elevation = pitch * RAD
  return [Math.sin(heading) * Math.cos(elevation), Math.cos(heading) * Math.cos(elevation), Math.sin(elevation)]
}

export function matchDirection(direction: Direction, candidates: Array<{key: string, range: DirectionRange}>): string {
  if (!validDirection(direction)) throw new Error('方向数据不可靠，请重新对准或手动选择电脑')
  if (!Array.isArray(candidates) || !candidates.length) throw new Error('请先校准电脑方向，或手动选择电脑')

  const [x, y, z] = unit(direction)
  const keys = new Set<string>()
  // Never filter by coverage or availability first. Even a damaged calibration
  // must block selection instead of silently promoting a different computer.
  const ranked = Array.from(candidates, candidate => {
    const range = candidate?.range
    if (!validDirection(range) || !Number.isFinite(range.halfWidth) || !Number.isFinite(range.halfHeight) ||
        range.halfWidth <= 0 || range.halfWidth >= 90 || range.halfHeight <= 0 || range.halfHeight >= 90 ||
        typeof candidate.key !== 'string' || !candidate.key.trim() || keys.has(candidate.key)) {
      throw new Error('电脑方向记录异常，请重新校准或手动选择电脑')
    }
    keys.add(candidate.key)
    const [a, b, c] = unit(range)
    // The unit chord is 2 sin(angle / 2), including near-coincident directions.
    const angle = 2 * Math.asin(Math.min(1, Math.hypot(x - a, y - b, z - c) / 2)) / RAD
    return { key: candidate.key, range, angle }
  }).sort((a, b) => a.angle - b.angle)

  const [nearest, second] = ranked
  const { range } = nearest
  if (Math.abs(shortArc(direction.yaw, range.yaw)) > range.halfWidth + EPSILON ||
      Math.abs(direction.pitch - range.pitch) > range.halfHeight + EPSILON) {
    throw new Error('超出电脑方向范围，请重新对准或手动选择电脑')
  }
  if (second && second.angle - nearest.angle <= MIN_LEAD + EPSILON) {
    throw new Error('方向太接近，请重新对准')
  }
  return nearest.key
}

// Three separate, steady holds at each position. Unwrap around the first hold
// before taking medians so that e.g. 179°, -180°, -179° center on the seam.
export function calibrateDirection(samples: Direction[]): DirectionRange {
  if (!Array.isArray(samples) || samples.length !== 15) throw new Error('请按中心、左、右、上、下的顺序各指三次')
  for (const sample of samples) {
    if (!validDirection(sample)) throw new Error('采样方向不可靠，请重新校准')
  }
  const origin = shortArc(samples[0].yaw)
  const local = samples.map(d => ({yaw: shortArc(d.yaw, origin), pitch: d.pitch}))
  function median(values: number[]): number {
    const [low, middle, high] = values.sort((a, b) => a - b)
    if (high - low > 5) throw new Error('同一位置的三次指向偏差过大，请握稳手机重新校准')
    return middle
  }
  function position(start: number): Direction {
    const group = local.slice(start, start + 3)
    return {
      yaw: median(group.map(d => d.yaw)),
      pitch: median(group.map(d => d.pitch)),
    }
  }
  const [center, left, right, up, down] = [0, 3, 6, 9, 12].map(position)
  // A symmetric range must stay inside both measured edges. A far excursion
  // on one side must never enlarge the unmeasured area on the opposite side.
  const halfWidth = Math.min(center.yaw - left.yaw, right.yaw - center.yaw)
  const halfHeight = Math.min(up.pitch - center.pitch, center.pitch - down.pitch)
  // If normal center variation already reaches an edge, the five holds cannot
  // be distinguished reliably. Reject crossed or excessively distant edges too.
  const centerHolds = local.slice(0, 3)
  if (halfWidth < 2 || halfHeight < 2 ||
      centerHolds.some(d => Math.abs(d.yaw - center.yaw) >= halfWidth || Math.abs(d.pitch - center.pitch) >= halfHeight) ||
      local.slice(3, 6).some(d => d.yaw >= center.yaw || center.yaw - d.yaw > 60) ||
      local.slice(6, 9).some(d => d.yaw <= center.yaw || d.yaw - center.yaw > 60) ||
      local.slice(9, 12).some(d => d.pitch <= center.pitch || d.pitch - center.pitch > 60) ||
      local.slice(12).some(d => d.pitch >= center.pitch || center.pitch - d.pitch > 60) ||
      Math.abs(up.yaw - center.yaw) > halfWidth || Math.abs(down.yaw - center.yaw) > halfWidth ||
      Math.abs(left.pitch - center.pitch) > halfHeight || Math.abs(right.pitch - center.pitch) > halfHeight) {
    throw new Error('方向范围不清楚，请依次对准中心、左、右、上、下重新校准')
  }
  return { yaw: shortArc(origin + center.yaw), pitch: center.pitch, halfWidth, halfHeight }
}
