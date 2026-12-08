import { haversineM, type RoutePoint } from './RouteBuilder'

/** A Strava segment placed on a Switchback route. Distances are along the route. */
export interface RouteSegment {
  id: number
  name: string
  startM: number
  endM: number
  distanceM: number // Strava's length
  avgGrade: number
  climbCategory: number // 0 (none) … 5 (HC)
  komS: number | null
  qomS: number | null
  prS: number | null // the athlete's best, when Strava shares it (subscribers)
}

/** What Strava's explore call gives for a candidate. */
export interface SegmentCandidate { id: number; name: string; distanceM: number; avgGrade: number; climbCategory: number; polyline: string }

interface LatLon { lat: number; lon: number }

/** Google encoded polyline (precision 5), as Strava sends segment shapes. */
export function decodePolyline(encoded: string): LatLon[] {
  const out: LatLon[] = []
  let i = 0
  let lat = 0
  let lon = 0
  const next = () => {
    let shift = 0
    let result = 0
    let b: number
    do {
      b = encoded.charCodeAt(i++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20 && i < encoded.length)
    return result & 1 ? ~(result >> 1) : result >> 1
  }
  while (i < encoded.length) {
    lat += next()
    lon += next()
    out.push({ lat: lat / 1e5, lon: lon / 1e5 })
  }
  return out
}

/** "37:35", "1:02:03", "45s" → seconds; null when Strava sends something else. */
export function parseStravaTime(text: string | null | undefined): number | null {
  if (!text) return null
  const t = text.trim()
  const secs = /^(\d+)\s*s$/i.exec(t)
  if (secs) return Number(secs[1])
  if (!/^\d+(:\d{1,2}){1,2}$/.test(t)) return null
  return t.split(':').reduce((acc, part) => acc * 60 + Number(part), 0)
}

const deg = (m: number) => m / 111_320

/**
 * Boxes (`[south, west, north, east]`) to ask Strava about: the whole route (long climbs) and
 * one per `chunkM` of route (Strava returns only the 10 most popular segments per box).
 */
export function segmentQueryBoxes(points: RoutePoint[], chunkM = 2000, padM = 150): [number, number, number, number][] {
  const box = (from: number, to: number): [number, number, number, number] => {
    let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity
    for (let i = from; i <= to; i++) {
      const p = points[i]
      s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon)
    }
    const padLon = deg(padM) / Math.cos((((s + n) / 2) * Math.PI) / 180)
    const r = (x: number) => Math.round(x * 1e5) / 1e5
    return [r(s - deg(padM)), r(w - padLon), r(n + deg(padM)), r(e + padLon)]
  }
  const boxes = [box(0, points.length - 1)]
  let from = 0
  for (let i = 1; i < points.length; i++) {
    if (points[i].distanceFromStartM - points[from].distanceFromStartM >= chunkM || i === points.length - 1) {
      boxes.push(box(from, i))
      from = i
    }
  }
  return boxes
}

const ENDPOINT_M = 40 // segment start / end must be this close to the road
const SHAPE_M = 50 // and the segment's path
const SHAPE_OUTLIERS = 0.1 // share of path samples allowed further off (GPS corner cutting)
const SAMPLE_M = 25

