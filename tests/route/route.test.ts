import { beforeEach, describe, expect, it } from 'vitest'
import { interpolateMissing } from '../../src/route/ElevationSource'
import { parseOverpass } from '../../src/route/OSMFetcher'
import {
  buildRoute,
  cumulativeGain,
  gainAt,
  haversineM,
  resampleWaypoints,
  sampleRoute,
  smoothElevation,
  type Waypoint,
} from '../../src/route/RouteBuilder'
import { RouteStore } from '../../src/route/RouteStore'

/** A straight route due north: 1e-4 deg latitude ~ 11.1 m per step. */
const straightNorth = (n: number, elev: (i: number) => number): Waypoint[] =>
  Array.from({ length: n }, (_, i) => ({ lat: 45 + i * 1e-4, lon: 6, elevationM: elev(i) }))

describe('RouteBuilder', () => {
  it('measures known distances (1 deg latitude ~ 111,195 m)', () => {
    expect(haversineM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111195, -1)
    const r = buildRoute([{ lat: 45, lon: 6, elevationM: 0 }, { lat: 46, lon: 6, elevationM: 0 }])
    // The plan quotes 111,139 m; the mean-radius haversine gives 111,195 m (0.05 % apart).
    expect(Math.abs(r[1].distanceFromStartM - 111139) / 111139).toBeLessThan(0.001)
  })

  it('10 m rise over 100 m = 10 %', () => {
    // steady 1.11 m per 11.1 m step = 10 %
    const step = haversineM({ lat: 45, lon: 6 }, { lat: 45.0001, lon: 6 })
    const r = buildRoute(straightNorth(20, (i) => i * step * 0.1))
    for (const p of r.slice(2, -3)) expect(p.gradientPercent).toBeCloseTo(10, 5)
  })

  it('gives a lap one height where its finish meets its start', () => {
    // 4 x 10 points round a ~110 m square, back to the start; the elevation data disagrees by 0.8 m there.
    const side = (k: number) => Array.from({ length: 10 }, (_, i) => [[i, 0], [10, i], [10 - i, 10], [0, 10 - i]][k])
    const lap: Waypoint[] = [0, 1, 2, 3].flatMap(side).concat([[0, 0]])
      .map(([n, e], i, all) => ({ lat: 45 + n * 1e-4, lon: 6 + e * 1.4e-4, elevationM: 13.7 + (0.8 * i) / (all.length - 1) }))
    const r = buildRoute(lap)
    expect(r[r.length - 1].elevationM).toBe(r[0].elevationM)
    // An open route keeps its own ends.
    const open = buildRoute(straightNorth(20, (i) => i))
    expect(open[open.length - 1].elevationM - open[0].elevationM).toBeGreaterThan(15)
  })

  it('smoothing cuts a spike by >= 50 %', () => {
    const raw = [100, 100, 100, 100, 120, 100, 100, 100, 100]
    const smoothed = smoothElevation(raw)
    expect(smoothed[4] - 100).toBeLessThanOrEqual(10)
  })

  it('projects to local metres anchored at the midpoint', () => {
    const r = buildRoute(straightNorth(11, () => 0))
    expect(r[5].x).toBeCloseTo(0)
    expect(r[5].z).toBeCloseTo(0)
    expect(r[10].z).toBeCloseTo(r[10].distanceFromStartM - r[5].distanceFromStartM, 3)
  })

  it('samples interpolated positions', () => {
    const r = buildRoute(straightNorth(3, (i) => i * 10))
    const s = sampleRoute(r, r[1].distanceFromStartM / 2)
    expect(s.index).toBe(0)
    expect(s.z).toBeCloseTo((r[0].z + r[1].z) / 2)
  })

  it('resamples to even spacing', () => {
    const wp = [{ lat: 45, lon: 6, elevationM: 0 }, { lat: 45.001, lon: 6, elevationM: 100 }] // ~111 m
    const out = resampleWaypoints(wp, 10)
    expect(out.length).toBe(13) // 0, 10, ... 110, end
    expect(haversineM(out[0], out[1])).toBeCloseTo(10, 1)
    expect(out[1].elevationM).toBeCloseTo(9, 0)
  })
})

