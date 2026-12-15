import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { swingToward } from '../../src/world/cornering'
import { LanePacing } from '../../src/world/lanePacing'
import { roundRoadBends } from '../../src/world/roadBends'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'

const LANE = 1.4 // WorldScene's RIDER_LANE_OFFSET
const pos = new THREE.Vector3()
const tan = new THREE.Vector3()

/** The world path WorldScene draws for a preset, and the rider's lane on it (keep right). */
function world(id: string, round: boolean) {
  const route = PRESETS.find((p) => p.id === id)!
  let path = new RoutePath(smoothRoutePoints(route.points))
  if (round) path = new RoutePath(roundRoadBends(path))
  const lane = (p: number, out = new THREE.Vector3()) => {
    path.sample(p, pos, tan)
    const l = Math.hypot(tan.x, tan.z) || 1
    return out.set(pos.x - (tan.z / l) * LANE, pos.y, pos.z + (tan.x / l) * LANE)
  }
  return { path, lane, pacing: new LanePacing(lane, path.length) }
}

/** Slowest and fastest on-screen pace (lane metres per route metre) over the ride. */
function pace(lane: (p: number, out?: THREE.Vector3) => THREE.Vector3, length: number, at: (d: number) => number) {
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  let min = Infinity
  let max = 0
  for (let d = 0; d < length; d += 0.5) {
    const r = lane(at(d + 0.5), b).distanceTo(lane(at(d), a)) / 0.5
    min = Math.min(min, r)
    max = Math.max(max, r)
  }
  return { min, max }
}

describe.each([
  ['stelvio', true],
  ['alpe-dhuez', true],
  ['sa-calobra', false],
] as const)('rider pace through the corners of %s', (id, round) => {
  const { path, lane, pacing } = world(id, round)

  // Drawn at the route distance, the rider covered half a metre of lane (or less) per metre ridden
  // through the hairpins the world path rounds off: a sudden crawl with the HUD still at full speed.
  it('keeps the rider near the ridden pace on screen', () => {
    expect(pace(lane, path.length, (d) => d).min).toBeLessThan(0.6)
    const paced = pace(lane, path.length, (d) => pacing.at(d))
    expect(paced.min).toBeGreaterThan(0.8)
    expect(paced.max).toBeLessThan(1.3)
  })

  it('stays within a few metres of the route distance', () => {
    let drift = 0
    for (let d = 0; d < path.length; d += 1) drift = Math.max(drift, Math.abs(pacing.at(d) - d))
    expect(drift).toBeLessThan(8)
    expect(pacing.at(path.length)).toBeCloseTo(path.length, -1)
  })
})

describe('chase camera through Stelvio’s hairpins at 54 km/h', () => {
  const { path, lane, pacing } = world('stelvio', true)
  const BACK = 4.5 // WorldScene's CAMERA_BACK
  const TAU_S = 0.35 // CAMERA_TAU_S

  /** Closest the camera comes to the rider (horizontally) over the ride. */
  function closest(offsetAt: (d: number) => THREE.Vector3, ease: (v: THREE.Vector3, want: THREE.Vector3, k: number) => void) {
    const dt = 1 / 60
    const k = 1 - Math.exp(-dt / TAU_S)
    const cam = offsetAt(0)
    let min = Infinity
    for (let d = 0; d < path.length; d += 15 * dt) {
      ease(cam, offsetAt(d), k)
      min = Math.min(min, Math.hypot(cam.x, cam.z))
    }
    return min
  }

  // 4.5 m of route back was a short chord in a hairpin, and the straight lerp cut inside the
  // swing: the camera closed to within a couple of metres of the rider's back.
  it('was pulled in onto the rider', () => {
    const old = (d: number) => lane(d - BACK).sub(lane(d))
    expect(closest(old, (v, want, k) => v.lerp(want, k))).toBeLessThan(2.5)
  })

  it('keeps its distance as it swings round', () => {
    const paced = (d: number) => {
      const p = pacing.at(d)
      return lane(pacing.along(p, -BACK)).sub(lane(p))
    }
    expect(closest(paced, swingToward)).toBeGreaterThan(3.8)
  })
})

describe('swingToward', () => {
  it('turns round the vertical axis, keeping the horizontal distance', () => {
    const v = new THREE.Vector3(0, 2, -4.5)
    swingToward(v, new THREE.Vector3(0, 2, 4.5), 0.5) // half-way round a U-turn
    expect(Math.hypot(v.x, v.z)).toBeCloseTo(4.5, 6)
    expect(Math.abs(v.x)).toBeCloseTo(4.5, 6)
    expect(v.y).toBe(2)
  })
})
