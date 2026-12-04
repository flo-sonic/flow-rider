import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildRoute, type Waypoint } from '../../src/route/RouteBuilder'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'

// A switchback: 200 m north, a hairpin squeezed into a single 10 m step east, 200 m south.
function hairpin(): Waypoint[] {
  const pts: Waypoint[] = []
  const dLat = 10 / 111_320 // ~10 m
  const dLon = 10 / (111_320 * Math.cos((45 * Math.PI) / 180))
  for (let i = 0; i <= 20; i++) pts.push({ lat: 45 + i * dLat, lon: 6, elevationM: 1000 + i })
  for (let i = 20; i >= 0; i--) pts.push({ lat: 45 + i * dLat, lon: 6 + 1.5 * dLon, elevationM: 1041 - i })
  return pts
}

const heading = (t: THREE.Vector3) => Math.atan2(t.x, -t.z)
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

describe('smoothRoutePoints', () => {
  it('keeps distance, elevation and the end points, and only moves points a few metres', () => {
    const raw = buildRoute(hairpin())
    const smooth = smoothRoutePoints(raw)
    expect(smooth.map((p) => p.distanceFromStartM)).toEqual(raw.map((p) => p.distanceFromStartM))
    expect(smooth.map((p) => p.elevationM)).toEqual(raw.map((p) => p.elevationM))
    expect(smooth[0]).toMatchObject({ x: raw[0].x, z: raw[0].z })
    const moved = smooth.map((p, i) => Math.hypot(p.x - raw[i].x, p.z - raw[i].z))
    expect(Math.max(...moved)).toBeLessThan(7) // the apex of a 180° one-step hairpin moves most
    expect(Math.max(...moved.slice(0, 15))).toBeLessThan(0.01) // straights stay put
    // The two legs of the switchback are not pulled towards each other.
    for (let i = 0; i < 18; i++) {
      const up = smooth[i]
      const down = smooth[smooth.length - 1 - i]
      expect(Math.abs(down.x - up.x)).toBeGreaterThan(14)
    }
  })
})

describe('RoutePath', () => {
  const points = smoothRoutePoints(buildRoute(hairpin()))
  const path = new RoutePath(points)
  const pos = new THREE.Vector3()
  const tan = new THREE.Vector3()

  it('passes through every route point', () => {
    for (const p of points) {
      path.sample(p.distanceFromStartM, pos, tan)
      expect(pos.distanceTo(new THREE.Vector3(p.x, p.elevationM, -p.z))).toBeLessThan(1e-6)
    }
  })

  it('has no heading jump at the points (unlike the polyline)', () => {
    let worst = 0
    for (const p of points.slice(1, -1)) {
      path.sample(p.distanceFromStartM - 0.01, pos, tan)
      const before = heading(tan)
      path.sample(p.distanceFromStartM + 0.01, pos, tan)
      worst = Math.max(worst, angleDiff(before, heading(tan)))
    }
    expect(worst).toBeLessThan(0.01) // rad
  })

  it('turns the hairpin gradually: no more than ~30° per metre', () => {
    let worst = 0
    path.sample(0, pos, tan)
    let prev = heading(tan)
    for (let d = 0.5; d < path.length; d += 0.5) {
      path.sample(d, pos, tan)
      worst = Math.max(worst, angleDiff(prev, heading(tan)) / 0.5)
      prev = heading(tan)
    }
    expect(worst).toBeLessThan((30 * Math.PI) / 180)
  })

  it('continues straight beyond the ends', () => {
    path.sample(-5, pos, tan)
    const p0 = points[0]
    expect(pos.distanceTo(new THREE.Vector3(p0.x, p0.elevationM, -p0.z))).toBeCloseTo(Math.hypot(tan.x, tan.y, tan.z) * 5, 6)
  })

  it('densifies to evenly spaced points covering the whole route', () => {
    const dense = path.densify(2.5)
    expect(dense[0].distanceFromStartM).toBe(0)
    expect(dense[dense.length - 1].distanceFromStartM).toBe(path.length)
    for (let i = 1; i < dense.length; i++) {
      const step = Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z)
      expect(step).toBeLessThan(3.2)
    }
  })
})
