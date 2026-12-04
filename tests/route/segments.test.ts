import { describe, expect, it } from 'vitest'
import { buildRoute, resampleWaypoints, type Waypoint } from '../../src/route/RouteBuilder'
import {
  decodePolyline, matchSegments, parseStravaTime, segmentQueryBoxes, type SegmentCandidate,
} from '../../src/route/segments'

/** Google polyline encoder (precision 5), the inverse of decodePolyline. */
function encode(path: { lat: number; lon: number }[]): string {
  let out = ''
  let pLat = 0
  let pLon = 0
  const put = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1
    while (n >= 0x20) {
      out += String.fromCharCode((0x20 | (n & 0x1f)) + 63)
      n >>= 5
    }
    out += String.fromCharCode(n + 63)
  }
  for (const p of path) {
    const lat = Math.round(p.lat * 1e5)
    const lon = Math.round(p.lon * 1e5)
    put(lat - pLat)
    put(lon - pLon)
    pLat = lat
    pLon = lon
  }
  return out
}

// A switchback: 2 km north, a 30 m hairpin east, 2 km back south. The legs run 30 m apart,
// so both ends of a segment on one leg are also close to the other leg.
const M = 1 / 111_320
const LAT0 = 45
const lonM = M / Math.cos((LAT0 * Math.PI) / 180)
const at = (northM: number, eastM: number): Waypoint => ({ lat: LAT0 + northM * M, lon: 6 + eastM * lonM, elevationM: 100 + northM * 0.05 })
const route = buildRoute(resampleWaypoints([at(0, 0), at(2000, 0), at(2000, 30), at(0, 30)], 10))

const seg = (id: number, path: Waypoint[], distanceM: number): SegmentCandidate =>
  ({ id, name: `S${id}`, distanceM, avgGrade: 5, climbCategory: 0, polyline: encode(path) })

describe('decodePolyline', () => {
  it('decodes the reference example', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
    expect(pts.map((p) => [p.lat, p.lon])).toEqual([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]])
  })
})

describe('parseStravaTime', () => {
  it('reads the formats Strava uses for KOM times', () => {
    expect(parseStravaTime('37:35')).toBe(2255)
    expect(parseStravaTime('1:02:03')).toBe(3723)
    expect(parseStravaTime('45s')).toBe(45)
    expect(parseStravaTime('')).toBeNull()
    expect(parseStravaTime(null)).toBeNull()
    expect(parseStravaTime('fast')).toBeNull()
  })
})

describe('matchSegments', () => {
  it('places a segment on the route, in metres along it', () => {
    const [m] = matchSegments(route, [seg(1, [at(500, 0), at(1000, 0), at(1500, 0)], 1000)])
    expect(m.id).toBe(1)
    expect(m.startM).toBeCloseTo(500, -1)
    expect(m.endM).toBeCloseTo(1500, -1)
  })

  it('tolerates GPS offset of the segment from the mapped road', () => {
    const [m] = matchSegments(route, [seg(1, [at(500, -15), at(1000, -20), at(1500, -12)], 1000)])
    expect(m?.startM).toBeCloseTo(500, -1)
  })

  it('finds a segment on the way back down, not on the parallel leg', () => {
    const [m] = matchSegments(route, [seg(2, [at(1500, 30), at(500, 30)], 1000)])
    // 2000 m up + 30 m hairpin + 500 m down (resampling cuts the hairpin corners by a few metres)
    expect(Math.abs(m.startM - 2530)).toBeLessThan(15)
    expect(Math.abs(m.endM - 3530)).toBeLessThan(15)
  })

  it('rejects a segment ridden the other way', () => {
    // The route runs north only; the segment runs south over the same road.
    const route1 = buildRoute(resampleWaypoints([at(0, 0), at(2000, 0)], 10))
    expect(matchSegments(route1, [seg(3, [at(1500, 0), at(500, 0)], 1000)])).toEqual([])
  })

  it('rejects a parallel road and a segment that turns off', () => {
    expect(matchSegments(route, [seg(4, [at(500, 300), at(1500, 300)], 1000)])).toEqual([])
    expect(matchSegments(route, [seg(5, [at(500, 0), at(800, 0), at(800, 400), at(500, 400), at(500, 0)], 1300)])).toEqual([])
  })

  it('rejects a segment whose length does not fit the road between its ends', () => {
    expect(matchSegments(route, [seg(6, [at(500, 0), at(1500, 0)], 2000)])).toEqual([])
  })

  it('orders matches by where they start', () => {
    const ms = matchSegments(route, [seg(7, [at(1200, 0), at(1800, 0)], 600), seg(8, [at(100, 0), at(900, 0)], 800)])
    expect(ms.map((m) => m.id)).toEqual([8, 7])
  })
})

describe('segmentQueryBoxes', () => {
  it('covers the whole route, then every 2 km of it', () => {
    const boxes = segmentQueryBoxes(route)
    expect(boxes).toHaveLength(1 + 3) // ~4 km: whole route + 3 chunks (last one short)
    const [s, w, n, e] = boxes[0]
    for (const p of route) {
      expect(p.lat).toBeGreaterThan(s)
      expect(p.lat).toBeLessThan(n)
      expect(p.lon).toBeGreaterThan(w)
      expect(p.lon).toBeLessThan(e)
    }
  })
})
