import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import mosel from '../../src/route/presets/scenery/mosel.json'
import { loadLandscape } from '../../src/world/Landscape'
import { roadHalfWidth, routeEnvironment } from '../../src/world/environment/Environment'
import { roadSection, sceneryFor } from '../../src/world/environment/Scenery'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { ROAD_STEP_M, roundRoadBends } from '../../src/world/roadBends'
import { buildRoadMesh, surfaceAt } from '../../src/world/RoadMesh'
import { buildRoadside, disposeRoadside } from '../../src/world/RoadsideMesh'
import { TerrainField } from '../../src/world/TerrainMesh'
import { settTextures } from '../../src/world/setts'

vi.mock('../../src/world/surfaceTextures', () => ({
  passAsphalt: () => new THREE.Texture(),
  masonry: () => new THREE.Texture(),
  groundGrain: () => new THREE.Texture(),
  shoulder: () => new THREE.Texture(),
}))

describe('Mosel road transfer', () => {
  const route = PRESETS.find(p => p.id === 'mosel')!

  it('uses the curated classes, with both town sections tied to the baked run boundaries', async () => {
    const map = (await loadLandscape(route.id, route.points))!
    const style = map.scenery!
    expect([180, 600, 8200, 23000, 26200, 31000, 31100].map(d => roadSection(style, d)?.kind))
      .toEqual(['public','public','path','path','town','town','public'])
    expect([180, 600, 8200, 23000, 26200, 31000, 31100].map(d => map.roadHalfWidth(d) * 2))
      .toEqual([6, 4.5, 3, 3, 3, 3.5, 6])
    const town = style.roads.filter(r => r.kind === 'town')
    expect(town).toHaveLength(2)
    route.surfaces.forEach((s,i) => {
      expect(town[i].from).toBeCloseTo(s.fromM, 3)
      expect(town[i].to).toBeCloseTo(s.toM, 3)
    })
    for (const section of style.roads) {
      for (let d = section.from - 10; d < section.from + 10; d += 0.25) {
        expect(Math.abs(map.roadHalfWidth(d + 0.25) - map.roadHalfWidth(d))).toBeLessThan(0.04)
      }
    }
    expect(roadHalfWidth(routeEnvironment('mosel'), 180)).toBe(1.5)
    expect(map.roadHalfWidth(route.distanceM + 50)).toBe(3)
  })

  it('rejects gaps, stale data and paint on a path without promoting another lowland route', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const first = mosel.roads[0]
      for (const changes of [{ from: 2 }, { widthM: NaN }, { paint: 'dashed' }]) {
        const roads = [{ ...first, ...changes }, ...mosel.roads.slice(1)]
        expect(sceneryFor('mosel', mosel.routeHash, route.distanceM, { ...mosel, roads })).toBeUndefined()
      }
      expect(sceneryFor('mosel', 'stale', route.distanceM)).toBeUndefined()
      for (const id of ['oosterschelde', 'import']) {
        expect(sceneryFor(id, mosel.routeHash, route.distanceM, { ...mosel, id })).toBeUndefined()
      }
    } finally { warn.mockRestore() }
  })

  it('keeps rails and posts outside the lane on both sides of each taper', async () => {
    const map = (await loadLandscape(route.id, route.points))!
    const path = new RoutePath(roundRoadBends(new RoutePath(smoothRoutePoints(route.points))))
    const field = new TerrainField(path.densify(5, 100), map)
    const tapers = map.scenery!.roads.filter((r,i,rows) => i && rows[i-1].widthM !== r.widthM)
    const rails = buildRoadside(path, tapers.flatMap(r => ([-1, 1] as const).map(side => ({
      fromM: r.from - 10, toM: r.from + 10, side, kind: 'rail' as const,
    }))), [], [], field)
    let gap = Infinity
    rails.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return
      const p = mesh.geometry.attributes.position
      for (let i = 0; i < p.count; i++) gap = Math.min(gap, field.distanceToEdge(p.getX(i), p.getZ(i), 12))
    })
    disposeRoadside(rails)
    expect(Number.isFinite(gap)).toBe(true)
    expect(gap).toBeGreaterThan(0)
  })
})

