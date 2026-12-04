import * as THREE from 'three'
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildRoute, type RoutePoint } from '../../src/route/RouteBuilder'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { TerrainField } from '../../src/world/TerrainMesh'

/** Route distances of the `n` sharpest corners (heading change over ±20 m). */
function sharpestCorners(points: RoutePoint[], n: number): number[] {
  const turns: [number, number][] = []
  for (let i = 2; i < points.length - 2; i++) {
    const a = Math.atan2(points[i].z - points[i - 2].z, points[i].x - points[i - 2].x)
    const b = Math.atan2(points[i + 2].z - points[i].z, points[i + 2].x - points[i].x)
    turns.push([Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))), points[i].distanceFromStartM])
  }
  return turns.sort((p, q) => q[0] - p[0]).slice(0, n).map(([, d]) => d)
}

describe.each(['alpe-dhuez', 'mont-ventoux', 'stelvio'])('terrain under the road on %s', (id) => {
  const raw = buildRoute(JSON.parse(fs.readFileSync(`src/route/presets/${id}.json`, 'utf8')).points)
  const points = smoothRoutePoints(raw)
  const path = new RoutePath(points)
  const field = new TerrainField(path.densify(5)) // as WorldScene does

  it('never rises above the road surface or verge in the sharpest hairpins', () => {
    const pos = new THREE.Vector3()
    const tan = new THREE.Vector3()
    let worst = -Infinity
    for (const centre of sharpestCorners(raw, 8)) {
      for (let d = centre - 40; d <= centre + 40; d += 1) {
        path.sample(d, pos, tan)
        const l = Math.hypot(tan.x, tan.z)
        for (const off of [-4.5, -3.5, 0, 3.5, 4.5]) {
          const above = field.heightAt(pos.x - (tan.z / l) * off, pos.z + (tan.x / l) * off) - pos.y
          worst = Math.max(worst, above)
        }
      }
    }
    expect(worst).toBeLessThan(0)
  })
})
