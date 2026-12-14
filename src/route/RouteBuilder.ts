import { computeGradient } from '../physics/GradientModel'
import { climbedAt } from './climbing'

export interface Waypoint { lat: number; lon: number; elevationM?: number }

export interface RoutePoint {
  distanceFromStartM: number
  elevationM: number
  gradientPercent: number // from this point to the next
  lat: number; lon: number
  x: number; z: number // local Cartesian metres (east, north)
}

const EARTH_RADIUS_M = 6371008.8
const toRad = (deg: number) => (deg * Math.PI) / 180

export function haversineM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/** A route whose finish is this close to its start is a lap: it carries on round into the start. */
const LAP_CLOSE_M = 10

export const isLap = (points: { lat: number; lon: number }[]): boolean =>
  points.length > 3 && haversineM(points[0], points[points.length - 1]) < LAP_CLOSE_M

/**
 * Centred moving average over `radius` points each side (window shrinks at the ends). `lap`: the
 * last point closes the loop on the first, so the average wraps round and both ends get one height.
 */
export function smoothElevation(elevations: number[], radius = 2, lap = false): number[] {
  if (lap) {
    const ring = elevations.slice(0, -1)
    const n = ring.length
    const out = ring.map((_, i) => {
      let sum = 0
      for (let j = i - radius; j <= i + radius; j++) sum += ring[((j % n) + n) % n]
      return sum / (2 * radius + 1)
    })
    return [...out, out[0]]
  }
  return elevations.map((_, i) => {
    let sum = 0
    let n = 0
    for (let j = Math.max(0, i - radius); j <= Math.min(elevations.length - 1, i + radius); j++) {
      sum += elevations[j]
      n++
    }
    return sum / n
  })
}

/** `smoothRadius`: points each side averaged for elevation (see smoothElevation). */
export function buildRoute(waypoints: Waypoint[], smoothRadius = 2): RoutePoint[] {
  if (waypoints.length < 2) throw new Error('A route needs at least two waypoints')

  // 1. cumulative distance
  const dist = [0]
  for (let i = 1; i < waypoints.length; i++) dist.push(dist[i - 1] + haversineM(waypoints[i - 1], waypoints[i]))

  // 2. smoothed elevation (SRTM noise); round the loop on a lap, so finish and start meet level
  const elev = smoothElevation(waypoints.map((w) => w.elevationM ?? 0), smoothRadius, isLap(waypoints))

  // 4. equirectangular projection anchored at the route midpoint
  const mid = waypoints[Math.floor(waypoints.length / 2)]
  const cosLat0 = Math.cos(toRad(mid.lat))

  return waypoints.map((w, i) => {
    // 3. gradient to the next point (last point repeats the previous segment)
    const j = i < waypoints.length - 1 ? i : i - 1
    return {
      distanceFromStartM: dist[i],
      elevationM: elev[i],
      gradientPercent: computeGradient(elev[j + 1] - elev[j], dist[j + 1] - dist[j]),
      lat: w.lat,
      lon: w.lon,
      x: EARTH_RADIUS_M * toRad(w.lon - mid.lon) * cosLat0,
      z: EARTH_RADIUS_M * toRad(w.lat - mid.lat),
    }
  })
}

/**
 * The projection buildRoute used for `points` (anchored at their middle point), for placing
 * other things (buildings) in the same x/z frame.
 */
export function routeProjection(points: RoutePoint[]): (lat: number, lon: number) => { x: number; z: number } {
  const ref = points[0]
  const cosLat0 = Math.cos(toRad(points[Math.floor(points.length / 2)].lat))
  return (lat, lon) => ({
    x: ref.x + EARTH_RADIUS_M * toRad(lon - ref.lon) * cosLat0,
    z: ref.z + EARTH_RADIUS_M * toRad(lat - ref.lat),
  })
}

/** Evenly re-space waypoints (custom OSM routes have very uneven node spacing). */
export function resampleWaypoints(waypoints: Waypoint[], spacingM: number): Waypoint[] {
  const out: Waypoint[] = [waypoints[0]]
  let carry = 0
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1]
    const b = waypoints[i]
    const seg = haversineM(a, b)
    let t = spacingM - carry
    for (; t <= seg; t += spacingM) {
      const f = t / seg
      out.push({
        lat: a.lat + (b.lat - a.lat) * f,
        lon: a.lon + (b.lon - a.lon) * f,
        elevationM:
          a.elevationM !== undefined && b.elevationM !== undefined ? a.elevationM + (b.elevationM - a.elevationM) * f : undefined,
      })
    }
    carry = seg - (t - spacingM)
  }
  const last = waypoints[waypoints.length - 1]
  if (haversineM(out[out.length - 1], last) > 1) out.push(last)
  return out
}

/** Index i of the segment [i, i+1] containing `distanceM` (binary search). */
export function segmentIndexAt(points: RoutePoint[], distanceM: number): number {
  let lo = 0
  let hi = points.length - 2
  if (distanceM <= 0) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (points[mid].distanceFromStartM <= distanceM) lo = mid
    else hi = mid - 1
  }
  return lo
}

export interface RouteSample {
  x: number; z: number; lat: number; lon: number
  elevationM: number; gradientPercent: number; index: number
}

/** Interpolated position on the route at `distanceM` (clamped to the route). */
export function sampleRoute(points: RoutePoint[], distanceM: number): RouteSample {
  const d = Math.max(0, Math.min(points[points.length - 1].distanceFromStartM, distanceM))
  const i = segmentIndexAt(points, d)
  const a = points[i]
  const b = points[i + 1]
  const span = b.distanceFromStartM - a.distanceFromStartM
  const f = span > 0 ? (d - a.distanceFromStartM) / span : 0
  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    elevationM: a.elevationM + (b.elevationM - a.elevationM) * f,
    gradientPercent: a.gradientPercent,
    index: i,
  }
}

/** Elevation gained from the start up to each point (counted as in climbing.ts). */
export function cumulativeGain(points: RoutePoint[]): number[] {
  return climbedAt(points.map((p) => p.elevationM))
}

/** Elevation gained from the start up to `distanceM` (`cumGain` from cumulativeGain). */
export function gainAt(points: RoutePoint[], cumGain: number[], distanceM: number): number {
  const s = sampleRoute(points, distanceM)
  const a = points[s.index]
  const b = points[s.index + 1]
  const span = b.distanceFromStartM - a.distanceFromStartM
  const f = span > 0 ? Math.max(0, Math.min(1, (distanceM - a.distanceFromStartM) / span)) : 0
  return cumGain[s.index] + (cumGain[s.index + 1] - cumGain[s.index]) * f
}

export function routeStats(points: RoutePoint[]): { distanceM: number; elevationGainM: number } {
  return { distanceM: points[points.length - 1].distanceFromStartM, elevationGainM: cumulativeGain(points)[points.length - 1] }
}