describe.each(['mosel', 'flanders', 'paris-roubaix'] as const)('%s road ribbon', id => {
  it('keeps the metric UVs, actual material boundaries and unmarked lanes through every chunk', async () => {
    const route = PRESETS.find(p => p.id === id)!
    const map = (await loadLandscape(id, route.points))!
    const path = new RoutePath(roundRoadBends(new RoutePath(smoothRoutePoints(route.points))))
    const field = new TerrainField(path.densify(5, 100), map)
    // Only the concrete tile needs a canvas. Exercise real sett data.
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
      fillRect() {}, getImageData: () => ({ data: new Uint8ClampedArray(256 * 512 * 4) }), putImageData() {},
    }) }) })
    try {
      const road = buildRoadMesh(path.densify(ROAD_STEP_M, 100), route.surfaces, 1, field)
      expect(road.userData.settChunks).toBeGreaterThan(0)
      const bounds = new Set<number>()
      let worstScale = 0, wrong = 0, unmarked = 0, marked = 0
      for (const chunk of road.children) {
        const mesh = chunk.children[0] as THREE.Mesh
        const { attributes: { uv, marking, position }, groups, index } = mesh.geometry
        for (let i = 0; i < uv.count; i += 3) {
          const d = uv.getY(i) * 8
          const width = Math.hypot(position.getX(i+2)-position.getX(i), position.getZ(i+2)-position.getZ(i))
          worstScale = Math.max(worstScale, Math.abs((uv.getX(i+2) - uv.getX(i)) * 7 - width))
          if (id !== 'mosel') continue
          if (width <= 4.51 || roadSection(map.scenery!, d)?.kind === 'path') {
            if (marking.getW(i+1) || marking.getZ(i+1)) wrong++
            unmarked++
          } else if (marking.getW(i+1) === 1) marked++
        }
        for (const g of groups) {
          for (let k = g.start; k < g.start + g.count; k += 3) {
            const ds = [0,1,2].map(j => uv.getY(index!.getX(k+j)) * 8)
            const a = Math.min(...ds), b = Math.max(...ds)
            bounds.add(a)
            bounds.add(b)
            if (b <= a || ['asphalt', 'cobbles', 'concrete'][g.materialIndex!] !== surfaceAt(route.surfaces, (a+b)/2)) wrong++
          }
        }
      }
      if (id === 'mosel') {
        expect(unmarked).toBeGreaterThan(6000)
        expect(marked).toBeGreaterThan(1000)
      }
      expect(worstScale).toBeLessThan(0.002)
      expect(wrong).toBe(0)
      for (const { fromM, toM } of route.surfaces) {
        expect(bounds.has(Math.fround(fromM))).toBe(true)
        expect(bounds.has(Math.fround(toM))).toBe(true)
      }
    } finally { vi.unstubAllGlobals() }
  }, 30000)

  it('bakes repeatable, aligned, mipmapped colour and relief with distinct row spacing', () => {
    const { map, bump } = settTextures(id)
    const repeat = settTextures(id)
    const rgb = map.image.data, relief = bump.image.data
    expect(rgb.every((x,i) => x === repeat.map.image.data[i])).toBe(true)
    expect(relief.every((x,i) => x === repeat.bump.image.data[i])).toBe(true)
    for (const t of [map, bump]) {
      expect(t.generateMipmaps).toBe(true)
      expect(t.minFilter).toBe(THREE.LinearMipmapLinearFilter)
      expect(t.anisotropy).toBeGreaterThan(1)
    }
    expect(map.colorSpace).toBe(THREE.SRGBColorSpace)
    expect(bump.colorSpace).toBe(THREE.NoColorSpace)
    let rows = 0, inJoint = false, joint = 0, top = 0, low = 0, high = 0
    for (let y = 0; y < bump.image.height; y++) {
      let count = 0
      for (let x = 0; x < bump.image.width; x++) {
        const k = y * bump.image.width + x
        if (relief[k] < 30) { joint += rgb[k*4+1]; low++; count++ }
        if (relief[k] > 170) { top += rgb[k*4+1]; high++ }
      }
      const next = count > bump.image.width / 2
      if (inJoint && !next) rows++
      inJoint = next
    }
    expect(top / high - joint / low).toBeGreaterThan(25)
    expect(rows).toBe({ mosel: 62, flanders: 50, 'paris-roubaix': 44 }[id])
  })
})
