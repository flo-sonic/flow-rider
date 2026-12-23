import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildRoute } from '../../src/route/RouteBuilder'
import { buildBuildings } from '../../src/world/BuildingMesh'
import {
  BuildingIndex, type BuildingFile, type Footprint, decodeBuildings, footprintShape, paddockPlan, planBuilding, regionAt, styleAt,
} from '../../src/world/buildings'
import { TerrainField } from '../../src/world/TerrainMesh'

// A straight 1 km road east along 45° N, flat at 500 m.
const route = buildRoute(Array.from({ length: 101 }, (_, i) => ({ lat: 45, lon: 6 + i * 0.000127, elevationM: 500 })))

/** A building file entry for a rectangle `w` × `d` m whose south-west corner is `east` m along and `north` m off the road. */
function rect(east: number, north: number, w: number, d: number, tag = 'yes'): (string | number)[] {
  const dLat = (m: number) => Math.round((m / 111195) * 1e6)
  const dLon = (m: number) => Math.round((m / (111195 * Math.cos((45 * Math.PI) / 180))) * 1e6)
  return [tag, 0, 0, '', 45e6 + dLat(north), 6e6 + dLon(east), 0, dLon(w), dLat(d), 0, 0, -dLon(w)]
}

describe('building footprints', () => {
  it('lands where OpenStreetMap puts it, in the route frame (three.js z = -north)', () => {
    const [fp] = decodeBuildings({ source: '', buildings: [rect(100, 20, 10, 8)] }, route)
    const x0 = route[0].x // the route's frame is centred on its middle
    expect(fp.ring[0].x - x0).toBeCloseTo(100, 0)
    expect(fp.ring[0].z).toBeCloseTo(-20, 0)
    expect(fp.ring[2].x - x0).toBeCloseTo(110, 0)
    expect(fp.ring[2].z).toBeCloseTo(-28, 0)
  })

  it('measures a rotated rectangle: its box, long axis and area', () => {
    const a = Math.PI / 6
    const corner = (u: number, v: number) => ({ x: u * Math.cos(a) - v * Math.sin(a), z: u * Math.sin(a) + v * Math.cos(a) })
    const s = footprintShape([corner(0, 0), corner(12, 0), corner(12, 7), corner(0, 7)])
    expect(s.area).toBeCloseTo(84, 6)
    expect(s.halfLong).toBeCloseTo(6, 6)
    expect(s.halfShort).toBeCloseTo(3.5, 6)
    expect(s.rectangularity).toBeCloseTo(1, 6)
    expect(Math.abs(s.axis.x * Math.cos(a) + s.axis.z * Math.sin(a))).toBeCloseTo(1, 6)
  })

  it('knows an L shape is no rectangle', () => {
    const s = footprintShape([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 4 }, { x: 4, z: 4 }, { x: 4, z: 10 }, { x: 0, z: 10 }])
    expect(s.rectangularity).toBeCloseTo(64 / 100, 6)
  })
})

describe('regional styles', () => {
  it.each([
    [51.45, -0.27, 'english'], // Richmond Park
    [50.8, 3.6, 'lowlands'], // Flanders
    [51.65, 3.7, 'lowlands'], // Oosterschelde
    [43.5, 11.3, 'mediterranean'], // Chianti
    [44.17, 5.28, 'mediterranean'], // Bédoin, Ventoux
    [42.9, 0.1, 'alpine'], // Tourmalet
    [45.1, 6.05, 'continental'], // Alpe d'Huez, in the valley
  ])('%f, %f → %s', (lat, lon, region) => expect(regionAt(lat, lon)).toBe(region))

  it('builds chalets in the mountains, but not in Flanders', () => {
    expect(styleAt('continental', 1800)).toBe('alpine')
    expect(styleAt('continental', 300)).toBe('continental')
    expect(styleAt('mediterranean', 1400)).toBe('alpine')
    expect(styleAt('mediterranean', 500)).toBe('mediterranean')
    expect(styleAt('lowlands', 3000)).toBe('lowlands')
  })
})

