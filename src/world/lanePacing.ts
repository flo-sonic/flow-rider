import * as THREE from 'three'

const STEP_M = 0.5
const PAD_M = 300 // the path runs straight past its ends; tabulate some of that too
const WINDOW_M = 80 // half-width of the triangular window a corner's change in pace is spread over

/**
 * Where on the drawn path to show the rider for a route distance. The world path cuts and
 * rounds corners but keeps the route's distances, and the rider rides a lane off its centre,
 * so through a hairpin the rider's lane can be half (or less) as long as the route distance it
 * covers: drawn at route distance d, the rider crawled round every tight bend at full speed on
 * the HUD. Here the lane's arc length is tabulated against path distance and smoothed over a
 * wide window, so the rider moves along their lane at the ridden pace, and the few metres
 * a corner gains or loses are made up gradually over the road around it.
 */
export class LanePacing {
  private start: number
  private arc: Float64Array // lane arc length at path distance start + i·STEP_M
  private paced: Float64Array // the same, smoothed: lane arc length to show for route distance start + i·STEP_M

  /** `lane(p, out)`: the rider's lane at path distance p. */
  constructor(lane: (p: number, out: THREE.Vector3) => THREE.Vector3, length: number, windowM = WINDOW_M) {
    this.start = -PAD_M
    const n = Math.ceil((length + 2 * PAD_M) / STEP_M) + 1
    this.arc = new Float64Array(n)
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    lane(this.start, a)
    for (let i = 1; i < n; i++) {
      lane(this.start + i * STEP_M, b)
      this.arc[i] = this.arc[i - 1] + Math.max(1e-6, a.distanceTo(b))
      a.copy(b)
    }
    // Two box passes make a triangular window, so the pace eases in and out of each corner.
    const half = Math.round(windowM / 2 / STEP_M)
    this.paced = box(box(this.arc, half), half)
  }

  /** Path distance at which to draw the rider at route distance d. */
  at(d: number): number {
    return this.invert(this.lookup(this.paced, d))
  }

  /** Path distance `metres` along the lane from path distance p (negative: back). */
  along(p: number, metres: number): number {
    return this.invert(this.lookup(this.arc, p) + metres)
  }

  /** Table value at path distance x; straight on (1 m per m) beyond the table. */
  private lookup(table: Float64Array, x: number): number {
    const last = table.length - 1
    const f = (x - this.start) / STEP_M
    if (f <= 0) return table[0] + (x - this.start)
    if (f >= last) return table[last] + (x - this.start - last * STEP_M)
    const i = Math.floor(f)
    return table[i] + (table[i + 1] - table[i]) * (f - i)
  }

  /** Path distance whose lane arc length is s. */
  private invert(s: number): number {
    const arc = this.arc
    const last = arc.length - 1
    if (s <= arc[0]) return this.start + (s - arc[0])
    if (s >= arc[last]) return this.start + last * STEP_M + (s - arc[last])
    let lo = 0
    let hi = last
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (arc[mid] <= s) lo = mid
      else hi = mid
    }
    return this.start + (lo + (s - arc[lo]) / (arc[hi] - arc[lo])) * STEP_M
  }
}

/** Centred moving average over ±half samples, the window narrowing symmetrically at the ends. */
function box(v: Float64Array, half: number): Float64Array {
  const sum = new Float64Array(v.length + 1)
  for (let i = 0; i < v.length; i++) sum[i + 1] = sum[i] + v[i]
  const out = new Float64Array(v.length)
  for (let i = 0; i < v.length; i++) {
    const h = Math.min(half, i, v.length - 1 - i)
    out[i] = (sum[i + h + 1] - sum[i - h]) / (2 * h + 1)
  }
  return out
}
