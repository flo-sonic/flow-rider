import { afterEach, describe, expect, it, vi } from 'vitest'
import { bakeBuildings, buildingQueries, RADIUS_M, type OverpassBuilding } from '../../src/world/osmBuildings'
import { decodeBuildings, loadBuildings } from '../../src/world/buildings'
import { buildRoute } from '../../src/route/RouteBuilder'
import { importedEnvironment } from '../../src/world/environment/Environment'

// A 3 km road north from 46.0° N 7.0° E, every 10 m.
const route = buildRoute(Array.from({ length: 300 }, (_, i) => ({ lat: 46 + i * 0.00009, lon: 7, elevationM: 600 })))

/** A closed w × d m rectangle (in degrees) with its south-west corner at (lat, lon). */
function box(id: number, lat: number, lon: number, w = 10, d = 8, tags: Record<string, string> = { building: 'house' }): OverpassBuilding {
  const dLat = d / 111195, dLon = w / (111195 * Math.cos(lat * Math.PI / 180))
  const ring = [[lat, lon], [lat, lon + dLon], [lat + dLat, lon + dLon], [lat + dLat, lon], [lat, lon]]
  return { type: 'way', id, tags, geometry: ring.map(([la, lo]) => ({ lat: la, lon: lo })) }
}

describe('buildings along imported routes', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps standing buildings, as the preset bake does, once each', () => {
    const house = box(1, 46.001, 7.0002)
    const file = bakeBuildings(route, [
      house, house, // in two stretches' answers
      box(2, 46.002, 7.0002, 12, 9, { building: 'barn', 'building:levels': '2', height: '7,5 m', 'roof:shape': 'gabled' }),
      box(3, 46.003, 7.0002, 10, 8, { building: 'ruins' }),
      box(4, 46.004, 7.0002, 10, 8, { building: 'yes', location: 'underground' }),
      box(5, 46.005, 7.0002, 10, 8, { building: 'yes', layer: '-1' }),
      box(6, 46.006, 7.0002, 2, 2), // a 4 m² shed is below the cut-off
    ])
    expect(file.source).toMatch(/OpenStreetMap/)
    expect(file.buildings.map(b => b.slice(0, 4))).toEqual([['house', 0, 0, ''], ['barn', 2, 75, 'gabled']])
    // Four corners (the closing node dropped), first absolute in micro-degrees, the rest as steps.
    const [footprint] = decodeBuildings(file, route)
    expect(footprint.ring).toHaveLength(4)
    expect(footprint.lat).toBeCloseTo(46.001, 6)
    const xs = footprint.ring.map(p => p.x), zs = footprint.ring.map(p => p.z)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10, 0)
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(8, 0)
  })

  it('asks for long routes in stretches that overlap at their ends', () => {
    expect(buildingQueries(route)).toHaveLength(1)
    const long = Array.from({ length: 4000 }, (_, i) => ({ lat: 46 + i * 0.00009, lon: 7 }))
    const queries = buildingQueries(long)
    expect(queries).toHaveLength(3)
    for (const q of queries) expect(q).toMatch(new RegExp(`^\\[out:json\\]\\[timeout:90\\];way\\["building"\\]\\(around:${RADIUS_M},[-0-9.,]+\\);out tags geom;$`))
    const last = (q: string) => q.match(/([-0-9.]+,[-0-9.]+)\);out/)![1]
    const first = (q: string) => q.match(/around:\d+,([-0-9.]+,[-0-9.]+)/)![1]
    expect(first(queries[1])).toBe(last(queries[0]))
    expect(last(queries[2])).toBe('46.359910,7.000000')
  })

  it('loads an imported route’s buildings from OpenStreetMap, and rides on without them when that fails', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ elements: [box(1, 46.001, 7.0002)] })))
    vi.stubGlobal('fetch', fetch)
    const file = await loadBuildings('gpx-test.gpx-300', route)
    expect(file?.buildings).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/overpass/)

    // Every server busy, twice: no buildings, but the ride isn't held up.
    const busy = vi.fn(async () => new Response('<html>busy</html>', { status: 200 }))
    vi.stubGlobal('fetch', busy)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await loadBuildings('gpx-test.gpx-300', route)).toBeNull()
    expect(busy).toHaveBeenCalledTimes(6)
  }, 30000)

  it('starts the ride without buildings that take too long', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const started = Date.now()
    expect(await loadBuildings('gpx-slow.gpx-300', route, 50)).toBeNull()
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('keeps the presets’ baked buildings offline', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect((await loadBuildings('stelvio', route))?.buildings.length).toBeGreaterThan(100)
    expect(await loadBuildings(undefined, route)).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('builds imported routes in their region’s tradition', () => {
    const at = (lat: number, lon: number, top: number) => importedEnvironment([{ lat, lon, elevationM: top }]).architecture
    expect(at(51.44, -0.27, 50)).toBe('english')
    expect(at(45.06, 6.07, 1850)).toBe('french-alpine')
    expect(at(42.9, 0.14, 2100)).toBe('alpine') // Pyrenees: stone and slate
    expect(at(47.0, 4.8, 400)).toBe('continental') // Burgundy, not Flemish brick
    expect(at(50.8, 3.6, 110)).toBe('lowlands')
    expect(at(39.8, 2.8, 700)).toBe('mediterranean')
  })
})
