import * as THREE from 'three'
import type { RoutePath } from './RoutePath'
import { Spring } from './RiderAvatar'

const G = 9.81
const MAX_LEAN = 0.6 // rad (~35°), approached softly rather than hit
const YAW_OMEGA = 10 // rad/s: the bike turns in over ~0.3 s instead of snapping to the road's heading
const LEAN_OMEGA = 6 // rad/s: the lean builds and settles over ~0.5 s
const LEAN_WINDOW_S = 0.4 // corner sharpness is averaged over the road ridden in this time…
const LEAN_WINDOW_MIN_M = 4 // …but at least this far, so a kink between two route points never spikes it
const WHEELBASE_M = 1 // the avatar's wheels sit 0.5 m either side of its origin

const pos = new THREE.Vector3()
const tan = new THREE.Vector3()
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * How the bike turns and leans through corners. Both ease in with critically damped springs, and
 * both aim a little up the road: a spring trails a steady turn by 2/ω seconds, so aiming that far
 * ahead keeps the bike on the road's line through a constant bend, while a sharp kink (a hairpin
 * taken at speed, a U-turn) is spread over a few tenths of a second instead of snapping round.
 */
export class Cornering {
  private yaw = new Spring()
  private leanS = new Spring()

  constructor(private path: RoutePath) {}

  /** Heading (rad about +y; three.js `rotation.y`) of the road at d; turning left increases it. */
  private yawAt(d: number): number {
    this.path.sample(d, pos, tan)
    return Math.atan2(tan.x, tan.z)
  }

  /** Puts the bike straight on the road at d (route start, a new lap). */
  reset(d: number) {
    this.yaw.x = this.yawAt(d)
    this.yaw.v = 0
    this.leanS.x = this.leanS.v = 0
  }

  step(dtS: number, d: number, speedMs: number) {
    const yawTarget = this.yawAt(d + (speedMs * 2) / YAW_OMEGA)
    this.yaw.step(this.yaw.x + wrap(yawTarget - this.yaw.x), dtS, YAW_OMEGA)
    // Lean for the corner just ahead: tan(lean) = v² · curvature / g.
    const at = d + (speedMs * 2) / LEAN_OMEGA
    const half = Math.max(LEAN_WINDOW_MIN_M, speedMs * LEAN_WINDOW_S) / 2
    const curvature = wrap(this.yawAt(at + half) - this.yawAt(at - half)) / (2 * half)
    const lean = Math.atan((speedMs ** 2 * curvature) / G)
    this.leanS.step(MAX_LEAN * Math.tanh(lean / MAX_LEAN), dtS, LEAN_OMEGA)
  }

  /** Nose-up pitch (rad) of the bike on the road at d: the slope between its two wheels. */
  pitchAt(d: number): number {
    this.path.sample(d + WHEELBASE_M / 2, pos, tan)
    const front = pos.y
    this.path.sample(d - WHEELBASE_M / 2, pos, tan)
    return Math.atan2(front - pos.y, WHEELBASE_M)
  }

  /** Bike heading (rad about +y). */
  get heading(): number {
    return this.yaw.x
  }

  /** Lean (rad), > 0 into a left-hand corner. */
  get lean(): number {
    return this.leanS.x
  }
}

/**
 * Eases `v` (an offset from the rider) towards `want` by the fraction k, turning it round the
 * vertical axis and easing its length and height apart: a chase camera keeps its distance while
 * it swings round a corner, where a straight lerp would cut across and close in on the rider.
 */
export function swingToward(v: THREE.Vector3, want: THREE.Vector3, k: number): THREE.Vector3 {
  const from = Math.atan2(v.x, v.z)
  const angle = from + wrap(Math.atan2(want.x, want.z) - from) * k
  const r = THREE.MathUtils.lerp(Math.hypot(v.x, v.z), Math.hypot(want.x, want.z), k)
  return v.set(r * Math.sin(angle), THREE.MathUtils.lerp(v.y, want.y, k), r * Math.cos(angle))
}

/**
 * Where the chase camera at `cam` (an offset from the rider) should look, given the point it eases
 * towards (`target`, also from the rider): turned round the vertical through the camera until the
 * rider is at most `maxRad` off the line of sight. In a hairpin the road a few metres ahead lies
 * round the bend, and looking at it turned the view away from the rider and off the screen.
 */
export function keepInView(cam: THREE.Vector3, target: THREE.Vector3, maxRad: number, out = new THREE.Vector3()): THREE.Vector3 {
  const toRider = Math.atan2(-cam.x, -cam.z)
  const look = Math.atan2(target.x - cam.x, target.z - cam.z)
  const off = wrap(look - toRider)
  if (Math.abs(off) <= maxRad) return out.copy(target)
  const r = Math.hypot(target.x - cam.x, target.z - cam.z)
  const angle = toRider + Math.sign(off) * maxRad
  return out.set(cam.x + r * Math.sin(angle), target.y, cam.z + r * Math.cos(angle))
}
