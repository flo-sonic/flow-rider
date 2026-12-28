import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { PRESETS } from '../../src/route/presets'
import type { RoutePoint } from '../../src/route/RouteBuilder'
import { loadLandscape } from '../../src/world/Landscape'
import { Forest } from '../../src/world/Forest'
import { TerrainField } from '../../src/world/TerrainMesh'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { Wind } from '../../src/world/sway'
import { fieldBorders, regionFor, sward } from '../../src/world/regional'
import { buildSkylineMesh, hazeUniforms } from '../../src/world/SkylineMesh'
import { skylineBounds } from '../../src/world/skyline'
import { waterShader } from '../../src/world/water'
import { racingLine } from '../../src/world/trackWear'

describe('regional scenery', () => {
  it('only enables local planting on validated regional presets', async () => {
    expect(regionFor('import')).toBeUndefined()
    expect(regionFor('toString')).toBeUndefined()
    const palettes = new Set<number>()
    for (const { id, points } of PRESETS) {
      const map = (await loadLandscape(id, points))!
      expect(map.region).toBe(map.mountainPass ? undefined : id)
      if (map.region) {
        expect(sward(map.region).height).toBeGreaterThan(0)
        palettes.add(map.style.meadowColour)
        const hilly = ['chianti','mosel','nurburgring'].includes(id)
        expect(map.east[49] - map.east[48]).toBe(hilly ? 60 : 90)
        map.scenery = undefined
        expect(map.region).toBeUndefined()
        expect(fieldBorders(points, map)).toEqual([])
      }
      map.disposeRelief()
    }
    expect(palettes.size).toBe(7)
  })

  it.each(['chianti', 'paris-roubaix', 'flanders', 'oosterschelde'])('keeps %s rows deterministic and outside blocked areas', async id => {
    const route = PRESETS.find(p => p.id === id)!
    const map = (await loadLandscape(id, route.points))!
    const points = roundRoadBends(new RoutePath(smoothRoutePoints(route.points)))
    const field = new TerrainField(new RoutePath(points).densify(5, 100), map)
    const borders = fieldBorders(points, map)
    expect(borders.length).toBeGreaterThan(50)
    expect(fieldBorders(points, map).slice(0, 40)).toEqual(borders.slice(0, 40))
    const forest = new Forest(points, field, map, new Wind())
    const camera = new THREE.PerspectiveCamera()
    camera.rotation.x = -Math.PI / 2
    const blocked = (x: number, z: number) => Math.floor((x + z) / 50) % 4 === 0
    forest.setBuildings(blocked)
    // Only check generated field borders, not wild trees or garden foliage.
    const key = (x: number, z: number) => Math.fround(x) + ',' + Math.fround(z)
    const locations = new Map(borders.map(p => [key(p.x,p.z), p]))
    const observed = new Set<string>()
    for (const m of [180, 2000, 4200, 8000, route.distanceM - 1100, ...(id === 'chianti' ? [18500] : [])]) {
      forest.update(m, camera, Infinity)
      for (const mesh of forest.group.children) {
        if (!(mesh instanceof THREE.InstancedMesh) || !['spruce','broadleaf','scrub'].includes(mesh.name)) continue
        for (let i = 0; i < mesh.count; i++) {
          const pos = mesh.instanceMatrix.array
          const k = key(pos[16*i+12], pos[16*i+14])
          const p = locations.get(k)
          if (!p) continue
          observed.add(k)
          expect(blocked(p.x,p.z)).toBe(false)
          expect(map.water(p.x,p.z)).toBeLessThanOrEqual(.12)
          expect(field.distanceToEdge(p.x,p.z,16)).toBeGreaterThanOrEqual(p.margin + .48)
          expect(map.parcels?.at(p.x,p.z)?.edge ?? 0).toBeLessThanOrEqual(1)
        }
      }
    }
    expect(observed.size).toBeGreaterThan(0)
    forest.dispose()
    map.disposeRelief()
  })

  it('retains the Mosel ridge heights and shares wave timing across the tile transition', async () => {
    const { points } = PRESETS.find(p => p.id === 'mosel')!
    const map = (await loadLandscape('mosel', points))!
    const sky = buildSkylineMesh({ ...skylineBounds(points), heights: new Int16Array() }, points, hazeUniforms(), map)
    const block = sky.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
    const pos = block.geometry.attributes.position
    const cols = map.east.length
    // Ridge samples run north to south, while the mesh begins at the south.
    // Lowering the whole corridor by 38 m left a bright gap at 23 km.
    let maxError = 0
    for (let i = 0; i < pos.count; i++) {
      const row = map.south.length - 1 - Math.floor(i / cols)
      const h = map.ridges[row * cols + i % cols]
      if (h >= 10) maxError = Math.max(maxError, Math.abs(pos.getY(i) - h))
    }
    expect(maxError).toBe(0)
    const shader = () => ({ ...THREE.ShaderLib.lambert, uniforms: {} }) as THREE.WebGLProgramParametersWithUniforms
    const far = shader(), near = shader()
    block.material.onBeforeCompile(far, {} as THREE.WebGLRenderer)
    waterShader(near, true, map)
    expect(far.uniforms.waveTime).toBe(map.waveTime)
    expect(near.uniforms.waveTime).toBe(map.waveTime)
    expect(far.uniforms.estuary.value).toBe(0)
    sky.traverse(mesh => { if (mesh instanceof THREE.Mesh) mesh.geometry.dispose() })
    block.material.dispose()
    map.disposeRelief()
  })

  it('keeps both wheel paths on the circuit through opposite bends', () => {
    const row = (m: number, z: number): RoutePoint => ({
      x: m, z, distanceFromStartM: m, elevationM: 0, gradientPercent: 0, lat: 0, lon: 0,
    })
    for (const z of [-20, 0, 20]) {
      const offset = racingLine([row(0,0), row(18,z), row(36,0)], 18, 0, 1, 4.5)
      expect(Math.sign(offset)).toBe(Math.sign(z))
      expect(Math.abs(offset) + .81).toBeLessThan(4.5)
    }
  })
})
