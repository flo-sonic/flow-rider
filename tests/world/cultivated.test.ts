import { describe, expect, it, vi } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import type { RoutePoint } from '../../src/route/RouteBuilder'
import chianti from '../../src/route/presets/parcels/chianti.json'
import flanders from '../../src/route/presets/parcels/flanders.json'
import mosel from '../../src/route/presets/parcels/mosel.json'
import profiles from '../../src/world/environment/profiles.json'
import { routeEnvironment, styleOf } from '../../src/world/environment/Environment'
import { sceneryFor } from '../../src/world/environment/Scenery'
import { FAMILIES, footprintShape, planBuilding, type Footprint } from '../../src/world/buildings'
import { bakeGeology } from '../../src/world/geology'
import { loadLandscape, routeFingerprint } from '../../src/world/Landscape'
import { decodeParcels, loadParcels, Parcels, validParcels, type ParcelFile } from '../../src/world/parcels'
import { RoutePath, smoothRoutePoints } from '../../src/world/RoutePath'
import { roundRoadBends } from '../../src/world/roadBends'
import { TerrainField } from '../../src/world/TerrainMesh'
import { vineCell } from '../../src/world/Vineyards'

const manifests = import.meta.glob<Record<string, any>>('../../src/route/presets/scenery/*.json', { eager: true, import: 'default' })
const manifest = (id: string) => manifests[`../../src/route/presets/scenery/${id}.json`]
const route = (id: string) => PRESETS.find(p => p.id === id)!
const hashOf = (id: string) => routeFingerprint(route(id).points)

