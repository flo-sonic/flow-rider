import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import buildings from '../../src/route/presets/buildings/oosterschelde.json'
import { buildBuildings, disposeBuildings } from '../../src/world/BuildingMesh'
import { decodeBuildings, footprintShape, type BuildingFile } from '../../src/world/buildings'
import { loadLandscape } from '../../src/world/Landscape'
import { TerrainField } from '../../src/world/TerrainMesh'

// Real geometry in Node, without a browser canvas.
vi.mock('../../src/world/surfaceTextures', () => ({
  openings: () => new THREE.Texture(),
  buildingSurfaces: () => new THREE.Texture(),
}))

describe('buildings in the water', () => {
  it('stands the Oosterscheldekering machine houses on piers, out of the sea', async () => {
    const route = PRESETS.find((p) => p.id === 'oosterschelde')!
    const map = (await loadLandscape(route.id, route.points))!
    const field = new TerrainField(route.points, map)
    const footprints = decodeBuildings(buildings as BuildingFile, route.points)
    const wet = footprints.map((fp) => footprintShape(fp.ring)).filter((s) => map.water(s.centre.x, s.centre.z) > 0.5)
    expect(wet.length).toBeGreaterThan(20)
    const built = buildBuildings(footprints, field, map.architecture)
    expect(built.count).toBe(footprints.length) // none dropped
    built.group.updateMatrixWorld(true)
    const down = new THREE.Vector3(0, -1, 0)
    for (const s of wet) {
      expect(built.index.blocked(s.centre.x, s.centre.z)).toBe(true)
      // Just past the end wall: the pier's deck, well above the water.
      const x = s.centre.x + s.axis.x * (s.halfLong + 0.65), z = s.centre.z + s.axis.z * (s.halfLong + 0.65)
      const hit = new THREE.Raycaster(new THREE.Vector3(x, 100, z), down).intersectObjects(built.group.children)[0]
      expect(hit).toBeDefined()
      expect(hit.point.y).toBeGreaterThan(field.surfaceAt(x, z) + 1.2)
      expect(hit.face!.normal.y).toBeGreaterThan(0.99)
    }
    for (const g of built.gardens) {
      const c = g.ring.reduce((a, p) => ({ x: a.x + p.x / g.ring.length, z: a.z + p.z / g.ring.length }), { x: 0, z: 0 })
      expect(map.water(c.x, c.z)).toBeLessThan(0.5)
    }
    disposeBuildings(built.group)
  }, 30000)
})
