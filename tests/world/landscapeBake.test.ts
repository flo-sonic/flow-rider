import { describe, expect, it } from 'vitest'
import { buildRoute } from '../../src/route/RouteBuilder'
import { bakeLandscape, countCover, RELIEF_PX, type BakeSources } from '../../src/world/landscapeBake'
import { Landscape, routeFingerprint } from '../../src/world/Landscape'
import { importedEnvironment, importedStyle, styleOf } from '../../src/world/environment/Environment'

// Gentle synthetic hills, continuous across tiles, as a function of the global Terrarium pixel.
const ground = (px: number, py: number, zoom: number) => {
  const s = 2 ** (12 - zoom)
  return 800 + 120 * Math.sin((px * s) / 90) * Math.cos((py * s) / 70)
}
// Forest west of 6.95° E, water south of 45.88° N, meadow (30) otherwise; no tile north of 48° (sea).
const LAT_WATER = 45.88, LON_FOREST = 6.95
function sources(): BakeSources & { blocks: Set<string> } {
  const blocks = new Set<string>()
  return {
    blocks,
    terrain: async (z, x, y) => Float32Array.from({ length: 256 * 256 }, (_, i) => ground(x * 256 + (i % 256), y * 256 + Math.floor(i / 256), z)),
    landCover: async (name, col, row) => {
      blocks.add(`${name}/${col}/${row}`)
      const north = Number(name.slice(1, 3)) + 3, west = Number(name.slice(4))
      if (north > 48) return null
      return Uint8Array.from({ length: 1024 * 1024 }, (_, i) => {
        const lat = north - (row * 1024 + Math.floor(i / 1024) + 0.5) / 12000
        const lon = west + (col * 1024 + (i % 1024) + 0.5) / 12000
        return lat < LAT_WATER ? 80 : lon < LON_FOREST ? 10 : 30
      })
    },
  }
}

describe('imported route landscapes', () => {
  // About 4 km north-east from just above the water.
  const route = buildRoute(Array.from({ length: 400 }, (_, i) => ({ lat: 45.885 + i * 0.00007, lon: 6.94 + i * 0.00006, elevationM: 800 + i * 0.5 })))

  it('bakes heights, land cover and ridges that the renderer reads like a preset package', async () => {
    const env = importedEnvironment(route)
    const src = sources()
    const steps: number[] = []
    const hash = await routeFingerprint(route)
    const baked = await bakeLandscape(route, 'gpx-test', hash, styleOf(env), src, d => steps.push(d))
    expect(steps.at(-1)).toBe(1)
    expect(baked.relief.length).toBe(RELIEF_PX * RELIEF_PX * 3)
    expect(baked.raster.routeHash).toBe(hash)
    expect(baked.raster.coverCodes).toContain(80)
    const map = await Landscape.decode(baked.raster, 'gpx-test', env)
    expect(map.environment).toBe(env)
    for (const p of route.filter((_, i) => i % 50 === 0)) {
      const x = p.x, z = -p.z
      expect(Number.isFinite(map.elevation(x, z))).toBe(true)
      expect(map.elevation(x, z)).toBeGreaterThan(670)
      expect(map.elevation(x, z)).toBeLessThan(930)
      // One grid cell and the 8 m sample offsets blur the boundary.
      if (Math.abs(p.lon - LON_FOREST) > 0.0006) expect(map.forest(x, z)).toBe(p.lon < LON_FOREST ? 1 : 0)
    }
    // South of the route: the lake.
    const start = route[0]
    expect(map.water(start.x, -start.z + 1000)).toBe(1)
    expect(map.forest(start.x, -start.z + 1000)).toBe(0)
    // The ridge mesh reaches about 30 km out, with crest offsets inside its core only.
    expect(map.east.at(-1)! - map.east[0]).toBeGreaterThan(60000)
    expect(map.ridges.length).toBe(map.east.length * map.south.length)
    expect(map.offsets!.length).toBe(2 * map.ridges.length)
    for (let k = 0; k < map.offsets!.length; k++) expect(Math.abs(map.offsets![k])).toBeLessThanOrEqual(22)
    const relief = Array.from(baked.relief.subarray(0, 3))
    expect(relief.every(v => v >= 0 && v <= 255)).toBe(true)
  }, 60000)

  it('counts the open sea, where WorldCover has no tiles, as water', async () => {
    const counts = await countCover([48.5, 47.5], [7.5], 1e5, [10, 30, 80], sources())
    // channel major: [forest n, forest s, meadow n, meadow s, water n, water s]
    expect(Array.from(counts)).toEqual([0, 0, 0, 9, 9, 0])
  })

  it('draws imported routes in the style of their region', () => {
    const at = (lat: number, lon: number, top: number) => importedStyle([{ lat, lon, elevationM: top }])
    expect(at(51.44, -0.27, 50)).toBe('english') // Richmond
    expect(at(46.53, 10.45, 2750)).toBe('alpine') // Stelvio
    expect(at(45.06, 6.07, 1850)).toBe('french-alps') // Alpe d'Huez
    expect(at(42.9, 0.14, 2100)).toBe('pyrenean') // Tourmalet
    expect(at(44.17, 5.27, 1900)).toBe('limestone') // Ventoux
    expect(at(39.82, 2.8, 700)).toBe('mediterranean') // Mallorca
    expect(at(50.8, 3.6, 110)).toBe('lowlands') // Flanders
    expect(at(61.5, 8.5, 1400)).toBe('alpine') // Norwegian mountains
    expect(importedEnvironment([{ lat: 50.8, lon: 3.6, elevationM: 100 }]).features).toMatchObject({ terrain: true, vegetation: true, road: true, atmosphere: true })
  })
})