describe('staged parcels (step 13)', () => {
  const files = { mosel, flanders, chianti } as unknown as Record<string, ParcelFile>

  it('accept only the current route, with verified boundaries and illustrative rows', async () => {
    for (const [id, file] of Object.entries(files)) {
      const hash = await hashOf(id)
      expect(validParcels(file, id, hash)).toBe(true)
      expect(file.confidence).toEqual({ type: 'verified', boundaries: 'verified', rows: 'illustrative' })
      expect(file.source).toContain('OpenStreetMap')
      expect(validParcels(file, id, 'stale')).toBe(false)
      expect(validParcels(file, 'import', hash)).toBe(false)
      const [first, ...rest] = file.parcels
      for (const broken of [[first[0], 'hops', ...first.slice(2)], [first[0], first[1], 1800, ...first.slice(3)], ['x1', ...first.slice(1)]]) {
        expect(validParcels({ ...file, parcels: [broken, ...rest] }, id, hash)).toBe(false)
      }
    }
    expect(new Set(files.flanders.parcels.map(p => p[1]))).toEqual(new Set(['field', 'orchard']))
  })

  it('load only with a current fingerprint and otherwise leave the generic landscape', async () => {
    const points = route('mosel').points
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await loadParcels('mosel', 'stale', points)).toBeUndefined()
      expect(warn).toHaveBeenCalled()
    } finally { warn.mockRestore() }
    expect(await loadParcels('richmond-park', await hashOf('richmond-park'), route('richmond-park').points)).toBeUndefined()
    const staged = (await loadParcels('mosel', await hashOf('mosel'), points))!
    expect(staged.parcels.list).toHaveLength(mosel.parcels.length)
    expect(typeof staged.relief).toBe('string')
  })

  it('find the containing parcel and its distance to the boundary, holes excluded', () => {
    // Rings in micro-degrees: the first corner, then deltas.
    const square = (lat: number, lon: number, side: number) => [lat, lon, side, 0, 0, side, -side, 0]
    // A 1000 µdeg vineyard with a 200 µdeg hole, and a field to the north.
    const file = {
      version: 1, routeId: 't', routeHash: 'h', source: 's', osmBase: 'b', retrieved: 'r',
      confidence: { type: 'verified', boundaries: 'verified', rows: 'illustrative' },
      parcels: [
        ['w1', 'vineyard', 0, 160, square(40_000_000, 7_000_000, 1000), square(40_000_400, 7_000_400, 200)],
        ['w2', 'field', 900, 75, square(40_002_000, 7_000_000, 1000)],
      ],
    } as unknown as ParcelFile
    expect(validParcels(file, 't', 'h')).toBe(true)
    const points = [{ lat: 40.001, lon: 7.0005, x: 0, z: 0, elevationM: 0, distanceFromStartM: 0 }] as RoutePoint[]
    const parcels = new Parcels(decodeParcels(file, points))
    const [vines, field] = parcels.list
    expect(vines.rings).toHaveLength(2)
    expect(field.ux).toBeCloseTo(0, 9)
    const [x0, z0, x1, z1] = vines.box
    const inside = parcels.at(x0 + 10, (z0 + z1) / 2)!
    expect(inside.parcel).toBe(vines)
    expect(inside.edge).toBeCloseTo(10, 1)
    const hole = vines.rings[1]
    const hx = hole.reduce((a, p) => a + p.x, 0) / hole.length, hz = hole.reduce((a, p) => a + p.z, 0) / hole.length
    expect(parcels.at(hx, hz)).toBeNull()
    expect(parcels.at(x1 + 3, (z0 + z1) / 2)).toBeNull()
    expect(parcels.at(x1 + 3, (z0 + z1) / 2, 5)!.edge).toBeCloseTo(-3, 1)
    expect(parcels.cultivated(x0 + 10, (z0 + z1) / 2, 5)).toBe(true)
    expect(parcels.cultivated(x0 + 2, (z0 + z1) / 2, 5)).toBe(false)
    const f = field.box
    expect(parcels.cultivated((f[0] + f[2]) / 2, (f[1] + f[3]) / 2)).toBe(false)
  })

  it('stand vines on the shared row lines, inside the headland and clear of the road', async () => {
    const { points } = route('mosel')
    const map = (await loadLandscape('mosel', points))!
    expect(map.parcels).toBeDefined()
    const path = new RoutePath(roundRoadBends(new RoutePath(smoothRoutePoints(points))))
    const field = new TerrainField(path.densify(5, 100), map)
    const at = path.points.find(p => p.distanceFromStartM >= 4500)!
    let pieces = 0
    for (let i = Math.floor(at.x / 40) - 2; i <= Math.floor(at.x / 40) + 2; i++)
      for (let j = Math.floor(-at.z / 40) - 2; j <= Math.floor(-at.z / 40) + 2; j++) {
        for (const m of vineCell(i, j, map.parcels!, field, null).canopy) {
          const x = m.elements[12], z = m.elements[14]
          const hit = map.parcels!.at(x, z)!
          expect(hit.parcel.kind).toBe('vineyard')
          expect(hit.edge).toBeGreaterThanOrEqual(2.75)
          expect(field.distanceToEdge(x, z, 8)).toBeGreaterThanOrEqual(3.75)
          expect(map.water(x, z)).toBeLessThanOrEqual(0.15)
          const phase = (x * -hit.parcel.uz + z * hit.parcel.ux) / hit.parcel.spacingM - 0.5
          expect(Math.abs(phase - Math.round(phase))).toBeLessThan(1e-6)
          pieces++
        }
      }
    expect(pieces).toBeGreaterThan(200)
  })
})

