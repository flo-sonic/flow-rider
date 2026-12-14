import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import alpe from '../../src/route/presets/landscape/alpe-dhuez.json'
import flanders from '../../src/route/presets/landscape/flanders.json'
import { Landscape, routeFingerprint } from '../../src/world/Landscape'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { TerrainField } from '../../src/world/TerrainMesh'
import { findHairpins } from '../../src/world/roadside'

for (const [id, file] of [['alpe-dhuez', alpe], ['flanders', flanders]] as const) describe(id, () => {
  const route = PRESETS.find(p => p.id === id)!
  it('uses the exact stored route profile and preserves heights and stations after bend treatment', async () => {
    expect(file.routeHash).toBe(await routeFingerprint(route.points))
    const path = new RoutePath(smoothRoutePoints(route.points))
    const rendered = id === 'alpe-dhuez' ? new RoutePath(roundRoadBends(path)) : path
    if (id === 'alpe-dhuez') {
      const anchors = path.densify(2.5)
      rendered.points.forEach((p, i) => {
        expect(p.distanceFromStartM).toBe(anchors[i].distanceFromStartM)
        expect(p.elevationM).toBe(anchors[i].elevationM)
      })
    }
    expect(rendered.length).toBeCloseTo(path.length, 6)
    const p = new THREE.Vector3(), q = new THREE.Vector3()
    for (let d = 0; d < path.length; d += 11) {
      path.sample(d, p, new THREE.Vector3()); rendered.sample(d, q, new THREE.Vector3())
      expect(q.y).toBeCloseTo(p.y, 2)
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(12)
    }
    if (id === 'alpe-dhuez') expect(findHairpins(route.points, 21).filter(bend => bend.number > 0).map(bend => bend.number)).toEqual(Array.from({ length: 21 }, (_, i) => 21 - i))
    else expect(route.surfaces.map(s => s.surface)).toEqual(['cobbles', 'cobbles', 'concrete', 'concrete', 'cobbles'])
  })
  it('keeps terrain below the centre and both road edges over the complete route', async () => {
    const map = await Landscape.decode({ ...file, reliefBounds: file.reliefBounds as [number, number, number, number], hairpinLabel: file.hairpinLabel ?? undefined }, id)
    const original = new RoutePath(smoothRoutePoints(route.points))
    const path = id === 'alpe-dhuez' ? new RoutePath(roundRoadBends(original)) : original
    const field = new TerrainField(path.densify(5, 100), map)
    const p = new THREE.Vector3(), t = new THREE.Vector3()
    let worst = -Infinity, where = 0
    for (let d = 0; d < path.length; d += 1.25) {
      path.sample(d, p, t)
      const length = Math.hypot(t.x, t.z)
      for (const off of [-3.5, 0, 3.5]) {
        const delta = field.surfaceAt(p.x - t.z * off / length, p.z + t.x * off / length) - p.y
        if (delta > worst) { worst = delta; where = d }
      }
    }
    expect(worst, `terrain over asphalt at ${where} m`).toBeLessThan(0)
    if (id === 'flanders') {
      let crop = 0
      for (let d = 0; d < path.length; d += 100) {
        path.sample(d, p, new THREE.Vector3()); crop = Math.max(crop, map.cropland(p.x + 40, p.z))
      }
      expect(crop).toBeGreaterThan(0.5)
    }
  }, 30000)
})
