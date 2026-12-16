import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { keepInView, swingToward } from '../../src/world/cornering'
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

describe('chase camera through Richmond Park’s first sharp corner', () => {
  const TAU_S = 0.35 // CAMERA_TAU_S
  const MAX_OFF_AXIS = THREE.MathUtils.degToRad(20) // CAMERA_MAX_OFF_AXIS
  const HALF_VIEW = THREE.MathUtils.degToRad(45) // half the 60° camera's width on a 16:9 screen

  /** Furthest the rider gets (horizontally, rad) from the middle of the view, riding the corner at `speedMs`. */
  function offAxis(round: boolean, speedMs: number, look: (cam: THREE.Vector3, target: THREE.Vector3) => THREE.Vector3) {
    const { lane, pacing } = world('richmond-park', round)
    const dt = 1 / 60
    const k = 1 - Math.exp(-dt / TAU_S)
    let cam: THREE.Vector3 | null = null
    let target = new THREE.Vector3()
    let worst = 0
    for (let d = 1950; d < 2250; d += speedMs * dt) {
      const p = pacing.at(d)
      const rider = lane(p)
      const wantCam = lane(pacing.along(p, -4.5)).sub(rider)
      const wantTarget = lane(pacing.along(p, 10)).sub(rider)
      if (!cam) { cam = wantCam; target = wantTarget } else { swingToward(cam, wantCam, k); swingToward(target, wantTarget, k) }
      const at = look(cam, target)
      const off = Math.atan2(at.x - cam.x, at.z - cam.z) - Math.atan2(-cam.x, -cam.z)
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))))
    }
    return worst
  }

  // The junction turned the road back on itself in a 1.3 m bend; looking 10 m up the road turned the
  // view round the corner and the rider off the side of the screen.
  it('lost the rider off the side of the screen', () => {
    expect(offAxis(false, 12, (_, t) => t)).toBeGreaterThan(HALF_VIEW)
  })

  it.each([6, 9, 12, 15])('keeps the rider near the middle of the view at %d m/s', (speedMs) => {
    expect(offAxis(true, speedMs, (c, t) => keepInView(c, t, MAX_OFF_AXIS))).toBeLessThanOrEqual(MAX_OFF_AXIS + 1e-9)
  })
})

describe('keepInView', () => {
  const cam = new THREE.Vector3(0, 2, -4.5) // behind the rider, who faces +z

  it('looks where it was going to while the rider is near the middle', () => {
    const target = new THREE.Vector3(1, 0.9, 10)
    expect(keepInView(cam, target, 0.35)).toEqual(target)
  })

  it('turns the view back towards the rider, keeping the distance and height it looks at', () => {
    const target = new THREE.Vector3(-10, 0.9, -4.5) // round a hairpin, 90° off the rider
    const at = keepInView(cam, target, 0.35)
    expect(Math.atan2(at.x - cam.x, at.z - cam.z)).toBeCloseTo(-0.35, 6)
    expect(Math.hypot(at.x - cam.x, at.z - cam.z)).toBeCloseTo(10, 6)
    expect(at.y).toBe(0.9)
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
