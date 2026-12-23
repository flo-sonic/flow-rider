import { describe, expect, it } from 'vitest'
import { haversineM } from '../../src/route/RouteBuilder'
import { PRESETS } from '../../src/route/presets'
import { surfaceAt } from '../../src/world/RoadMesh'

const flanders = PRESETS.find((p) => p.id === 'flanders')!

/** Surface of a preset where it passes closest to (lat, lon). */
const surfaceNear = (lat: number, lon: number, route = flanders) => {
  const p = route.points.reduce((a, b) => (haversineM(b, { lat, lon }) < haversineM(a, { lat, lon }) ? b : a))
  return surfaceAt(route.surfaces, p.distanceFromStartM)
}

const cobbledM = (id: string) =>
  PRESETS.find((p) => p.id === id)!.surfaces.filter((r) => r.surface === 'cobbles').reduce((s, r) => s + r.toM - r.fromM, 0)

describe('preset road surfaces (OpenStreetMap)', () => {
  it('cobbles the Flemish bergs', () => {
    expect(surfaceNear(50.7823, 3.5465)).toBe('cobbles') // Paterberg
    expect(surfaceNear(50.8115, 3.5770)).toBe('cobbles') // Koppenberg
    expect(surfaceNear(50.7800, 3.5254)).toBe('cobbles') // Oude Kwaremont, through Kwaremont village
    expect(surfaceNear(50.78949, 3.52419)).toBe('asphalt') // foot of the Oude Kwaremont
    expect(cobbledM('flanders')).toBeGreaterThan(1500)
    expect(cobbledM('flanders')).toBeLessThan(2500)
  })

  it('has the concrete slabs off the Paterberg', () => {
    expect(flanders.surfaces.some((r) => r.surface === 'concrete')).toBe(true)
  })

  it('keeps every Flanders sector at its original start and end metres', () => {
    const bounds = [[102,184], [321,358], [358,444], [450,488], [843,900]]
    expect(flanders.surfaces.map(s => [s.fromM, s.toM])).toEqual(
      bounds.map(pair => pair.map(i => flanders.points[i].distanceFromStartM)))
  })

  it('maps the Roubaix pavé, the Karussell concrete and the Mosel village paving', () => {
    const roubaix = PRESETS.find((p) => p.id === 'paris-roubaix')!
    const ring = PRESETS.find((p) => p.id === 'nurburgring')!
    const mosel = PRESETS.find((p) => p.id === 'mosel')!
    expect(surfaceAt(roubaix.surfaces, 200)).toBe('cobbles') // Carrefour de l’Arbre
    expect(surfaceAt(roubaix.surfaces, 2200)).toBe('cobbles') // Gruson
    expect(surfaceAt(roubaix.surfaces, 8900)).toBe('cobbles') // Hem
    expect(surfaceAt(ring.surfaces, 16860)).toBe('concrete') // Karussell
    expect(surfaceAt(mosel.surfaces, 31000)).toBe('cobbles')
    expect(surfaceAt(mosel.surfaces, 6000)).toBe('asphalt')
  })

  it('runs are ordered and inside the route', () => {
    for (const route of PRESETS) {
      let last = 0
      for (const r of route.surfaces) {
        expect(r.fromM).toBeGreaterThanOrEqual(last)
        expect(r.toM).toBeGreaterThan(r.fromM)
        last = r.toM
      }
      expect(last).toBeLessThanOrEqual(route.distanceM)
    }
  })
})

describe('surfaceAt', () => {
  const runs = [{ fromM: 100, toM: 200, surface: 'cobbles' as const }]
  it('is asphalt outside the runs', () => {
    expect(surfaceAt(runs, 99)).toBe('asphalt')
    expect(surfaceAt(runs, 100)).toBe('cobbles')
    expect(surfaceAt(runs, 199)).toBe('cobbles')
    expect(surfaceAt(runs, 200)).toBe('asphalt')
    expect(surfaceAt([], 150)).toBe('asphalt')
  })
})