/** Route in local metres, for point-to-route projection. */
function prepare(points: RoutePoint[]) {
  const lat0 = points[0].lat
  const lon0 = points[0].lon
  const k = Math.cos((lat0 * Math.PI) / 180)
  const toXY = (p: LatLon) => ({ x: (p.lon - lon0) * 111_320 * k, y: (p.lat - lat0) * 111_320 })
  const xy = points.map(toXY)
  const d = points.map((p) => p.distanceFromStartM)
  /** Closest point on route pieces [from, to): distance along the route and offset from it. */
  const project = (q: { x: number; y: number }, from = 0, to = points.length - 1) => {
    let best = { alongM: 0, offM: Infinity }
    for (let i = Math.max(0, from); i < Math.min(to, points.length - 1); i++) {
      const a = xy[i]
      const b = xy[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len2 = dx * dx + dy * dy
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len2)) : 0
      const off = Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y)
      if (off < best.offM) best = { alongM: d[i] + (d[i + 1] - d[i]) * t, offM: off }
    }
    return best
  }
  /** Every place the route passes within `maxM` of q (the road can pass a spot twice, e.g. hairpins). */
  const passes = (q: { x: number; y: number }, maxM: number) => {
    const out: number[] = []
    let run: { alongM: number; offM: number } | null = null
    for (let i = 0; i < points.length - 1; i++) {
      const p = project(q, i, i + 1)
      if (p.offM <= maxM) {
        if (!run || p.offM < run.offM) run = p
      } else if (run) {
        out.push(run.alongM)
        run = null
      }
    }
    if (run) out.push(run.alongM)
    return out
  }
  /** First point at or past `m` along the route (the last point when `m` is beyond the end). */
  const indexAt = (m: number) => {
    const i = d.findIndex((x) => x >= m)
    return i < 0 ? points.length - 1 : i
  }
  return { toXY, project, passes, indexAt }
}

/** Points every `stepM` along a polyline, interpolated (both ends included). */
function samplePath(path: LatLon[], stepM: number): LatLon[] {
  const out = [path[0]]
  let carry = 0 // metres since the last sample
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const seg = haversineM(a, b)
    let t = stepM - carry
    for (; t <= seg; t += stepM) out.push({ lat: a.lat + ((b.lat - a.lat) * t) / seg, lon: a.lon + ((b.lon - a.lon) * t) / seg })
    carry = seg - (t - stepM)
  }
  const last = path[path.length - 1]
  if (haversineM(out[out.length - 1], last) > 1) out.push(last)
  return out
}

/**
 * Follows the segment's path along the road from `startM`, sample by sample, so the path
 * must run the route in order (not jump to a parallel stretch). Returns where it ends up,
 * or null when too much of the path is off the road.
 */
function follow(route: ReturnType<typeof prepare>, samples: { x: number; y: number }[], startM: number): number | null {
  let along = startM
  let missed = 0
  let off = 0
  for (const q of samples) {
    const ahead = (missed + 1) * SAMPLE_M * 2 + 60
    const p = route.project(q, Math.max(0, route.indexAt(along - 30) - 1), route.indexAt(along + ahead))
    if (p.offM > SHAPE_M) {
      off++
      missed++
    } else {
      along = Math.max(along, p.alongM)
      missed = 0
    }
  }
  return off <= SHAPE_OUTLIERS * samples.length ? along : null
}

/**
 * Where a segment lies on the route, ridden in the route's direction, or null when it isn't
 * on it: both ends close to the road, the length between them close to Strava's, and the
 * segment's path following the road from one to the other.
 */
function place(route: ReturnType<typeof prepare>, c: SegmentCandidate): { startM: number; endM: number } | null {
  const path = decodePolyline(c.polyline)
  if (path.length < 2 || c.distanceM <= 0) return null
  const starts = route.passes(route.toXY(path[0]), ENDPOINT_M)
  const ends = route.passes(route.toXY(path[path.length - 1]), ENDPOINT_M)
  const tolM = Math.max(60, 0.08 * c.distanceM)
  const samples = samplePath(path, SAMPLE_M).map(route.toXY)
  let best: { startM: number; endM: number; err: number } | null = null
  for (const startM of starts) {
    for (const endM of ends) {
      const err = Math.abs(endM - startM - c.distanceM)
      if (endM <= startM || err > tolM || (best && err >= best.err)) continue
      const reached = follow(route, samples, startM)
      if (reached !== null && Math.abs(reached - endM) <= ENDPOINT_M * 2) best = { startM, endM, err }
    }
  }
  return best && { startM: best.startM, endM: best.endM }
}

/** The candidates that lie on the route, ordered by where they start. */
export function matchSegments(points: RoutePoint[], candidates: SegmentCandidate[]): (SegmentCandidate & { startM: number; endM: number })[] {
  if (points.length < 2) return []
  const route = prepare(points)
  return candidates
    .flatMap((c) => {
      const at = place(route, c)
      return at ? [{ ...c, ...at }] : []
    })
    .sort((a, b) => a.startM - b.startM || a.endM - b.endM)
}
