import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'

// World convention: three.x = east, three.y = elevation, three.z = -north.

/**
 * Rounds the route's corners for the 3D world. Routes are spaced ~10 m, so a hairpin can be
 * a single point with a 100°+ kink; a few [1, 2, 1] smoothing passes on the horizontal
 * position spread such turns over several points (cutting the corner like a real road).
 * Distances, elevations and gradients are kept, so ride distance maps 1:1.
 */
export function smoothRoutePoints(points: RoutePoint[], passes = 2): RoutePoint[] {
  let xs = points.map((p) => p.x)
  let zs = points.map((p) => p.z)
  for (let k = 0; k < passes; k++) {
    const nx = xs.slice()
    const nz = zs.slice()
    for (let i = 1; i < points.length - 1; i++) {
      nx[i] = (xs[i - 1] + 2 * xs[i] + xs[i + 1]) / 4
      nz[i] = (zs[i - 1] + 2 * zs[i] + zs[i + 1]) / 4
    }
    xs = nx
    zs = nz
  }
  return points.map((p, i) => ({ ...p, x: xs[i], z: zs[i] }))
}

/**
 * C1-continuous path through the route points (cubic Hermite, parameterised by route
 * distance, tangents from central differences), so heading changes smoothly instead of
 * snapping at every point. Beyond the ends the path continues straight.
 */
export class RoutePath {
  private p: Float64Array // x, y, z per point (three.js coords)
  private m: Float64Array // tangent dP/dd per point
  private d: Float64Array
  readonly length: number

  constructor(readonly points: RoutePoint[]) {
    const n = points.length
    this.p = new Float64Array(n * 3)
    this.m = new Float64Array(n * 3)
    this.d = Float64Array.from(points, (q) => q.distanceFromStartM)
    points.forEach((q, i) => this.p.set([q.x, q.elevationM, -q.z], i * 3))
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(n - 1, i + 1)
      const span = this.d[b] - this.d[a] || 1
      for (let k = 0; k < 3; k++) this.m[i * 3 + k] = (this.p[b * 3 + k] - this.p[a * 3 + k]) / span
    }
    this.length = this.d[n - 1]
  }

  /** Position and (non-normalised) tangent at route distance `dist`. */
  sample(dist: number, pos: THREE.Vector3, tan: THREE.Vector3): void {
    const { p, m, d } = this
    const n = d.length
    if (dist <= 0 || dist >= this.length) {
      const i = dist <= 0 ? 0 : n - 1
      const off = dist - d[i]
      tan.set(m[i * 3], m[i * 3 + 1], m[i * 3 + 2])
      pos.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).addScaledVector(tan, off)
      return
    }
    let lo = 0
    let hi = n - 2
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (d[mid] <= dist) lo = mid
      else hi = mid - 1
    }
    const i = lo
    const span = d[i + 1] - d[i] || 1
    const s = (dist - d[i]) / span
    const s2 = s * s
    const s3 = s2 * s
    const h00 = 2 * s3 - 3 * s2 + 1
    const h10 = (s3 - 2 * s2 + s) * span
    const h01 = -2 * s3 + 3 * s2
    const h11 = (s3 - s2) * span
    const g00 = (6 * s2 - 6 * s) / span
    const g10 = 3 * s2 - 4 * s + 1
    const g01 = (-6 * s2 + 6 * s) / span
    const g11 = 3 * s2 - 2 * s
    const a = i * 3
    const b = a + 3
    pos.set(
      h00 * p[a] + h10 * m[a] + h01 * p[b] + h11 * m[b],
      h00 * p[a + 1] + h10 * m[a + 1] + h01 * p[b + 1] + h11 * m[b + 1],
      h00 * p[a + 2] + h10 * m[a + 2] + h01 * p[b + 2] + h11 * m[b + 2],
    )
    tan.set(
      g00 * p[a] + g10 * m[a] + g01 * p[b] + g11 * m[b],
      g00 * p[a + 1] + g10 * m[a + 1] + g01 * p[b + 1] + g11 * m[b + 1],
      g00 * p[a + 2] + g10 * m[a + 2] + g01 * p[b + 2] + g11 * m[b + 2],
    )
  }

  /**
   * The path resampled every `stepM` metres, as route points (for building the road).
   * `extendM` continues it straight before the start and past the finish, so the chase
   * camera never looks at bare ground where the road would begin or end.
   */
  densify(stepM: number, extendM = 0): RoutePoint[] {
    const out: RoutePoint[] = []
    const pos = new THREE.Vector3()
    const tan = new THREE.Vector3()
    const steps = Math.ceil((this.length + 2 * extendM) / stepM)
    let j = 0
    for (let k = 0; k <= steps; k++) {
      const dist = Math.min(this.length + extendM, k * stepM - extendM)
      while (j < this.points.length - 2 && this.points[j + 1].distanceFromStartM <= dist) j++
      this.sample(dist, pos, tan)
      out.push({ ...this.points[j], distanceFromStartM: dist, x: pos.x, elevationM: pos.y, z: -pos.z })
    }
    return out
  }
}