describe('what a footprint is', () => {
  const fp = (tag: string, w: number, d: number, extra: Partial<Footprint> = {}): [Footprint, ReturnType<typeof footprintShape>] => {
    const ring = [{ x: 0, z: 0 }, { x: w, z: 0 }, { x: w, z: d }, { x: 0, z: d }]
    return [{ tag, levels: 0, heightM: 0, roof: '', lat: 0, lon: 0, ring, seed: 42, ...extra }, footprintShape(ring)]
  }

  it('a 10 × 8 m house: one to three floors, a pitched roof, windows', () => {
    const plan = planBuilding(...fp('yes', 10, 8), 'continental')
    expect(plan.kind).toBe('house')
    expect(plan.levels).toBeGreaterThanOrEqual(1)
    expect(plan.levels).toBeLessThanOrEqual(3)
    expect(plan.roof).not.toBe('flat')
    expect(plan.windows).toBe(true)
  })

  it('a garden shed: low, no windows', () => {
    const plan = planBuilding(...fp('yes', 4, 3), 'english')
    expect(plan.kind).toBe('small')
    expect(plan.wallM).toBeLessThan(3)
    expect(plan.windows).toBe(false)
  })

  it('a church: steeper than the houses around it', () => {
    const church = planBuilding(...fp('church', 25, 12), 'continental')
    const house = planBuilding(...fp('house', 10, 8), 'continental')
    expect(church.kind).toBe('church')
    expect(church.pitch).toBeGreaterThan(house.pitch)
  })

  it('takes mapped levels and roof shape', () => {
    const plan = planBuilding(...fp('apartments', 30, 14, { levels: 6, roof: 'flat' }), 'alpine')
    expect(plan.levels).toBe(6)
    expect(plan.roof).toBe('flat')
    expect(plan.wallM).toBeGreaterThan(17)
  })

  it('builds Flemish houses low: mostly one storey under the roof, never three', () => {
    const levels = Array.from({ length: 200 }, (_, seed) => planBuilding(...fp('house', 12, 9, { seed }), 'lowlands').levels)
    expect(Math.max(...levels)).toBeLessThanOrEqual(2)
    expect(levels.filter((n) => n === 1).length).toBeGreaterThan(100)
    // A farm complex stays low too, unless mapped as flats.
    expect(planBuilding(...fp('yes', 30, 20), 'lowlands').levels).toBeLessThanOrEqual(2)
    expect(planBuilding(...fp('apartments', 30, 20), 'lowlands').levels).toBeGreaterThanOrEqual(3)
  })

  it('is the same every ride (seeded by the building)', () => {
    expect(planBuilding(...fp('yes', 10, 8), 'mediterranean')).toEqual(planBuilding(...fp('yes', 10, 8), 'mediterranean'))
  })

  it('builds the circuit grounds flat-roofed and light, never as farmhouses', () => {
    for (let seed = 0; seed < 40; seed++) {
      const [footprint, shape] = fp('yes', 16, 10, { seed })
      const plan = paddockPlan(footprint, planBuilding(footprint, shape, 'lowlands'))
      expect(plan).toMatchObject({ kind: 'large', roof: 'flat', upper: null, windows: true })
      expect(new THREE.Color(plan.wall).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l).toBeGreaterThan(0.8)
    }
    const [shed, shape] = fp('yes', 4, 3)
    expect(paddockPlan(shed, planBuilding(shed, shape, 'lowlands'))).toMatchObject({ kind: 'small', levels: 1, windows: false })
  })
})

describe('keeping trees out of houses', () => {
  const index = new BuildingIndex([[{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 8 }, { x: 0, z: 8 }]])

  it('blocks inside and near a footprint, not beyond', () => {
    expect(index.blocked(5, 4)).toBe(true)
    expect(index.blocked(11, 4)).toBe(false)
    expect(index.blocked(11, 4, 1.5)).toBe(true)
    expect(index.blocked(13, 4, 1.5)).toBe(false)
    expect(index.blocked(-30, 40, 1.5)).toBe(false)
  })
})

describe('building the village', () => {
  const field = new TerrainField(route)
  const file: BuildingFile = {
    source: '',
    buildings: [
      rect(200, 15, 10, 8), // beside the road: built
      rect(400, -4, 10, 8), // across the road: dropped
      rect(600, -25, 12, 9, 'church'),
    ],
  }
  const built = buildBuildings(decodeBuildings(file, route), field, 'continental')

  it('builds what stands beside the road and drops what stands on it', () => {
    expect(built.count).toBe(2)
    const x0 = route[0].x
    expect(built.index.blocked(x0 + 205, -19)).toBe(true) // three.js z = -north
    expect(built.index.blocked(x0 + 405, 0)).toBe(false)
  })

  it('stands the buildings on the ground, as tall as a house', () => {
    const box = new THREE.Box3()
    for (const chunk of built.group.children) box.expandByObject(chunk)
    expect(box.min.y).toBeLessThan(500)
    expect(box.min.y).toBeGreaterThan(498)
    expect(box.max.y).toBeGreaterThan(503)
    expect(box.max.y).toBeLessThan(530)
  })

  it('keeps unmapped routes plain: no surface patterns or dressing', () => {
    for (const chunk of built.group.children) {
      expect((chunk as THREE.Mesh).geometry.getAttribute('surface')).toBeUndefined()
    }
  })
})


describe('finished roofs', () => {
  it.each(['lowlands', 'alpine'] as const)('closes an irregular flat roof and gives it a visible edge in %s', (region) => {
    // An L-shaped house used to have only a zero-thickness lid at wall height.
    const x = route[0].x + 200
    const ring = [[0, 0], [12, 0], [12, 4], [4, 4], [4, 12], [0, 12]]
      .map(([dx, dz]) => ({ x: x + dx, z: -30 - dz }))
    const fp: Footprint = { tag: 'house', levels: 2, heightM: 0, roof: 'flat', lat: 45, lon: 6, ring, seed: 42 }
    const shape = footprintShape(ring)
    const plan = planBuilding(fp, shape, region)
    const field = new TerrainField(route)
    const ground = ring.reduce((sum, p) => sum + field.surfaceAt(p.x, p.z), 0) / ring.length
    const eave = ground + plan.wallM
    const built = buildBuildings([fp], field, region)
    expect(built.count).toBe(1)
    built.group.updateMatrixWorld(true)
    for (const [dx, dz] of [[2, 2], [10, 2], [2, 10]]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x + dx, eave + 10, -30 - dz), new THREE.Vector3(0, -1, 0))
      const hits = ray.intersectObjects(built.group.children)
      expect(hits.length).toBeGreaterThan(0)
      expect(hits[0].point.y).toBeCloseTo(eave + 0.22, 3)
      expect(hits[0].face!.normal.y).toBeGreaterThan(0.99)
    }
    const bounds = new THREE.Box3().setFromObject(built.group)
    expect(bounds.max.y).toBeCloseTo(eave + 0.47, 3)
    const notch = new THREE.Raycaster(new THREE.Vector3(x + 9, eave + 10, -39), new THREE.Vector3(0, -1, 0))
    expect(notch.intersectObjects(built.group.children)).toHaveLength(0)
  })
})