describe('regional switches (steps 13 and 14)', () => {
  it('load the staged manifests and refuse switches a route has no data for', async () => {
    const pass = ['road', 'verge', 'lighting', 'streaming']
    const expected: Record<string, string[]> = {
      chianti: ['parcels', 'families'], 'richmond-park': ['parkland', 'families'], 'mont-ventoux': ['geology', ...pass],
      tourmalet: ['geology', 'families', ...pass], 'sa-calobra': ['geology', 'families', ...pass], 'alpe-dhuez': ['walls', ...pass], zoncolan: ['walls', ...pass],
      mosel: ['road', 'setts', 'parcels', 'water', 'families'], flanders: ['setts', 'parcels', 'families'],
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      for (const [id, on] of Object.entries(expected)) {
        const hash = await hashOf(id), length = route(id).distanceM
        const scenery = sceneryFor(id, hash, length)!
        expect(Object.entries(scenery.features).filter(([, v]) => v === true).map(([k]) => k).sort()).toEqual([...on].sort())
        expect(sceneryFor(id, 'stale', length)).toBeUndefined()
        const input = manifest(id)
        const foreign = id === 'zoncolan' || id === 'alpe-dhuez' ? 'parcels' : 'walls'
        expect(sceneryFor(id, hash, length, { ...input, features: { ...input.features, [foreign]: true } })).toBeUndefined()
      }
      const input = manifest('chianti'), length = route('chianti').distanceM
      for (const extra of [{ village: true }, { setts: true }, { parcels: 1 }]) {
        expect(sceneryFor('chianti', input.routeHash, length, { ...input, features: { ...input.features, ...extra } })).toBeUndefined()
      }
      expect(sceneryFor('chianti', input.routeHash, length, { ...input, roads: [{ from: 0, to: 'end', kind: 'pass', paint: 'none', shoulder: 'grass' }] })).toBeUndefined()
    } finally { warn.mockRestore() }
  })
})

describe('regional treatments (step 14)', () => {
  it('keeps Stelvio geology and separates the gorge from the shared Mediterranean bake inputs', () => {
    expect(styleOf(routeEnvironment('stelvio')).geology).toEqual({ bakeFrom: 1650, exposedFrom: 1760, exposedFull: 2450, screeLine: 2150 })
    expect(routeEnvironment('sa-calobra')!.style).toBe('gorge')
    expect(routeEnvironment('chianti')!.style).toBe('mediterranean')
    const { geology: g1, ...gorge } = profiles.styles.gorge
    const { geology: g2, ...mediterranean } = profiles.styles.mediterranean
    expect(mediterranean.mountainPass).toBe(false)
    expect(gorge).toEqual({ ...mediterranean, mountainPass: true })
    expect(g1.exposedFull).toBeLessThan(700)
    expect(styleOf(routeEnvironment('mont-ventoux')).geology.exposedFull).toBeLessThan(1910)
    const heights = Int16Array.from({ length: 9 }, (_, i) => (i === 4 ? 1200 : 900) + i * 40)
    expect(bakeGeology(heights, 3, 3, 10)[4]).toBe(128)
    expect(bakeGeology(heights, 3, 3, 10, 1000)[4]).not.toBe(128)
  })

  it('varies houses within a family by seed, the same on every reload, and keeps sites plain', () => {
    const fp = (tag: string, seed: number): Footprint => ({
      tag, levels: 2, heightM: 0, roof: '', lat: 0, lon: 0, seed,
      ring: [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 8 }, { x: 0, z: 8 }],
    })
    const shape = footprintShape(fp('house', 1).ring)
    for (const [id, family] of Object.entries(FAMILIES)) {
      const plans = Array.from({ length: 60 }, (_, seed) => planBuilding(fp('house', seed * 7919), shape, 'lowlands', false, family))
      expect(new Set(plans.map(p => p.wall)).size).toBe(3)
      expect(new Set(plans.map(p => p.roofColor)).size).toBe(2)
      expect(plans.every(p => family.facades.includes(p.facade!))).toBe(true)
      expect(planBuilding(fp('house', 42), shape, 'lowlands', false, family)).toEqual(planBuilding(fp('house', 42), shape, 'lowlands', false, family))
      for (const tag of ['industrial', 'warehouse', 'sports_hall', 'grandstand']) {
        const plan = planBuilding(fp(tag, 5), shape, 'lowlands', false, family)
        expect(plan.plain, id + ' ' + tag).toBe(true)
        expect(plan.facade).toBeUndefined()
      }
      expect(planBuilding(fp('church', 5), shape, 'lowlands', false, family).facade).toBeUndefined()
    }
    // Without the switch the original palettes are untouched.
    expect(planBuilding(fp('house', 42), shape, 'lowlands').facade).toBeUndefined()
  })
})
