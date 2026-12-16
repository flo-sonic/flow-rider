// The real buildings along an imported route, from OpenStreetMap when it is first ridden: the
// same query and footprint treatment as scripts/gen-buildings.py, which bakes the presets'.
// Long routes are asked for in stretches, so each Overpass query stays small.
import type { BuildingFile } from './buildings'

export const RADIUS_M = 220 // the trees reach 90 m from the road, the view a few hundred
const POLY_STEP = 3 // every 3rd route point (30 m) is close enough for the `around` filter
const STRETCH_POINTS = 1500 // ~15 km of route per query
const SKIP = new Set(['construction', 'ruins', 'no', 'roof', 'collapsed', 'demolished', 'proposed', 'destroyed', 'bunker'])
const MIN_AREA_M2 = 6
const SIMPLIFY_M = 0.3
const R = 6371008.8
export const SOURCE = 'Buildings (c) OpenStreetMap contributors (ODbL)'

interface LatLon { lat: number; lon: number }
export interface OverpassBuilding { type: string; id: number; tags?: Record<string, string>; geometry?: LatLon[] }

/** Overpass queries for the buildings within RADIUS_M of the route, one per stretch. */
export function buildingQueries(points: LatLon[]): string[] {
  const queries: string[] = []
  for (let start = 0; start < points.length - 1; start += STRETCH_POINTS) {
    const stretch = points.slice(start, Math.min(points.length, start + STRETCH_POINTS + 1))
    const poly = [...stretch.filter((_, i) => i % POLY_STEP === 0), stretch[stretch.length - 1]]
      .map(p => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(',')
    queries.push(`[out:json][timeout:90];way["building"](around:${RADIUS_M},${poly});out tags geom;`)
  }
  return queries
}

/** Python's round(): halves to even. */
const round = (v: number) => {
  const r = Math.round(v)
  return r - v === 0.5 && r % 2 ? r - 1 : r
}

/** Python's float() on the first word, trailing metres dropped; 0 when it isn't a number. */
function number(s: unknown) {
  const word = String(s ?? 0).replace(',', '.').trim().split(/\s+/)[0]?.replace(/m+$/, '') ?? ''
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(word) ? Number(word) : 0
}

/** Drops nodes within SIMPLIFY_M of the line through their neighbours. */
function simplify(ring: LatLon[], cosLat: number): [LatLon[], [number, number][]] {
  const xy = ring.map(p => [(p.lon * Math.PI / 180) * R * cosLat, (p.lat * Math.PI / 180) * R] as [number, number])
  const keep = ring.map((_, i) => i)
  let changed = true
  while (changed && keep.length > 3) {
    changed = false
    for (let k = 0; k < keep.length; k++) {
      const a = xy[keep[(k - 1 + keep.length) % keep.length]], b = xy[keep[k]], c = xy[keep[(k + 1) % keep.length]]
      const ex = c[0] - a[0], ey = c[1] - a[1]
      const length = Math.hypot(ex, ey)
      const dist = length ? Math.abs((b[0] - a[0]) * ey - (b[1] - a[1]) * ex) / length : 0
      if (dist < SIMPLIFY_M) {
        keep.splice(k, 1)
        changed = true
        break
      }
    }
  }
  return [keep.map(k => ring[k]), keep.map(k => xy[k])]
}

function area(xy: [number, number][]) {
  let s = 0
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i], b = xy[(i + 1) % xy.length]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(s) / 2
}

/** The buildings file, as gen-buildings.py writes it, from Overpass ways (duplicates dropped). */
export function bakeBuildings(points: LatLon[], elements: OverpassBuilding[]): BuildingFile {
  const cosLat = Math.cos(points[Math.floor(points.length / 2)].lat * Math.PI / 180)
  const seen = new Set<number>()
  const out: (string | number)[][] = []
  for (const el of elements) {
    if (el.type !== 'way' || seen.has(el.id)) continue
    seen.add(el.id)
    const tags = el.tags ?? {}
    const tag = tags.building ?? 'yes'
    const geom = el.geometry ?? []
    if (SKIP.has(tag) || tags.location === 'underground' || geom.length < 4) continue
    if (number(tags.layer) < 0) continue
    const closed = geom[0].lat === geom[geom.length - 1].lat && geom[0].lon === geom[geom.length - 1].lon
    const [ring, xy] = simplify(closed ? geom.slice(0, -1) : geom, cosLat)
    if (ring.length < 3 || area(xy) < MIN_AREA_M2) continue
    const coords = ring.map(p => [round(p.lat * 1e6), round(p.lon * 1e6)])
    const flat = [coords[0][0], coords[0][1]]
    for (let i = 1; i < coords.length; i++) flat.push(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1])
    out.push([tag, round(number(tags['building:levels'])), round(number(tags.height) * 10), tags['roof:shape'] ?? '', ...flat])
  }
  // Stable order, as the presets' files.
  out.sort((a, b) => (a[4] as number) - (b[4] as number) || (a[5] as number) - (b[5] as number))
  return { source: SOURCE, buildings: out }
}
