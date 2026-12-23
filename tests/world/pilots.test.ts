import { fitVenueHeight } from '../../src/world/venues/layout'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import alpe from '../../src/route/presets/landscape/alpe-dhuez.json'
import flanders from '../../src/route/presets/landscape/flanders.json'
import { Landscape, loadLandscape, routeFingerprint } from '../../src/world/Landscape'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { TerrainField } from '../../src/world/TerrainMesh'
import { findHairpins } from '../../src/world/roadside'

for (const [id, file] of [['alpe-dhuez', alpe], ['flanders', flanders]] as const) describe(id, () => {
  const route = PRESETS.find(p => p.id === id)!
  it('uses the exact stored route profile and preserves heights and stations after bend treatment', async () => {
    expect(file.routeHash).toBe(await routeFingerprint(route.points))
    const path = new RoutePath(smoothRoutePoints(route.points))
    const rendered = new RoutePath(roundRoadBends(path))
    const anchors = path.densify(2.5)
    rendered.points.forEach((p, i) => {
      expect(p.distanceFromStartM).toBe(anchors[i].distanceFromStartM)
      expect(p.elevationM).toBe(anchors[i].elevationM)
    })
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
    const path = new RoutePath(roundRoadBends(original))
    const field = new TerrainField(path.densify(5, 100), map)
    const p = new THREE.Vector3(), t = new THREE.Vector3()
    let worst = -Infinity, where = 0
    for (let d = 0; d < path.length; d += 1.25) {
      path.sample(d, p, t)
      const length = Math.hypot(t.x, t.z)
      const half = map.roadHalfWidth(d)
      for (const off of new Set([-3.5, -half, 0, half, 3.5])) {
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

// The rest of the presets: mapped ground stays under the asphalt, and the coast's sea lies at sea level.
const worlds = import.meta.glob<Parameters<typeof Landscape.decode>[0]>('../../src/route/presets/landscape/*.json', { import: 'default', eager: true })
for (const id of ['zoncolan', 'tourmalet', 'mont-ventoux', 'chianti', 'sa-calobra', 'oosterschelde', 'mosel', 'paris-roubaix']) describe(id, () => {
  it('keeps terrain below the centre and both road edges, and the sea flat at sea level', async () => {
    const route = PRESETS.find(p => p.id === id)!
    const file = worlds[`../../src/route/presets/landscape/${id}.json`]
    expect(file.routeHash).toBe(await routeFingerprint(route.points))
    const map = (await loadLandscape(id, route.points))!
    const points = roundRoadBends(new RoutePath(smoothRoutePoints(route.points)))
    fitVenueHeight(points, map.scenery?.features)
    const path = new RoutePath(points)
    const field = new TerrainField(path.densify(5, 100), map)
    const p = new THREE.Vector3(), t = new THREE.Vector3()
    let worst = -Infinity, where = 0
    for (let d = 0; d < path.length; d += 1.25) {
      path.sample(d, p, t)
      const length = Math.hypot(t.x, t.z), half = map.roadHalfWidth(d)
      for (const off of [-half, 0, half]) {
        const delta = field.surfaceAt(p.x - t.z * off / length, p.z + t.x * off / length) - p.y
        if (delta > worst) { worst = delta; where = d }
      }
    }
    expect(worst, `terrain over asphalt at ${where} m`).toBeLessThan(0)
    if (id === 'sa-calobra' || id === 'oosterschelde') {
      // Out at sea, well clear of the road: open water, level at 0 m.
      let sea = 0
      for (let x = file.x; x < file.x + file.cols * file.step; x += 240) for (let z = file.z; z < file.z + file.rows * file.step; z += 240) {
        if (map.water(x, z) < 0.99 || map.elevation(x, z) >= 10 || field.distanceToRoad(x, z, 60) < 60) continue
        expect(field.heightAt(x, z)).toBeCloseTo(0, 6)
        sea++
      }
      expect(sea).toBeGreaterThan(50)
    }
  }, 60000)
})
