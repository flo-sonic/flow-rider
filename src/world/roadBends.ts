import { Vector2 } from 'three'
import type { RoutePath } from './RoutePath'

export const ROAD_STEP_M = 2.5
const RADIUS_M = 6.3 // leave space for the inside shoulder after smoothing
const CLEARANCE_M = 10.25 // two roads with gravel shoulders

/**
 * Open tight bends on the render path only, on every route: a 7 m road round a bend tighter than
 * its half-width folds its inside edge over itself, and two legs of a hairpin or a sharp junction
 * closer than two road widths draw one road over the other. Preserve station distances and heights.
 */
export function roundRoadBends(path: RoutePath) {
  const samples = path.densify(ROAD_STEP_M)
  let line = samples.map(p => new Vector2(p.x, -p.z))
  const last = line.length - 1
  const normals = line.map((_, i) => {
    const t = line[Math.min(last, i + 1)].clone().sub(line[Math.max(0, i - 1)])
    return new Vector2(-t.y, t.x).normalize()
  })
  const offset = new Float64Array(line.length)
  const weight = new Float64Array(line.length)
  for (let i = 1; i < last; i++) {
    // At the radius of curvature the inside edge stops moving forward.
    const turn = normals[i + 1].clone().sub(normals[i - 1]).cross(normals[i])
    if (!turn) continue
    const radius = line[i + 1].clone().sub(line[i - 1]).cross(normals[i]) / Math.abs(turn)
    if (radius >= RADIUS_M) continue
    // Carry the outward displacement through the apex, easing out along both approaches.
    const reach = 19
    for (let j = Math.max(1, i - reach); j <= Math.min(last - 1, i + reach); j++) {
      const t = Math.min(1, (reach - Math.abs(j - i)) / (reach - 4))
      const w = t * t * (3 - 2 * t)
      const shift = Math.sign(turn) * (RADIUS_M - radius) * w
      if (Math.abs(shift) > Math.abs(offset[j])) offset[j] = shift
      weight[j] = Math.max(weight[j], w)
    }
  }
  line.forEach((p, i) => p.addScaledVector(normals[i], offset[i]))
  for (let pass = 0; pass < 6; pass++) {
    line = line.map((p, i) => weight[i]
      ? p.clone().lerp(line[i - 1].clone().lerp(line[i + 1], 0.5), 0.5 * weight[i]) : p)
  }
  separateApproaches(line)
  return samples.map((p, i) => ({ ...p, x: line[i].x, z: -line[i].y }))
}

/**
 * Cache nearby pairs once at load time, including room for corrections in later passes. Not a
 * lap's finish where it runs back into its own start: that is the same road.
 */
function nearbyPairs(line: Vector2[]) {
  const size = CLEARANCE_M + 6
  const cells = new Map<number, number[]>()
  const pairs: [number, number][] = []
  const key = (x: number, z: number) => x * 65536 + z
  const lap = line[0].distanceTo(line[line.length - 1]) < CLEARANCE_M
  const apart = (i: number, j: number) => lap ? Math.min(i - j, line.length - 1 - (i - j)) : i - j
  for (let i = 0; i < line.length; i++) {
    const x = Math.floor(line[i].x / size)
    const z = Math.floor(line[i].y / size)
    for (let u = x - 1; u <= x + 1; u++) for (let v = z - 1; v <= z + 1; v++) {
      const cell = cells.get(key(u, v))
      if (!cell) continue
      for (const j of cell) {
        if (apart(i, j) * ROAD_STEP_M >= 25 && line[i].distanceToSquared(line[j]) < size * size) pairs.push([i, j])
      }
    }
    const id = key(x, z)
    if (!cells.has(id)) cells.set(id, [])
    cells.get(id)!.push(i)
  }
  return pairs
}

/** Adjacent legs can still intersect even with a round apex. Only for at-grade roads. */
function separateApproaches(line: Vector2[]) {
  const pairs = nearbyPairs(line)
  const push = line.map(() => new Vector2())
  const delta = new Vector2()
  for (let pass = 0; pass < 5; pass++) {
    let moved = false
    for (const p of push) p.set(0, 0)
    for (const [i, j] of pairs) {
      const gap = delta.subVectors(line[i], line[j]).length()
      if (gap >= CLEARANCE_M || !gap) continue
      // Split the correction, retaining only the largest conflict per sample.
      const shift = (CLEARANCE_M - gap) * 0.56
      if (push[i].lengthSq() < shift * shift) push[i].copy(delta).multiplyScalar(shift / gap)
      if (push[j].lengthSq() < shift * shift) push[j].copy(delta).multiplyScalar(-shift / gap)
      moved = true
    }
    if (!moved) break
    // Spread corrections along the road so they don't introduce new kinks.
    for (let k = 0; k < 12; k++) for (let i = 1; i < line.length - 1; i++) {
      push[i].lerp(delta.addVectors(push[i - 1], push[i + 1]).multiplyScalar(0.5), 0.5)
    }
    for (let i = 1; i < line.length - 1; i++) line[i].add(push[i])
  }
}
