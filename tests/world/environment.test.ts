import { describe, expect, it } from 'vitest'
import { environmentStyle, importedEnvironment, roadHalfWidth, routeEnvironment, styleOf } from '../../src/world/environment/Environment'
import { PRESETS } from '../../src/route/presets'
import { routeFingerprint, loadLandscape, hasLandscape } from '../../src/world/Landscape'
import hashes from './route-hashes.json'

describe('regional environment migration', () => {
  it('maps every preset route and supplies valid climate ranges', async () => {
    for (const route of PRESETS) {
      const config = routeEnvironment(route.id)!
      expect(config).toBeDefined()
      expect(config.enabled).toBe(true)
      const style = environmentStyle(route.id)
      for (const [low, high] of [[style.snowStart, style.snowFull], [style.bareStart, style.bareFull], [style.fractureStart, style.fractureFull]]) expect(high).toBeGreaterThan(low)
      expect(await routeFingerprint(route.points)).toBe((hashes as Record<string, string>)[route.id])
    }
  })
  it.each(PRESETS.filter(route => routeEnvironment(route.id)?.enabled))(
    'loads the shared terrain, vegetation and atmosphere for $id', async route => {
      const map = await loadLandscape(route.id, route.points)
      expect(map?.environment.features).toMatchObject({
        terrain: true, vegetation: true, atmosphere: true, road: true, buildings: true,
      })
      map?.disposeRelief()
    },
  )
  it('loads the Richmond geographical package and retains a continuous measured lap', async () => {
    const route = PRESETS.find(p => p.id === 'richmond-park')!
    expect(hasLandscape(route.id)).toBe(true)
    const map = (await loadLandscape(route.id, route.points))!
    expect(map).toBeDefined()
    expect(map.environment.style).toBe('english')
    const first = route.points[0], last = route.points.at(-1)!
    expect(last.x).toBeCloseTo(first.x, 6)
    expect(last.z).toBeCloseTo(first.z, 6)
    expect(last.elevationM).toBe(first.elevationM)
    for (let i = 0; i < route.points.length; i += 40) {
      const p = route.points[i]
      expect(Number.isFinite(map.elevation(p.x, -p.z))).toBe(true)
      expect(map.forest(p.x, -p.z)).toBeGreaterThanOrEqual(0)
      expect(map.forest(p.x, -p.z)).toBeLessThanOrEqual(1)
      expect(p.elevationM).toBeLessThan(map.style.broadleafBelow)
    }
    map.disposeRelief()
  })
  it('rejects a route with matching midpoint but altered geometry before loading', async () => {
    const route = PRESETS.find(p => p.id === 'stelvio')!
    const changed = route.points.map((p, i) => i === 0 ? { ...p, lat: p.lat + 0.01 } : p)
    expect(await loadLandscape('stelvio', changed)).toBeUndefined()
    expect(await routeFingerprint(changed)).not.toBe(await routeFingerprint(route.points))
  })
  it('keeps lowlands and Mediterranean worlds snow free at their route elevations', () => {
    for (const id of ['flanders', 'richmond-park', 'oosterschelde', 'chianti', 'sa-calobra', 'mont-ventoux']) {
      expect(environmentStyle(id).snowStart).toBeGreaterThan(9000)
    }
    expect(environmentStyle('flanders').broadleafBelow).toBeGreaterThan(8000)
  })
  it('keeps individual mountain palettes and tree limits out of neighbouring routes and imports', () => {
    const imported = styleOf(importedEnvironment([{ lat: 44.17, lon: 5.28, elevationM: 1885 }]))
    const ventoux = environmentStyle('mont-ventoux')
    expect(ventoux.treeline).toBeLessThan(ventoux.bareFull)
    expect(ventoux.bareFull).toBeLessThan(imported.bareFull)
    expect(ventoux.stone).not.toEqual(imported.stone)
    expect(environmentStyle('zoncolan').broadleafBelow).toBeLessThan(environmentStyle('stelvio').broadleafBelow)
    expect(environmentStyle('tourmalet').treeline).toBeLessThan(2100)
  })

  it('narrows the Flemish cobbled climbs and tapers smoothly, leaving other roads at 7 m', () => {
    const flanders = routeEnvironment('flanders')
    for (const id of ['stelvio', 'alpe-dhuez', 'tourmalet']) expect(roadHalfWidth(routeEnvironment(id), 5000)).toBe(3.5)
    expect(roadHalfWidth(routeEnvironment('zoncolan'), 5000)).toBe(2.25)
    expect(roadHalfWidth({ ...flanders!, features: { ...flanders!.features, road: false } }, 8700)).toBe(3.5)
    expect(roadHalfWidth(flanders, 8700)).toBeCloseTo(1.7, 6) // Koppenberg
    expect(roadHalfWidth(flanders, 6000)).toBeCloseTo(2.75, 6)
    expect(roadHalfWidth(flanders, 3572)).toBeCloseTo(1.75, 6) // Paterberg meets the concrete
    let previous = roadHalfWidth(flanders, 0)
    for (let d = 1; d < 9000; d++) {
      const half = roadHalfWidth(flanders, d)
      expect(Math.abs(half - previous)).toBeLessThan(0.11) // no step at interval ends
      previous = half
    }
  })
})
