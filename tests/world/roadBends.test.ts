import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { ROAD_HALF_WIDTH } from '../../src/world/RoadMesh'
import { roadHalfWidth, routeEnvironment } from '../../src/world/environment/Environment'
import { roundRoadBends } from '../../src/world/roadBends'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'

type XZ = { x: number; z: number; distanceFromStartM: number }

/** Tightest bend radius on the line (over ±5 m), and where. */
function tightest(line: XZ[]) {
  let min = Infinity
  let at = 0
  for (let i = 2; i < line.length - 2; i++) {
    const [a, b, c] = [line[i - 2], line[i], line[i + 2]]
    const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x)), Math.cos(Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x))))
    const r = (Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) / 2 / (turn || 1e-9)
    if (r < min) { min = r; at = b.distanceFromStartM }
  }
  return { r: min, at }
}

/** Closest two stretches of road more than 30 m apart along it (a lap's finish and start are one road). */
function closestLegs(line: XZ[]) {
  const length = line[line.length - 1].distanceFromStartM
  const lap = Math.hypot(line[0].x - line[line.length - 1].x, line[0].z - line[line.length - 1].z) < 1
  let min = Infinity
  let at = ''
  for (let i = 0; i < line.length; i += 2) for (let j = i + 12; j < line.length; j += 2) {
    const along = line[j].distanceFromStartM - line[i].distanceFromStartM
    if (lap && length - along < 30) continue
    const gap = Math.hypot(line[i].x - line[j].x, line[i].z - line[j].z)
    if (gap < min) { min = gap; at = `${line[i].distanceFromStartM.toFixed(0)} m / ${line[j].distanceFromStartM.toFixed(0)} m` }
  }
  return { gap: min, at }
}

const richmond = PRESETS.find((p) => p.id === 'richmond-park')!
const smooth = (id: string) => new RoutePath(smoothRoutePoints(PRESETS.find((p) => p.id === id)!.points))

describe('road bends', () => {
  // Richmond Park turns back on itself at a junction ~2 km in: a 1.3 m bend with the two legs 8 m
  // apart, so the 7 m road folded its inside edge over itself and drew one leg over the other.
  it('was folded and overlapping at Richmond Park’s first sharp corner', () => {
    const line = smooth('richmond-park').densify(2.5)
    expect(tightest(line).r).toBeLessThan(ROAD_HALF_WIDTH)
    expect(closestLegs(line).gap).toBeLessThan(2 * ROAD_HALF_WIDTH + 2)
  })

  it.each(PRESETS.map((p) => p.id))('draws %s without a folded bend or one road over another', (id) => {
    const line = roundRoadBends(smooth(id))
    const bend = tightest(line)
    expect(bend.r, `bend at ${bend.at.toFixed(0)} m`).toBeGreaterThan(roadHalfWidth(routeEnvironment(id), bend.at) + 1)
    const legs = closestLegs(line)
    expect(legs.gap, `legs at ${legs.at}`).toBeGreaterThan(2 * ROAD_HALF_WIDTH + 2)
  })

  it('leaves a lap’s finish running into its start', () => {
    const path = smooth('richmond-park')
    const before = path.densify(2.5)
    const after = roundRoadBends(path)
    for (const i of [1, 4, after.length - 5, after.length - 2]) {
      expect(Math.hypot(after[i].x - before[i].x, after[i].z - before[i].z)).toBeLessThan(0.01)
    }
    expect(after[0]).toMatchObject({ x: richmond.points[0].x, z: richmond.points[0].z })
  })
})