describe('RouteStore', () => {
  beforeEach(() => RouteStore.getState().load(buildRoute(straightNorth(10, (i) => (i < 5 ? i * 2 : 10))), 'test'))

  it('starts a preview at the selected gradient without crediting the skipped distance', () => {
    const { points, load, advance } = RouteStore.getState()
    const start = points[6].distanceFromStartM
    load(points, 'preview', {}, start)
    expect(RouteStore.getState().currentIndex).toBe(6)
    expect(RouteStore.getState().currentGradient()).toBe(points[6].gradientPercent)
    advance(1)
    expect(RouteStore.getState()).toMatchObject({ currentDistanceM: start + 1, totalDistanceM: 1, lap: 0 })
    load(points, 'normal')
    expect(RouteStore.getState()).toMatchObject({ currentDistanceM: 0, totalDistanceM: 0, currentIndex: 0 })
  })

  it('advances index and distance', () => {
    const s = RouteStore.getState()
    const p = s.points
    s.advance(p[3].distanceFromStartM + 1)
    expect(RouteStore.getState().currentIndex).toBe(3)
    expect(RouteStore.getState().currentGradient()).toBe(p[3].gradientPercent)
  })

  it('looks ahead by speed * seconds', () => {
    const s = RouteStore.getState()
    const p = s.points
    expect(s.lookAheadGradient(5, (p[7].distanceFromStartM + 1) / 5)).toBe(p[7].gradientPercent)
  })

  it('starts again at the bottom past the top, counting laps and total distance', () => {
    const s = RouteStore.getState()
    const end = s.points[s.points.length - 1].distanceFromStartM
    s.advance(end - 5)
    s.advance(10)
    let r = RouteStore.getState()
    expect(r.lap).toBe(1)
    expect(r.currentDistanceM).toBeCloseTo(5, 6)
    expect(r.currentIndex).toBe(0)
    expect(r.totalDistanceM).toBeCloseTo(end + 5, 6)
    r.advance(2 * end)
    r = RouteStore.getState()
    expect(r.lap).toBe(3)
    expect(r.currentDistanceM).toBeCloseTo(5, 6)
    expect(r.totalDistanceM).toBeCloseTo(3 * end + 5, 6)
  })

  it('looks ahead across the top into the next lap', () => {
    const s = RouteStore.getState()
    const p = s.points
    const end = p[p.length - 1].distanceFromStartM
    s.advance(end - 1)
    expect(RouteStore.getState().lookAheadGradient(1, p[1].distanceFromStartM + 2)).toBe(p[1].gradientPercent)
  })
})

describe('OSM parsing', () => {
  it('orders relation ways and flips reversed ones', () => {
    const json = {
      elements: [{
        type: 'relation' as const,
        members: [
          { type: 'way', geometry: [{ lat: 1, lon: 1 }, { lat: 0, lon: 0 }] }, // reversed first way
          { type: 'way', geometry: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] },
          { type: 'way', geometry: [{ lat: 3, lon: 3 }, { lat: 2, lon: 2 }] }, // reversed
        ],
      }],
    }
    expect(parseOverpass(json).map((w) => w.lat)).toEqual([0, 1, 2, 3])
  })
})

describe('Elevation fallback', () => {
  it('interpolates between known endpoints', () => {
    const out = interpolateMissing([{ lat: 0, lon: 0, elevationM: 100 }, { lat: 0, lon: 0 }, { lat: 0, lon: 0, elevationM: 200 }])
    expect(out[1].elevationM).toBe(150)
  })
  it('falls back to flat 0 m', () => {
    expect(interpolateMissing([{ lat: 0, lon: 0 }]).map((w) => w.elevationM)).toEqual([0])
  })
})

describe('climbing done along the route', () => {
  const pts = (elevations: number[]) =>
    elevations.map((elevationM, i) => ({ distanceFromStartM: i * 100, elevationM, gradientPercent: 0, lat: 0, lon: 0, x: 0, z: 0 }))

  it('counts only the rises, up to each point and in between', () => {
    const points = pts([100, 110, 105, 125])
    const cum = cumulativeGain(points)
    expect(cum).toEqual([0, 10, 10, 30])
    expect(gainAt(points, cum, 50)).toBeCloseTo(5) // halfway up the first rise
    expect(gainAt(points, cum, 150)).toBeCloseTo(10) // descending gains nothing
    expect(gainAt(points, cum, 300)).toBeCloseTo(30)
  })
})
