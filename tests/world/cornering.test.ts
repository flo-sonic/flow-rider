import * as THREE from 'three'
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildRoute } from '../../src/route/RouteBuilder'
import { Cornering } from '../../src/world/cornering'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Rides the whole route at a steady speed and 60 fps; returns the worst rates and road misalignment. */
function ride(id: string, speedMs: number) {
  const path = new RoutePath(smoothRoutePoints(buildRoute(JSON.parse(fs.readFileSync(`src/route/presets/${id}.json`, 'utf8')).points)))
  const pos = new THREE.Vector3()
  const tan = new THREE.Vector3()
  const c = new Cornering(path)
  c.reset(0)
  const dt = 1 / 60
  let yaw = c.heading
  let lean = 0
  let maxYawRate = 0
  let maxLeanRate = 0
  let maxLean = 0
  let offSum = 0
  const n = Math.floor(path.length / (speedMs * dt))
  for (let i = 1; i < n; i++) {
    const d = i * speedMs * dt
    c.step(dt, d, speedMs)
    maxYawRate = Math.max(maxYawRate, Math.abs(c.heading - yaw) / dt)
    maxLeanRate = Math.max(maxLeanRate, Math.abs(c.lean - lean) / dt)
    maxLean = Math.max(maxLean, Math.abs(c.lean))
    yaw = c.heading
    lean = c.lean
    path.sample(d, pos, tan)
    offSum += Math.abs(wrap(c.heading - Math.atan2(tan.x, tan.z)))
  }
  return { maxYawRate, maxLeanRate, maxLean, meanOff: offSum / n }
}

describe('cornering at 54 km/h', () => {
  // Snapping to the road's heading spun the bike at 6 rad/s through Stelvio's hairpins.
  it('turns through Stelvio hairpins without whipping round', () => {
    const r = ride('stelvio', 15)
    expect(r.maxYawRate).toBeLessThan(4.5)
    expect(r.maxLeanRate).toBeLessThan(1.6)
  })

  // A U-turn on a single route point used to spin the bike at 38 rad/s.
  it('spreads Richmond Park’s U-turn over several frames', () => {
    expect(ride('richmond-park', 15).maxYawRate).toBeLessThan(10)
  })

  it.each(['stelvio', 'sa-calobra', 'flanders'])('stays on the road’s heading and below 35° of lean on %s', (id) => {
    const r = ride(id, 15)
    expect(r.meanOff).toBeLessThan(0.01) // rad, averaged over the ride
    expect(r.maxLean).toBeLessThan(0.6)
  })
})

describe('bike pitch', () => {
  const flanders = buildRoute(JSON.parse(fs.readFileSync('src/route/presets/flanders.json', 'utf8')).points)
  const c = new Cornering(new RoutePath(smoothRoutePoints(flanders)))

  // The bike stayed level on every ramp, so it never sat on a 10 % road like it was 10 %.
  it('tilts the bike by the gradient the HUD shows on the Flemish Ardennes climbs', () => {
    let steepest = 0
    for (let i = 2; i < flanders.length - 3; i++) {
      // Mid-segment, inside a stretch of even gradient (the HUD's gradient is per segment).
      const g = flanders[i].gradientPercent
      if (Math.abs(flanders[i - 1].gradientPercent - g) > 0.5 || Math.abs(flanders[i + 1].gradientPercent - g) > 0.5) continue
      const d = (flanders[i].distanceFromStartM + flanders[i + 1].distanceFromStartM) / 2
      expect(Math.tan(c.pitchAt(d)) * 100).toBeCloseTo(g, 0)
      steepest = Math.max(steepest, g)
    }
    expect(steepest).toBeGreaterThan(10)
  })
})
